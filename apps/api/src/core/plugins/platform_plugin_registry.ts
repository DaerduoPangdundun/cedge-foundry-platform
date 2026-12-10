import { existsSync } from "node:fs";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import type { PlatformPluginDescriptor } from "./platform_plugins.js";
import type { PlatformRuntimePresetDescriptor } from "../runtime/platform_runtime_core.js";
import { platformStoragePath } from "../persistence/platform_storage.js";

export const PLATFORM_PLUGIN_REGISTRY_KIND = "platform_plugin_registry";
export const PLATFORM_PLUGIN_REGISTRY_VERSION = "2026-05-18.platform-plugin-registry.v1";
export const PLATFORM_PLUGIN_REGISTRY_AREA = "plugins";
export const PLATFORM_PLUGIN_REGISTRY_FILE = "registry.json";
export const PLATFORM_PLUGIN_REGISTRY_APP_ROOT_PREFIX = "appRoot:";
export const PLATFORM_PLUGIN_REGISTRY_PATH_ENV = "PLATFORM_PLUGIN_REGISTRY_PATH";
export const PLATFORM_PLUGIN_REGISTRY_MAX_BYTES = 1024 * 1024;

export interface PlatformPluginRegistryEntry {
  id: string;
  module: string;
  exportName?: string;
  enabled?: boolean;
  builtIn?: boolean;
  activationScope?: "platform" | "marketplace";
  /** Server-owned enablement epoch; only native registry commits may rotate it. */
  activationId?: string;
  moduleSha256?: string;
  descriptorVersion?: string;
}

export interface PlatformPluginRegistryManifest {
  kind: typeof PLATFORM_PLUGIN_REGISTRY_KIND;
  version: string;
  plugins: PlatformPluginRegistryEntry[];
}

export type PlatformPluginRegistryDiagnosticLevel = "info" | "warning" | "error";

export interface PlatformPluginRegistryDiagnostic {
  level: PlatformPluginRegistryDiagnosticLevel;
  code: string;
  message: string;
  pluginId?: string;
  module?: string;
}

export interface PlatformPluginRegistry {
  kind: typeof PLATFORM_PLUGIN_REGISTRY_KIND;
  version: string;
  source: string;
  loadedAt: string;
  manifest: PlatformPluginRegistryManifest;
  plugins: PlatformPluginDescriptor[];
  runtimePresets: PlatformRuntimePresetDescriptor[];
  diagnostics: PlatformPluginRegistryDiagnostic[];
}

export interface PlatformPluginRegistryStatus {
  ok: boolean;
  kind: typeof PLATFORM_PLUGIN_REGISTRY_KIND;
  version: string;
  source: string;
  loadedAt: string;
  configuredPluginIds: string[];
  enabledPluginIds: string[];
  loadedPluginIds: string[];
  registeredRuntimePresetIds: string[];
  diagnostics: PlatformPluginRegistryDiagnostic[];
}

interface LoadPlatformPluginRegistryOptions {
  appRoot?: string;
  manifest?: unknown;
  manifestPath?: string;
}

export interface InstallPlatformPluginRegistryEntryOptions {
  appRoot: string;
  entry: PlatformPluginRegistryEntry;
  manifestPath?: string;
  withRegistryLock: <T>(key: string, task: () => Promise<T>) => Promise<T>;
  /** Internal global-admin replacement only; never bypasses immutable-module checks. */
  allowModuleReplacement?: boolean;
  /** Internal metadata migration: verify/pin the artifact while preserving enabled:false. */
  validateDisabledModule?: boolean;
  /** Server-only validation of executable contributions before registry commit. */
  validatePlugin?: (descriptor: PlatformPluginDescriptor, entry: PlatformPluginRegistryEntry) => Promise<void> | void;
}

export interface InstallPlatformPluginRegistryEntryResult {
  source: string;
  manifest: PlatformPluginRegistryManifest;
  registry: PlatformPluginRegistry;
}

type PluginModule = Record<string, unknown>;
const loadedLocalModuleHashes = new Map<string, string>();

function registryConflict(message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status: 409 });
}

export async function readPlatformPluginRegistryManifest(options: { appRoot: string; manifestPath?: string }): Promise<{ source: string; manifest: PlatformPluginRegistryManifest }> {
  const source = resolveConfiguredPluginRegistryManifestPath(options, options.appRoot);
  return { source, manifest: await readMutablePluginRegistryManifest(source) };
}

interface LoadedPlatformPluginContributions {
  plugins: PlatformPluginDescriptor[];
  runtimePresets: PlatformRuntimePresetDescriptor[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function defaultPlatformPluginRegistryManifest(): PlatformPluginRegistryManifest {
  return {
    kind: PLATFORM_PLUGIN_REGISTRY_KIND,
    version: PLATFORM_PLUGIN_REGISTRY_VERSION,
    plugins: []
  };
}

export function platformPluginRegistryManifestPath(appRoot: string): string {
  return platformStoragePath(appRoot, PLATFORM_PLUGIN_REGISTRY_AREA, PLATFORM_PLUGIN_REGISTRY_FILE);
}

export function resolveDefaultPlatformPluginRegistryAppRoot(): string {
  return resolve(
    process.env.PLATFORM_APP_ROOT
      ?? findPlatformAppRoot(process.cwd())
      ?? findPlatformAppRoot(dirname(fileURLToPath(import.meta.url)))
      ?? process.cwd()
  );
}

export async function loadPlatformPluginRegistry(
  options: LoadPlatformPluginRegistryOptions = {}
): Promise<PlatformPluginRegistry> {
  const loadedAt = new Date().toISOString();
  const diagnostics: PlatformPluginRegistryDiagnostic[] = [];
  const appRoot = options.appRoot ?? resolveDefaultPlatformPluginRegistryAppRoot();
  const { manifest, source } = await resolvePluginRegistryManifest(options, diagnostics, appRoot);
  const contributions = await loadPluginContributions(manifest, diagnostics, appRoot);
  return {
    kind: PLATFORM_PLUGIN_REGISTRY_KIND,
    version: manifest.version,
    source,
    loadedAt,
    manifest,
    plugins: contributions.plugins,
    runtimePresets: contributions.runtimePresets,
    diagnostics
  };
}

export function platformPluginRegistryStatus(registry: PlatformPluginRegistry): PlatformPluginRegistryStatus {
  return {
    ok: registry.diagnostics.every((diagnostic) => diagnostic.level !== "error"),
    kind: registry.kind,
    version: registry.version,
    source: registry.source,
    loadedAt: registry.loadedAt,
    configuredPluginIds: registry.manifest.plugins.map((plugin) => plugin.id),
    enabledPluginIds: registry.manifest.plugins
      .filter((plugin) => plugin.enabled !== false)
      .map((plugin) => plugin.id),
    loadedPluginIds: registry.plugins.map((plugin) => plugin.id),
    registeredRuntimePresetIds: registry.runtimePresets.map((preset) => preset.id),
    diagnostics: registry.diagnostics
  };
}

export async function installPlatformPluginRegistryEntry(
  options: InstallPlatformPluginRegistryEntryOptions
): Promise<InstallPlatformPluginRegistryEntryResult> {
  if (typeof options.withRegistryLock !== "function") throw new Error("Cross-instance registry locking is required.");
  const source = resolveConfiguredPluginRegistryManifestPath(options, options.appRoot);
  return options.withRegistryLock(`platform-plugin-registry:${source}`, async () => {
    const original = await registryFileDigest(source);
    const diagnostics: PlatformPluginRegistryDiagnostic[] = [];
    const entry = normalizePluginRegistryEntry(options.entry, diagnostics);
    if (!entry) {
      throw new Error(`Invalid platform plugin registry entry: ${diagnostics.map((item) => item.message).join("; ")}`);
    }
    const current = await readMutablePluginRegistryManifest(source);
    const previous = current.plugins.find((item) => item.id === entry.id);
    const activationId = !previous || (previous.enabled !== false) !== (entry.enabled !== false) ? randomUUID() : previous.activationId;
    if (activationId) entry.activationId = activationId; else delete entry.activationId;
    if (entry.activationScope === "marketplace" && previous && (previous.activationScope === "platform" || previous.builtIn)) {
      throw registryConflict("Marketplace cannot replace a platform-owned plugin entry.");
    }
    if (previous?.builtIn) entry.builtIn = true;
    if (previous?.activationScope && !entry.activationScope) entry.activationScope = previous.activationScope;
    if (entry.enabled === false && previous && (previous.module !== entry.module || previous.exportName !== entry.exportName)) {
      throw registryConflict("Disabling a plugin cannot replace its module or export.");
    }
    const verifyModule = entry.enabled !== false || options.validateDisabledModule === true;
    if (verifyModule) {
      if (previous && previous.enabled !== false && !options.allowModuleReplacement
        && (previous.module !== entry.module || previous.exportName !== entry.exportName
          || (entry.moduleSha256 !== undefined && previous.moduleSha256 !== undefined && entry.moduleSha256 !== previous.moduleSha256)
          || (entry.descriptorVersion !== undefined && previous.descriptorVersion !== undefined && entry.descriptorVersion !== previous.descriptorVersion))) {
        throw registryConflict("An enabled plugin already uses a different module, export, version or hash.");
      }
      const module = await localModuleIdentity(entry.module, options.appRoot);
      assertImmutableModule(module.specifier, module.sha256);
      if (previous && previous.module === entry.module && previous.moduleSha256 && previous.moduleSha256 !== module.sha256) {
        throw registryConflict("Plugin module contents changed at the same path; use an immutable new module path.");
      }
      const targetDiagnostics: PlatformPluginRegistryDiagnostic[] = [];
      const loaded = await loadPluginContribution(entry, targetDiagnostics, options.appRoot);
      if (!loaded || targetDiagnostics.some((item) => item.level === "error")) throw new Error("Plugin module or descriptor validation failed.");
      if ((await localModuleIdentity(entry.module, options.appRoot)).sha256 !== module.sha256) throw registryConflict("Plugin module changed during validation.");
      entry.moduleSha256 = module.sha256;
      entry.descriptorVersion = loaded.plugin.version;
      if (previous?.enabled !== false && previous && !options.allowModuleReplacement &&
        (previous.module !== entry.module || previous.exportName !== entry.exportName
          || (previous.moduleSha256 !== undefined && previous.moduleSha256 !== entry.moduleSha256)
          || (previous.descriptorVersion !== undefined && previous.descriptorVersion !== entry.descriptorVersion))) {
        throw registryConflict("An enabled plugin already uses a different module, export, version or hash.");
      }
      await options.validatePlugin?.(loaded.plugin, Object.freeze({ ...entry }));
    } else if (previous) {
      if (previous.module !== entry.module || previous.exportName !== entry.exportName) throw registryConflict("Disabling a plugin cannot replace its module or export.");
      entry.moduleSha256 = previous.moduleSha256;
      entry.descriptorVersion = previous.descriptorVersion;
    }
    const plugins = upsertPluginRegistryEntry(current.plugins, entry);
    const manifest: PlatformPluginRegistryManifest = {
      kind: PLATFORM_PLUGIN_REGISTRY_KIND,
      version: current.version || PLATFORM_PLUGIN_REGISTRY_VERSION,
      plugins
    };
    const body = `${JSON.stringify(manifest, null, 2)}\n`;
    if (Buffer.byteLength(body, "utf8") > PLATFORM_PLUGIN_REGISTRY_MAX_BYTES) throw new Error("Platform plugin registry exceeds its byte limit.");
    await mkdir(dirname(source), { recursive: true });
    const temporary = `${source}.${randomUUID()}.tmp`;
    try {
      const handle = await open(temporary, "wx");
      try { await handle.writeFile(body, "utf8"); await handle.sync(); } finally { await handle.close(); }
      if (verifyModule && (await localModuleIdentity(entry.module, options.appRoot)).sha256 !== entry.moduleSha256) {
        throw registryConflict("Plugin module changed before registry commit; use an immutable module path.");
      }
      if (await registryFileDigest(source) !== original) throw registryConflict("Plugin registry changed outside its lock; retry against current state.");
      await rename(temporary, source);
    } finally { await unlink(temporary).catch((error) => { if (!isNodeError(error) || error.code !== "ENOENT") throw error; }); }
    const registry = await loadPlatformPluginRegistry({
      appRoot: options.appRoot,
      manifestPath: source
  });
  return { source, manifest, registry };
  });
}

async function registryFileDigest(path: string): Promise<string | null> {
  try { return createHash("sha256").update(await readBoundedPluginRegistryManifest(path)).digest("hex"); }
  catch (error) { if (isNodeError(error) && error.code === "ENOENT") return null; throw error; }
}

async function localModuleIdentity(modulePath: string, appRoot: string): Promise<{ specifier: string; sha256: string }> {
  const initial = resolvePluginModuleSpecifier(modulePath, appRoot);
  const specifier = initial.startsWith("file:") ? initial : import.meta.resolve(initial);
  if (!specifier.startsWith("file:")) throw new Error("Plugin modules must resolve to a local immutable artifact.");
  return { specifier, sha256: createHash("sha256").update(await readFile(fileURLToPath(specifier))).digest("hex") };
}

function assertImmutableModule(specifier: string, sha256: string): void {
  const loaded = loadedLocalModuleHashes.get(specifier);
  if (loaded && loaded !== sha256) throw registryConflict("Plugin module contents changed at the same path; use an immutable new module path.");
}

async function resolvePluginRegistryManifest(
  options: LoadPlatformPluginRegistryOptions,
  diagnostics: PlatformPluginRegistryDiagnostic[],
  appRoot: string
): Promise<{ manifest: PlatformPluginRegistryManifest; source: string }> {
  if (options.manifest !== undefined) {
    const manifest = normalizePluginRegistryManifest(options.manifest, diagnostics);
    if (manifest) {
      return { manifest, source: "provided" };
    }
    diagnostics.push({
      level: "warning",
      code: "provided_manifest_invalid",
      message: "Provided platform plugin registry manifest was invalid; using built-in registry."
    });
    return { manifest: defaultPlatformPluginRegistryManifest(), source: "built-in" };
  }

  const manifestPath = resolveConfiguredPluginRegistryManifestPath(options, appRoot);
  try {
    const raw = JSON.parse(await readBoundedPluginRegistryManifest(manifestPath)) as unknown;
    const manifest = normalizePluginRegistryManifest(raw, diagnostics);
    if (manifest) {
      return { manifest, source: manifestPath };
    }
    if (hasExplicitPluginRegistryPath(options)) {
      throw new Error(`Configured platform plugin registry is invalid at ${manifestPath}`);
    }
    diagnostics.push({
      level: "warning",
      code: "configured_manifest_invalid",
      message: `Configured platform plugin registry was invalid at ${manifestPath}; using built-in registry.`
    });
  } catch (error) {
    if (hasExplicitPluginRegistryPath(options)) {
      throw new Error(`Configured platform plugin registry could not be loaded from ${manifestPath}`, { cause: error });
    }
    if (!isNodeError(error) || error.code !== "ENOENT") {
      diagnostics.push({
        level: "warning",
        code: "configured_manifest_unreadable",
        message: `Could not read platform plugin registry at ${manifestPath}; using built-in registry.`
      });
    }
  }
  return { manifest: defaultPlatformPluginRegistryManifest(), source: "built-in" };
}

function resolveConfiguredPluginRegistryManifestPath(
  options: LoadPlatformPluginRegistryOptions,
  appRoot: string
): string {
  const configuredPath = options.manifestPath ?? process.env[PLATFORM_PLUGIN_REGISTRY_PATH_ENV];
  return configuredPath ? resolve(appRoot, configuredPath) : platformPluginRegistryManifestPath(appRoot);
}

async function readMutablePluginRegistryManifest(path: string): Promise<PlatformPluginRegistryManifest> {
  try {
    const diagnostics: PlatformPluginRegistryDiagnostic[] = [];
    const manifest = normalizePluginRegistryManifest(JSON.parse(await readBoundedPluginRegistryManifest(path)) as unknown, diagnostics);
    if (manifest && diagnostics.every((item) => item.level !== "error") && new Set(manifest.plugins.map((item) => item.id)).size === manifest.plugins.length) {
      return manifest;
    }
    throw new Error(`Platform plugin registry manifest is invalid: ${diagnostics.map((item) => item.message).join("; ")}`);
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return defaultPlatformPluginRegistryManifest();
    }
    throw error;
  }
}

function hasExplicitPluginRegistryPath(options: LoadPlatformPluginRegistryOptions): boolean {
  return Boolean(options.manifestPath?.trim() || process.env[PLATFORM_PLUGIN_REGISTRY_PATH_ENV]?.trim());
}

async function readBoundedPluginRegistryManifest(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > PLATFORM_PLUGIN_REGISTRY_MAX_BYTES) {
      throw new Error(`Platform plugin registry manifest must be between 1 and ${PLATFORM_PLUGIN_REGISTRY_MAX_BYTES} bytes`);
    }
    const body = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < body.length) {
      const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
      if (!bytesRead) throw new Error("Platform plugin registry manifest ended before its declared size");
      offset += bytesRead;
    }
    return body.toString("utf8");
  } finally {
    await handle.close();
  }
}

function upsertPluginRegistryEntry(
  plugins: PlatformPluginRegistryEntry[],
  entry: PlatformPluginRegistryEntry
): PlatformPluginRegistryEntry[] {
  const replacement = { ...entry, enabled: entry.enabled !== false };
  return plugins.some((plugin) => plugin.id === entry.id)
    ? plugins.map((plugin) => plugin.id === entry.id ? replacement : plugin)
    : [...plugins, replacement];
}

function findPlatformAppRoot(start: string): string | null {
  let current = resolve(start);
  while (true) {
    if (
      existsSync(resolve(current, "apps", "api", "package.json")) &&
      existsSync(resolve(current, "packages", "shared", "package.json"))
    ) {
      return current;
    }
    const parent = resolve(current, "..");
    if (parent === current) return null;
    current = parent;
  }
}

function normalizePluginRegistryManifest(
  value: unknown,
  diagnostics: PlatformPluginRegistryDiagnostic[]
): PlatformPluginRegistryManifest | null {
  if (!isRecord(value)) {
    diagnostics.push({
      level: "error",
      code: "manifest_not_object",
      message: "Platform plugin registry manifest must be an object."
    });
    return null;
  }

  const rawPlugins = value.plugins;
  if (!Array.isArray(rawPlugins)) {
    diagnostics.push({
      level: "error",
      code: "plugins_not_array",
      message: "Platform plugin registry manifest must declare a plugins array."
    });
    return null;
  }

  const plugins = rawPlugins.flatMap((plugin) => {
    const entry = normalizePluginRegistryEntry(plugin, diagnostics);
    return entry ? [entry] : [];
  });
  if (rawPlugins.length > 0 && plugins.length === 0) {
    diagnostics.push({
      level: "error",
      code: "no_valid_plugins",
      message: "Platform plugin registry manifest did not contain any valid plugin entries."
    });
    return null;
  }

  const kind = value.kind === PLATFORM_PLUGIN_REGISTRY_KIND
    ? PLATFORM_PLUGIN_REGISTRY_KIND
    : PLATFORM_PLUGIN_REGISTRY_KIND;
  if (value.kind !== undefined && value.kind !== PLATFORM_PLUGIN_REGISTRY_KIND) {
    diagnostics.push({
      level: "warning",
      code: "manifest_kind_normalized",
      message: `Platform plugin registry kind must be ${PLATFORM_PLUGIN_REGISTRY_KIND}; normalizing provided value.`
    });
  }

  return {
    kind,
    version: nonEmptyString(value.version) ?? PLATFORM_PLUGIN_REGISTRY_VERSION,
    plugins
  };
}

function normalizePluginRegistryEntry(
  value: unknown,
  diagnostics: PlatformPluginRegistryDiagnostic[]
): PlatformPluginRegistryEntry | null {
  if (!isRecord(value)) {
    diagnostics.push({
      level: "error",
      code: "plugin_entry_not_object",
      message: "Platform plugin registry entries must be objects."
    });
    return null;
  }
  const id = nonEmptyString(value.id);
  const module = nonEmptyString(value.module);
  if (!id || !module) {
    diagnostics.push({
      level: "error",
      code: "plugin_entry_missing_identity",
      message: "Platform plugin registry entries must declare non-empty id and module values."
    });
    return null;
  }
  const exportName = nonEmptyString(value.exportName) ?? undefined;
  if ((value.activationScope !== undefined && value.activationScope !== "platform" && value.activationScope !== "marketplace")
    || (value.moduleSha256 !== undefined && (typeof value.moduleSha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.moduleSha256)))
    || (value.descriptorVersion !== undefined && !nonEmptyString(value.descriptorVersion))
    || (value.activationId !== undefined && (!nonEmptyString(value.activationId) || String(value.activationId).length > 160))) {
    diagnostics.push({ level: "error", code: "plugin_entry_invalid_metadata", message: "Plugin entry metadata is invalid." });
    return null;
  }
  return {
    id,
    module,
    exportName,
    enabled: value.enabled === false ? false : true,
    builtIn: value.builtIn === true,
    ...(value.activationScope ? { activationScope: value.activationScope as "platform" | "marketplace" } : {}),
    ...(value.activationId ? {activationId: nonEmptyString(value.activationId)!} : {}),
    ...(value.moduleSha256 ? { moduleSha256: value.moduleSha256 as string } : {}),
    ...(value.descriptorVersion ? { descriptorVersion: nonEmptyString(value.descriptorVersion)! } : {})
  };
}

async function loadPluginContributions(
  manifest: PlatformPluginRegistryManifest,
  diagnostics: PlatformPluginRegistryDiagnostic[],
  appRoot: string
): Promise<LoadedPlatformPluginContributions> {
  const plugins: PlatformPluginDescriptor[] = [];
  const runtimePresets: PlatformRuntimePresetDescriptor[] = [];
  const seen = new Set<string>();
  const seenRuntimePresets = new Set<string>();
  for (const entry of manifest.plugins) {
    if (entry.enabled === false) {
      diagnostics.push({
        level: "info",
        code: "plugin_disabled",
        message: `Platform plugin ${entry.id} is disabled by registry manifest.`,
        pluginId: entry.id,
        module: entry.module
      });
      continue;
    }
    if (seen.has(entry.id)) {
      diagnostics.push({
        level: "error",
        code: "duplicate_plugin_id",
        message: `Platform plugin ${entry.id} appears more than once in the registry manifest.`,
        pluginId: entry.id,
        module: entry.module
      });
      continue;
    }
    seen.add(entry.id);
    const contribution = await loadPluginContribution(entry, diagnostics, appRoot);
    if (contribution) {
      plugins.push(contribution.plugin);
      for (const runtimePreset of contribution.runtimePresets) {
        if (seenRuntimePresets.has(runtimePreset.id)) {
          diagnostics.push({
            level: "error",
            code: "duplicate_runtime_preset_id",
            message: `Platform runtime preset ${runtimePreset.id} is contributed by more than one plugin registry entry.`,
            pluginId: entry.id,
            module: entry.module
          });
          continue;
        }
        seenRuntimePresets.add(runtimePreset.id);
        runtimePresets.push(runtimePreset);
      }
    }
  }
  return { plugins, runtimePresets };
}

async function loadPluginContribution(
  entry: PlatformPluginRegistryEntry,
  diagnostics: PlatformPluginRegistryDiagnostic[],
  appRoot: string
): Promise<{ plugin: PlatformPluginDescriptor; runtimePresets: PlatformRuntimePresetDescriptor[] } | null> {
  try {
    const identity = await localModuleIdentity(entry.module, appRoot);
    assertImmutableModule(identity.specifier, identity.sha256);
    if (entry.moduleSha256 && entry.moduleSha256 !== identity.sha256) throw new Error("Plugin module hash does not match its pin.");
    loadedLocalModuleHashes.set(identity.specifier, identity.sha256);
    const moduleSpecifier = identity.specifier;
    const pluginModule = await import(moduleSpecifier) as PluginModule;
    const descriptor = selectPluginDescriptor(pluginModule, entry.exportName);
    if (!isPlatformPluginDescriptor(descriptor)) {
      diagnostics.push({
        level: "error",
        code: "plugin_descriptor_missing",
        message: `Platform plugin ${entry.id} did not export a valid descriptor.`,
        pluginId: entry.id,
        module: entry.module
      });
      return null;
    }
    if (descriptor.id !== entry.id) {
      diagnostics.push({
        level: "error",
        code: "plugin_descriptor_id_mismatch",
        message: `Platform plugin registry id ${entry.id} did not match descriptor id ${descriptor.id}.`,
        pluginId: entry.id,
        module: entry.module
      });
      return null;
    }
    if (entry.descriptorVersion && descriptor.version !== entry.descriptorVersion) throw new Error("Plugin descriptor version does not match its pin.");
    const runtimePresets = selectPluginRuntimePresets(pluginModule, entry, diagnostics);
    return { plugin: descriptor, runtimePresets };
  } catch {
    diagnostics.push({
      level: "error",
      code: "plugin_module_import_failed",
      message: `Could not import platform plugin module ${entry.module}.`,
      pluginId: entry.id,
      module: entry.module
    });
    return null;
  }
}

function resolvePluginModuleSpecifier(modulePath: string, appRoot: string): string {
  if (modulePath.startsWith(PLATFORM_PLUGIN_REGISTRY_APP_ROOT_PREFIX)) {
    const appRootPath = modulePath.slice(PLATFORM_PLUGIN_REGISTRY_APP_ROOT_PREFIX.length);
    return pathToFileURL(
      assertPluginModuleInsideAppRoot(appRoot, resolveAppRootPluginModulePath(appRoot, appRootPath), modulePath)
    ).href;
  }
  if (modulePath.startsWith(".")) {
    return pathToFileURL(
      assertPluginModuleInsideAppRoot(appRoot, fileURLToPath(new URL(modulePath, import.meta.url)), modulePath)
    ).href;
  }
  if (isAbsolute(modulePath)) {
    return pathToFileURL(assertPluginModuleInsideAppRoot(appRoot, resolve(modulePath), modulePath)).href;
  }
  return modulePath;
}

// Registry entries are server-authored, but they are also the merge point for
// marketplace runtime activation. Contain every filesystem-backed plugin
// module inside the platform app root so a poisoned catalog entry cannot load
// code from arbitrary locations on disk.
function assertPluginModuleInsideAppRoot(appRoot: string, candidate: string, modulePath: string): string {
  const root = resolve(appRoot);
  const resolved = resolve(candidate);
  if (relative(root, resolved).startsWith("..") || isAbsolute(relative(root, resolved))) {
    throw new Error(`Platform plugin module must stay inside the platform app root: ${modulePath}`);
  }
  return resolved;
}

function resolveAppRootPluginModulePath(appRoot: string, appRootPath: string): string {
  if (!appRootPath.endsWith(".js")) {
    throw new Error("App-root platform plugin modules must reference an explicit compiled .js artifact.");
  }
  return resolve(appRoot, appRootPath);
}

function selectPluginDescriptor(pluginModule: PluginModule, exportName?: string): unknown {
  if (exportName && pluginModule[exportName]) {
    return pluginModule[exportName];
  }
  return pluginModule.default ?? pluginModule.platformPluginDescriptor ?? pluginModule.pluginDescriptor;
}

function selectPluginRuntimePresets(
  pluginModule: PluginModule,
  entry: PlatformPluginRegistryEntry,
  diagnostics: PlatformPluginRegistryDiagnostic[]
): PlatformRuntimePresetDescriptor[] {
  const rawRuntimePresets = pluginModule.platformRuntimePresets ??
    pluginModule.runtimePresets ??
    pluginModule.pluginRuntimePresets ??
    pluginModule.runtimePreset;
  const candidates = Array.isArray(rawRuntimePresets)
    ? rawRuntimePresets
    : rawRuntimePresets === undefined
      ? []
      : [rawRuntimePresets];
  const runtimePresets: PlatformRuntimePresetDescriptor[] = [];
  for (const candidate of candidates) {
    if (!isPlatformRuntimePresetDescriptor(candidate)) {
      diagnostics.push({
        level: "error",
        code: "plugin_runtime_preset_invalid",
        message: `Platform plugin ${entry.id} exported an invalid runtime preset contribution.`,
        pluginId: entry.id,
        module: entry.module
      });
      continue;
    }
    if (candidate.pluginIds && !candidate.pluginIds.includes(entry.id)) {
      diagnostics.push({
        level: "warning",
        code: "plugin_runtime_preset_unbound",
        message: `Platform runtime preset ${candidate.id} does not declare contributing plugin ${entry.id} in pluginIds.`,
        pluginId: entry.id,
        module: entry.module
      });
    }
    runtimePresets.push(candidate);
  }
  return runtimePresets;
}

function isPlatformPluginDescriptor(value: unknown): value is PlatformPluginDescriptor {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.id === "string" && isRecord(value.title)
    && (value.version === undefined || (typeof value.version === "string" && value.version.trim().length > 0));
}

function isPlatformRuntimePresetDescriptor(value: unknown): value is PlatformRuntimePresetDescriptor {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.id === "string" &&
    isRecord(value.title) &&
    typeof value.create === "function";
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
