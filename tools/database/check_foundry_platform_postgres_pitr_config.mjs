import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  PITR_IMAGE_CONTRACT_LABEL,
  postgresPitrImageContractSha256
} from "./platform_postgres_pitr_image_contract.mjs";

const MAX_ENV_BYTES = 1024 * 1024;
export const PITR_IMAGE = "foundry-platform-postgres-pgbackrest:18.4-2.58.0";
export const PITR_SECRET_FILES = Object.freeze({
  s3Key: "platform_pgbackrest_s3_key",
  s3KeySecret: "platform_pgbackrest_s3_key_secret",
  cipherPass: "platform_pgbackrest_cipher_pass"
});

function printHelp() {
  console.log([
    "Foundry PostgreSQL pgBackRest PITR configuration preflight",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:config",
    "  npm run docker:backup:pitr:config:strict",
    "",
    "Behavior:",
    "  Loads only PLATFORM_POSTGRES_PITR_* values from compose.env unless already explicit in the process.",
    "  Validates an off-host TLS S3 repository, bounded retention, staged secret identity, pinned image, and opt-in overlay files.",
    "  Never prints credentials, writes configuration, starts PostgreSQL, or enables WAL archiving.",
    "",
    "Exit codes:",
    "  0  Preflight completed; with --strict, configuration is enable-ready.",
    "  1  Validation failed or strict enablement readiness was not met."
  ].join("\n"));
}

function configured(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function booleanValue(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (String(value).trim().toLowerCase() === "true") return true;
  if (String(value).trim().toLowerCase() === "false") return false;
  throw new Error("PLATFORM_POSTGRES_PITR_ENABLED must be true or false");
}

function boundedInteger(value, name, fallback, minimum, maximum) {
  const number = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return number;
}

function safeLowerToken(value, name, minimum = 3, maximum = 64) {
  const token = configured(value);
  if (!token || token.length < minimum || token.length > maximum || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/u.test(token)) {
    throw new Error(`${name} must be a ${minimum}-${maximum} character lowercase storage identity`);
  }
  return token;
}

function safeEndpoint(value, options = {}) {
  const endpoint = configured(value);
  if (!endpoint || !/^[A-Za-z0-9.-]+$/u.test(endpoint) || endpoint.includes("..")) {
    throw new Error("PLATFORM_POSTGRES_PITR_S3_ENDPOINT must be a TLS host without a scheme or path");
  }
  const parsed = new URL(`https://${endpoint}`);
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", hostname().toLowerCase()]);
  if (!options.allowLoopbackEndpoint && localHosts.has(parsed.hostname.toLowerCase())) {
    throw new Error("PITR repository endpoint must not resolve to this host");
  }
  return endpoint;
}

function requiredSecret(value, name, minimumBytes = 1) {
  const secret = configured(value);
  if (!secret || /[\0\r\n]/u.test(secret) || Buffer.byteLength(secret, "utf8") < minimumBytes) {
    throw new Error(`${name} must be a single-line secret containing at least ${minimumBytes} bytes`);
  }
  if (!/^[A-Za-z0-9._+/=-]+$/u.test(secret)) throw new Error(`${name} contains unsupported characters`);
  return secret;
}

export function readPitrConfig(environment = process.env, options = {}) {
  const enabled = booleanValue(environment.PLATFORM_POSTGRES_PITR_ENABLED, false);
  if (!enabled) return { enabled: false };
  const uriStyle = configured(environment.PLATFORM_POSTGRES_PITR_S3_URI_STYLE) ?? "host";
  if (!new Set(["host", "path"]).has(uriStyle)) throw new Error("PLATFORM_POSTGRES_PITR_S3_URI_STYLE must be host or path");
  return {
    enabled: true,
    stanza: safeLowerToken(environment.PLATFORM_POSTGRES_PITR_STANZA ?? "foundry-platform", "PLATFORM_POSTGRES_PITR_STANZA"),
    sourceId: safeLowerToken(environment.PLATFORM_POSTGRES_PITR_SOURCE_ID, "PLATFORM_POSTGRES_PITR_SOURCE_ID"),
    bucket: safeLowerToken(environment.PLATFORM_POSTGRES_PITR_S3_BUCKET, "PLATFORM_POSTGRES_PITR_S3_BUCKET"),
    region: safeLowerToken(environment.PLATFORM_POSTGRES_PITR_S3_REGION, "PLATFORM_POSTGRES_PITR_S3_REGION", 2, 32),
    endpoint: safeEndpoint(environment.PLATFORM_POSTGRES_PITR_S3_ENDPOINT, options),
    uriStyle,
    archiveTimeoutSeconds: boundedInteger(environment.PLATFORM_POSTGRES_PITR_ARCHIVE_TIMEOUT_SECONDS, "PLATFORM_POSTGRES_PITR_ARCHIVE_TIMEOUT_SECONDS", 3600, 300, 86_400),
    retentionFull: boundedInteger(environment.PLATFORM_POSTGRES_PITR_RETENTION_FULL, "PLATFORM_POSTGRES_PITR_RETENTION_FULL", 7, 2, 64),
    retentionDiff: boundedInteger(environment.PLATFORM_POSTGRES_PITR_RETENTION_DIFF, "PLATFORM_POSTGRES_PITR_RETENTION_DIFF", 14, 2, 128),
    retentionHistoryDays: boundedInteger(environment.PLATFORM_POSTGRES_PITR_RETENTION_HISTORY_DAYS, "PLATFORM_POSTGRES_PITR_RETENTION_HISTORY_DAYS", 30, 1, 3650),
    processMax: boundedInteger(environment.PLATFORM_POSTGRES_PITR_PROCESS_MAX, "PLATFORM_POSTGRES_PITR_PROCESS_MAX", 2, 1, 32),
    secrets: {
      s3Key: requiredSecret(environment.PLATFORM_POSTGRES_PITR_S3_KEY, "PLATFORM_POSTGRES_PITR_S3_KEY"),
      s3KeySecret: requiredSecret(environment.PLATFORM_POSTGRES_PITR_S3_KEY_SECRET, "PLATFORM_POSTGRES_PITR_S3_KEY_SECRET"),
      cipherPass: requiredSecret(environment.PLATFORM_POSTGRES_PITR_CIPHER_PASS, "PLATFORM_POSTGRES_PITR_CIPHER_PASS", 32)
    }
  };
}

export async function loadPitrEnvironment(root, environment = process.env) {
  const path = join(resolve(root), "compose.env");
  let contents;
  try {
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > MAX_ENV_BYTES) throw new Error(`PITR environment file exceeds ${MAX_ENV_BYTES} bytes`);
    contents = await readFile(path, "utf8");
  } catch (error) { if (error?.code === "ENOENT") return environment; throw error; }
  for (const line of contents.split(/\r?\n/u)) {
    const match = line.match(/^\s*(PLATFORM_POSTGRES_PITR_[A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u);
    if (!match || configured(environment[match[1]])) continue;
    const value = match[2].trim().replace(/^(['"])(.*)\1$/u, "$2");
    if (value) environment[match[1]] = value;
  }
  return environment;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex").toUpperCase();
}

export async function readPitrSecretStatus(root, config) {
  const directory = join(resolve(root), ".platform", "docker-secrets");
  const expected = {
    [PITR_SECRET_FILES.s3Key]: config.secrets.s3Key,
    [PITR_SECRET_FILES.s3KeySecret]: config.secrets.s3KeySecret,
    [PITR_SECRET_FILES.cipherPass]: config.secrets.cipherPass
  };
  const files = [];
  for (const [name, value] of Object.entries(expected)) {
    const path = join(directory, name);
    try {
      const contents = await readFile(path, "utf8");
      files.push({ name, present: true, current: sha256(contents) === sha256(value), bytes: Buffer.byteLength(contents) });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      files.push({ name, present: false, current: false, bytes: 0 });
    }
  }
  return { directory, files, ready: files.every((file) => file.present && file.current && file.bytes > 0) };
}

export async function readPitrImageStatus(root, image = PITR_IMAGE, runCommand = runBoundedCommand) {
  const contractSha256 = await postgresPitrImageContractSha256(root);
  const result = await runCommand("docker", ["image", "inspect", image, "--format", "{{json .}}"], {
    timeoutMs: 30_000,
    maxOutputBytes: 1024 * 1024
  });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    return { ready: false, present: false, image, contractSha256 };
  }
  let inspected;
  try { inspected = JSON.parse(String(result.stdout ?? "").trim()); }
  catch { return { ready: false, present: true, image, contractSha256, reason: "invalid_inspection" }; }
  const imageId = String(inspected?.Id ?? "");
  const imageContractSha256 = String(inspected?.Config?.Labels?.[PITR_IMAGE_CONTRACT_LABEL] ?? "");
  const identityValid = /^sha256:[a-f0-9]{64}$/u.test(imageId)
    && imageContractSha256 === contractSha256;
  return {
    ready: identityValid,
    present: true,
    image,
    imageId,
    contractSha256,
    imageContractSha256,
    reason: identityValid ? undefined : "contract_mismatch"
  };
}

async function requiredFilesStatus(root) {
  const files = [
    "compose.postgres-pitr.yaml",
    "tools/database/postgres-pgbackrest/Dockerfile",
    "tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh"
  ];
  const states = await Promise.all(files.map(async (file) => {
    try { const metadata = await stat(join(root, file)); return { file, present: metadata.isFile() && metadata.size > 0 }; }
    catch { return { file, present: false }; }
  }));
  return { files: states, ready: states.every((item) => item.present) };
}

function finding(severity, code, message) {
  return { severity, code, message };
}

export async function checkPitrConfiguration(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const environment = dependencies.environment ?? process.env;
  await (dependencies.loadEnvironment ?? loadPitrEnvironment)(root, environment);
  let config;
  try { config = (dependencies.readConfig ?? readPitrConfig)(environment, options); }
  catch (error) {
    return { status: "critical", summary: { enabled: true, enableReady: false, findings: [finding("critical", "pitr_configuration_invalid", error.message)] } };
  }
  if (!config.enabled) {
    return { status: "attention", summary: { enabled: false, enableReady: false, findings: [finding("attention", "pitr_configuration_disabled", "PITR remains explicitly disabled")] } };
  }
  const [secrets, image, files] = await Promise.all([
    (dependencies.readSecrets ?? readPitrSecretStatus)(root, config),
    (dependencies.readImage ?? readPitrImageStatus)(root),
    (dependencies.readFiles ?? requiredFilesStatus)(root)
  ]);
  const findings = [];
  if (!secrets.ready) findings.push(finding("critical", "pitr_secrets_not_staged", "pgBackRest secret files are missing or stale"));
  if (!image.ready) findings.push(image.present
    ? finding("critical", "pitr_image_contract_mismatch", `pgBackRest image ${PITR_IMAGE} does not match the current source contract`)
    : finding("critical", "pitr_image_missing", `pgBackRest image ${PITR_IMAGE} is not built`));
  if (!files.ready) findings.push(finding("critical", "pitr_overlay_files_missing", "pgBackRest image or Compose overlay files are missing"));
  const enableReady = findings.length === 0;
  return {
    status: enableReady ? "ok" : "critical",
    summary: {
      enabled: true,
      enableReady,
      stanza: config.stanza,
      sourceId: config.sourceId,
      bucket: config.bucket,
      region: config.region,
      endpoint: config.endpoint,
      archiveTimeoutSeconds: config.archiveTimeoutSeconds,
      retentionFull: config.retentionFull,
      retentionArchive: config.retentionFull,
      retentionArchiveType: "full",
      retentionDiff: config.retentionDiff,
      retentionHistoryDays: config.retentionHistoryDays,
      processMax: config.processMax,
      repositoryEncryption: "aes-256-cbc",
      tlsVerification: true,
      secretsReady: secrets.ready,
      imageReady: image.ready,
      image: image.image,
      imageId: image.imageId,
      imageContractSha256: image.contractSha256,
      filesReady: files.ready,
      findings
    }
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const strict = args.includes("--strict");
  const report = await checkPitrConfiguration({ strict });
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), ...report }, null, 2));
  if (strict && report.status !== "ok") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
