import { existsSync } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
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
}

export interface InstallPlatformPluginRegistryEntryResult {
  source: string;
  manifest: PlatformPluginRegistryManifest;
  registry: PlatformPluginRegistry;
}

type PluginModule = Record<string, unknown>;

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
  const diagnostics: PlatformPluginRegistryDiagnostic[] = [];
  const entry = normalizePluginRegistryEntry(options.entry, diagnostics);
  if (!entry) {
    throw new Error(`Invalid platform plugin registry entry: ${diagnostics.map((item) => item.message).join("; ")}`);
  }
  const source = resolveExplicitPluginRegistryManifestPath(options.manifestPath, options.appRoot);
  const current = await readMutablePluginRegistryManifest(source);
  const plugins = upsertPluginRegistryEntry(current.plugins, entry);
  const manifest: PlatformPluginRegistryManifest = {
    kind: PLATFORM_PLUGIN_REGISTRY_KIND,
    version: current.version || PLATFORM_PLUGIN_REGISTRY_VERSION,
    plugins
  };
  await mkdir(dirname(source), { recursive: true });
  await writeFile(source, `${JSON.stringify(manifest, null, 2)}\n`);
  const registry = await loadPlatformPluginRegistry({
    appRoot: options.appRoot,
    manifestPath: source
  });
  return { source, manifest, registry };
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

function resolveExplicitPluginRegistryManifestPath(manifestPath: string | undefined, appRoot: string): string {
  return manifestPath ? resolve(appRoot, manifestPath) : platformPluginRegistryManifestPath(appRoot);
}

async function readMutablePluginRegistryManifest(path: string): Promise<PlatformPluginRegistryManifest> {
  try {
    const diagnostics: PlatformPluginRegistryDiagnostic[] = [];
    const manifest = normalizePluginRegistryManifest(JSON.parse(await readBoundedPluginRegistryManifest(path)) as unknown, diagnostics);
    if (manifest) {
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
  const next = plugins.filter((plugin) => plugin.id !== entry.id);
  next.push({ ...entry, enabled: entry.enabled !== false });
  return next;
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
  return {
    id,
    module,
    exportName,
    enabled: value.enabled === false ? false : true,
    builtIn: value.builtIn === true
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
    const moduleSpecifier = resolvePluginModuleSpecifier(entry.module, appRoot);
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
  return typeof value.id === "string" && isRecord(value.title);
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
