import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rm,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { CodeDiagnostic, CodeFile } from "#shared/code";
import { normalizeRepoPath } from "../core/foundry_code_model.js";

const MAX_DEPENDENCY_FILES = 10_000;
const MAX_DEPENDENCY_BYTES = 64 * 1024 * 1024;
const INSTALL_TIMEOUT_MS = 5 * 60_000;

export interface NpmDependencyBundleFile {
  path: string;
  contentBase64: string;
  sha256: string;
}

export interface NpmDependencyBundle {
  files: NpmDependencyBundleFile[];
  lockSha256: string;
  packageCount: number;
  bytes: number;
  registryOrigins: string[];
  logs: string[];
}

export interface NpmDependencyBundleResult {
  bundle?: NpmDependencyBundle;
  diagnostics: CodeDiagnostic[];
  logs: string[];
}

interface NpmConfiguration {
  image: string;
  registryUrl: string;
  network: string;
  command: string;
  allowedOrigins: Set<string>;
  npmConfigFile?: string;
}

interface PackageManifest {
  dependencies?: Record<string, unknown>;
}

interface PackageLock {
  lockfileVersion?: unknown;
  packages?: Record<string, {
    version?: unknown;
    resolved?: unknown;
    integrity?: unknown;
    link?: unknown;
  }>;
}

const FOUNDRY_BUILTIN_NPM_PACKAGES = new Set([
  "@foundry/functions-api",
  "@foundry/functions-utils",
  "@foundry/ontology-api"
]);

export interface NpmDependencyLockResolution {
  lockContent: string;
  resolvedVersions: Record<string, string>;
  logs: string[];
}

export function npmDependencyRegistryStatus(): { enabled: boolean; reason?: string } {
  try {
    npmConfiguration();
    return { enabled: true };
  } catch (error) {
    return { enabled: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function isFoundryBuiltinNpmPackage(name: string): boolean {
  return FOUNDRY_BUILTIN_NPM_PACKAGES.has(name);
}

export function assertNpmDependencyRequest(name: string, spec: string): void {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*|[a-z0-9][a-z0-9._-]*)$/.test(name)) {
    throw new Error("NPM dependency name is invalid.");
  }
  if (!validDependencySpec(spec)) {
    throw new Error("NPM dependency must use a registry version or range; URL, git, file, and workspace dependencies are not permitted.");
  }
}

export async function resolveNpmDependencyLock(
  manifestContent: string,
  dependencyNames: string[]
): Promise<NpmDependencyLockResolution> {
  const configuration = npmConfiguration();
  const workspace = await mkdtemp(join(tmpdir(), "foundry-function-npm-"));
  try {
    await writeFile(join(workspace, "package.json"), manifestContent, { encoding: "utf8", flag: "wx" });
    const resolution = await runNpmCommand(workspace, configuration, [
      "install",
      "--package-lock-only",
      "--ignore-scripts",
      "--omit=dev",
      "--no-audit",
      "--no-fund"
    ]);
    if (!resolution.ok) throw new Error(resolution.error);
    const lockContent = await readFile(join(workspace, "package-lock.json"), "utf8");
    const lock = JSON.parse(lockContent) as PackageLock;
    if ((lock.lockfileVersion !== 2 && lock.lockfileVersion !== 3) || !lock.packages) {
      throw new Error("NPM resolver produced an unsupported package-lock.json.");
    }
    validateLock(lock, dependencyNames, configuration.allowedOrigins);
    return {
      lockContent,
      resolvedVersions: Object.fromEntries(dependencyNames.flatMap((name) => {
        const version = lock.packages?.[`node_modules/${name}`]?.version;
        return typeof version === "string" ? [[name, version]] : [];
      })),
      logs: resolution.logs
    };
  } finally {
    await removeDependencyWorkspace(workspace);
  }
}

export async function bundleNpmDependencies(
  sourceFiles: CodeFile[]
): Promise<NpmDependencyBundleResult> {
  const packageFile = sourceFiles.find((file) => normalizeRepoPath(file.path) === "package.json");
  if (!packageFile) return { diagnostics: [], logs: [] };
  const manifest = parseJson<PackageManifest>(packageFile, "package.json");
  if (!manifest.ok) return { diagnostics: [manifest.diagnostic], logs: [] };
  const dependencies = manifest.value.dependencies ?? {};
  const declaredDependencyNames = Object.keys(dependencies).sort();
  const dependencyNames = declaredDependencyNames.filter((name) =>
    !FOUNDRY_BUILTIN_NPM_PACKAGES.has(name)
  );
  if (!dependencyNames.length && declaredDependencyNames.length) {
    return {
      diagnostics: [],
      logs: [`Resolved ${declaredDependencyNames.length} Foundry Functions built-in packages from the runtime.`]
    };
  }
  if (!dependencyNames.length) return { diagnostics: [], logs: [] };

  const invalidSpec = dependencyNames.find((name) => !validDependencySpec(dependencies[name]));
  if (invalidSpec) {
    return failure(
      `Dependency ${invalidSpec} must use a registry version or range; URL, git, file, and workspace dependencies are not permitted.`
    );
  }
  const lockFile = sourceFiles.find((file) => normalizeRepoPath(file.path) === "package-lock.json");
  if (!lockFile) {
    return failure("Runtime NPM dependencies require a committed package-lock.json.");
  }
  const lock = parseJson<PackageLock>(lockFile, "package-lock.json");
  if (!lock.ok) return { diagnostics: [lock.diagnostic], logs: [] };
  if (
    (lock.value.lockfileVersion !== 2 && lock.value.lockfileVersion !== 3)
    || !lock.value.packages
  ) {
    return failure("package-lock.json must use lockfileVersion 2 or 3 and contain a packages map.");
  }

  let configuration: NpmConfiguration;
  try {
    configuration = npmConfiguration();
    validateLock(lock.value, dependencyNames, configuration.allowedOrigins);
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }

  const workspace = await mkdtemp(join(tmpdir(), "foundry-function-npm-"));
  try {
    await writeFile(join(workspace, "package.json"), packageFile.content, { encoding: "utf8", flag: "wx" });
    await writeFile(join(workspace, "package-lock.json"), lockFile.content, { encoding: "utf8", flag: "wx" });
    const install = await installDependencies(workspace, configuration);
    if (!install.ok) return failure(install.error, install.logs);
    const collected = await collectDependencyFiles(join(workspace, "node_modules"));
    const lockSha256 = sha256(Buffer.from(lockFile.content));
    return {
      diagnostics: [],
      logs: [
        ...install.logs,
        `Bundled ${collected.files.length} dependency files from ${dependencyNames.length} locked NPM packages.`
      ],
      bundle: {
        files: collected.files,
        lockSha256,
        packageCount: dependencyNames.length,
        bytes: collected.bytes,
        registryOrigins: [...configuration.allowedOrigins].sort(),
        logs: install.logs
      }
    };
  } catch (error) {
    return failure(
      error instanceof Error ? error.message : String(error)
    );
  } finally {
    await removeDependencyWorkspace(workspace);
  }
}

function npmConfiguration(): NpmConfiguration {
  if (process.env.FOUNDRY_FUNCTIONS_NPM_INSTALL_ENABLED?.trim().toLowerCase() !== "true") {
    throw new Error(
      "Runtime NPM dependencies are disabled; enable a governed registry before publishing this build."
    );
  }
  const image = process.env.FOUNDRY_FUNCTIONS_NODE_IMAGE?.trim();
  if (!image || !/@sha256:[a-f0-9]{64}$/i.test(image)) {
    throw new Error("NPM dependency builds require a digest-pinned Functions Node image.");
  }
  const registryUrl = normalizedUrl(
    process.env.FOUNDRY_FUNCTIONS_NPM_REGISTRY_URL,
    "FOUNDRY_FUNCTIONS_NPM_REGISTRY_URL"
  );
  const configuredOrigins = (process.env.FOUNDRY_FUNCTIONS_NPM_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => normalizedUrl(value, "FOUNDRY_FUNCTIONS_NPM_ALLOWED_ORIGINS").origin);
  return {
    image,
    registryUrl: registryUrl.toString(),
    network: requiredValue("FOUNDRY_FUNCTIONS_NPM_NETWORK"),
    command: process.env.FOUNDRY_FUNCTIONS_CONTAINER_COMMAND?.trim() || "docker",
    allowedOrigins: new Set([registryUrl.origin, ...configuredOrigins]),
    npmConfigFile: optionalMountSource(
      process.env.FOUNDRY_FUNCTIONS_NPM_CONFIG_FILE,
      "FOUNDRY_FUNCTIONS_NPM_CONFIG_FILE"
    )
  };
}

function validateLock(
  lock: PackageLock,
  dependencyNames: string[],
  allowedOrigins: Set<string>
): void {
  const packages = lock.packages!;
  for (const dependencyName of dependencyNames) {
    if (!packages[`node_modules/${dependencyName}`]) {
      throw new Error(`package-lock.json does not resolve runtime dependency ${dependencyName}.`);
    }
  }
  for (const [path, entry] of Object.entries(packages)) {
    if (!path || entry.link === true) continue;
    if (
      typeof entry.integrity !== "string"
      || !/^sha(256|384|512)-[A-Za-z0-9+/=]+$/.test(entry.integrity)
    ) {
      throw new Error(`Locked package ${path} has no supported integrity digest.`);
    }
    if (typeof entry.resolved !== "string") {
      throw new Error(`Locked package ${path} has no immutable registry URL.`);
    }
    const resolved = normalizedUrl(entry.resolved, `resolved URL for ${path}`);
    if (!allowedOrigins.has(resolved.origin)) {
      throw new Error(`Locked package ${path} resolves from unapproved origin ${resolved.origin}.`);
    }
  }
}

async function installDependencies(
  workspace: string,
  configuration: NpmConfiguration
): Promise<{ ok: true; logs: string[] } | { ok: false; error: string; logs: string[] }> {
  return runNpmCommand(workspace, configuration, [
    "ci",
    "--ignore-scripts",
    "--omit=dev",
    "--no-audit",
    "--no-fund"
  ]);
}

async function runNpmCommand(
  workspace: string,
  configuration: NpmConfiguration,
  npmArgs: string[]
): Promise<{ ok: true; logs: string[] } | { ok: false; error: string; logs: string[] }> {
  const containerName = `foundry-function-npm-${randomUUID()}`;
  const args = [
    "run",
    "--rm",
    "--name",
    containerName,
    "--network",
    configuration.network,
    "--read-only",
    "--memory",
    "2048m",
    "--memory-swap",
    "2048m",
    "--pids-limit",
    "256",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=512m",
    "--mount",
    `type=bind,source=${workspace},target=/workspace`,
    ...(configuration.npmConfigFile ? [
      "--mount",
      `type=bind,source=${configuration.npmConfigFile},target=/run/secrets/npmrc,readonly`
    ] : []),
    "--workdir",
    "/workspace",
    "--entrypoint",
    "npm",
    configuration.image,
    ...npmArgs,
    "--registry",
    configuration.registryUrl,
    ...(configuration.npmConfigFile ? ["--userconfig", "/run/secrets/npmrc"] : []),
    "--cache",
    "/tmp/npm-cache"
  ];
  return new Promise((resolveInstall) => {
    const child = spawn(configuration.command, args, {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const complete = (
      result: { ok: true; logs: string[] } | { ok: false; error: string; logs: string[] }
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveInstall(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      void forceRemoveContainer(configuration.command, containerName);
      complete({ ok: false, error: "NPM dependency installation timed out.", logs: outputLogs(stdout) });
    }, INSTALL_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      if (stdout.length < 256_000) stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 256_000) stderr += String(chunk);
    });
    child.on("error", (error) => complete({
      ok: false,
      error: `NPM dependency builder could not start: ${error.message}`,
      logs: []
    }));
    child.on("close", (code) => {
      if (code === 0) {
        complete({ ok: true, logs: outputLogs(stdout) });
        return;
      }
      complete({
        ok: false,
        error: `NPM dependency installation failed: ${stderr.trim() || `exit ${code}`}`,
        logs: outputLogs(stdout)
      });
    });
  });
}

async function collectDependencyFiles(root: string): Promise<{
  files: NpmDependencyBundleFile[];
  bytes: number;
}> {
  const rootRealPath = await realpath(root);
  const files: NpmDependencyBundleFile[] = [];
  let bytes = 0;
  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const target = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        const link = await readlink(target);
        const resolvedLink = resolve(dirname(target), link);
        const resolvedRealPath = await realpath(resolvedLink);
        if (
          resolvedRealPath !== rootRealPath
          && !resolvedRealPath.startsWith(`${rootRealPath}${sep}`)
        ) {
          throw new Error("NPM dependency symlink escaped node_modules.");
        }
        continue;
      }
      if (entry.isDirectory()) {
        await walk(target);
        continue;
      }
      const stat = await lstat(target);
      if (!stat.isFile()) continue;
      const content = await readFile(target);
      bytes += content.length;
      if (files.length >= MAX_DEPENDENCY_FILES || bytes > MAX_DEPENDENCY_BYTES) {
        throw new Error(
          `NPM dependencies exceed ${MAX_DEPENDENCY_FILES} files or ${MAX_DEPENDENCY_BYTES} bytes.`
        );
      }
      const path = normalizeRepoPath(join("node_modules", relative(root, target)).replace(/\\/g, "/"));
      files.push({
        path,
        contentBase64: content.toString("base64"),
        sha256: sha256(content)
      });
    }
  };
  await walk(root);
  return { files, bytes };
}

async function forceRemoveContainer(command: string, containerName: string): Promise<void> {
  await new Promise<void>((resolveRemoval) => {
    const child = spawn(command, ["rm", "--force", containerName], {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: "ignore"
    });
    const finish = () => resolveRemoval();
    child.on("error", finish);
    child.on("close", finish);
  });
}

function parseJson<T>(
  file: CodeFile,
  label: string
): { ok: true; value: T } | { ok: false; diagnostic: CodeDiagnostic } {
  try {
    const value = JSON.parse(file.content) as T;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("must contain an object");
    return { ok: true, value };
  } catch (error) {
    return {
      ok: false,
      diagnostic: {
        severity: "error",
        path: file.path,
        message: `Invalid ${label}: ${error instanceof Error ? error.message : String(error)}`
      }
    };
  }
}

function validDependencySpec(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  return /^[~^<>=*xX0-9][0-9A-Za-z.*+<>=~^| -]*$/.test(value.trim());
}

function normalizedUrl(value: string | undefined, label: string): URL {
  if (!value?.trim()) throw new Error(`${label} is required.`);
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error(`${label} must be an absolute HTTP(S) URL.`);
  }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error(`${label} must be an HTTP(S) URL without embedded credentials.`);
  }
  return parsed;
}

function requiredValue(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function optionalMountSource(value: string | undefined, label: string): string | undefined {
  if (!value?.trim()) return undefined;
  const source = value.trim();
  if (!isAbsolute(source) || /[\r\n,]/.test(source)) {
    throw new Error(`${label} must be an absolute path without commas or line breaks.`);
  }
  return source;
}

function failure(message: string, logs: string[] = []): NpmDependencyBundleResult {
  return {
    diagnostics: [{ severity: "error", path: "package.json", message }],
    logs
  };
}

function sha256(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function outputLogs(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-20);
}

function containerClientEnvironment(): NodeJS.ProcessEnv {
  const keys = [
    "PATH",
    "Path",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH"
  ];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}

async function removeDependencyWorkspace(workspace: string): Promise<void> {
  const resolvedWorkspace = resolve(workspace);
  const resolvedTemp = resolve(tmpdir());
  if (
    !resolvedWorkspace.startsWith(`${resolvedTemp}${sep}`)
    || !resolvedWorkspace.slice(resolvedTemp.length + 1).startsWith("foundry-function-npm-")
  ) {
    throw new Error("refusing to remove an unverified NPM dependency workspace");
  }
  await rm(resolvedWorkspace, { recursive: true, force: true });
}
