import { createHash } from "node:crypto";
import type { PlatformOperationScopeAuthority } from "#shared/platform-operations";
import type { PlatformPluginDescriptor } from "../../plugins/platform_plugins.js";
import {
  loadPlatformPluginRegistry, readPlatformPluginRegistryManifest,
  type PlatformPluginRegistry, type PlatformPluginRegistryEntry
} from "../../plugins/platform_plugin_registry.js";
import {
  PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution
} from "../../../platform/operations/platform_operation_registry.js";
import { PLATFORM_OPERATION_INSTALLATION_SCOPE_PROVIDER } from "../../../platform/operations/platform_operation_scope_authority.js";
import type { PlatformRuntimeServices, PlatformToolService } from "../platform_runtime_services.js";

export interface RuntimePluginOperationActivation {
  pluginId: string;
  status: "active" | "requires_restart" | "failed";
  operationApiNames: string[];
  reason?: string;
}

export interface RuntimePluginOperationLifecycle {
  validatePlugin(plugin: PlatformPluginDescriptor, entry: PlatformPluginRegistryEntry): void | Promise<void>;
  activate(registry: PlatformPluginRegistry): Promise<RuntimePluginOperationActivation[]>;
  refresh(): Promise<RuntimePluginOperationActivation[]>;
  bind(services: PlatformRuntimeServices, composedPlugins: PlatformPluginDescriptor[], registry?: PlatformPluginRegistry): void;
  contributions(plugin: PlatformPluginDescriptor): PlatformOperationContribution[];
}

export interface RuntimePluginOperationLifecycleOptions {
  appRoot: string;
  services: PlatformRuntimeServices;
  manifestPath?: string;
  resolveInstallationAuthority(entry: PlatformPluginRegistryEntry, context: PlatformOperationContext): Promise<PlatformOperationScopeAuthority>;
}

const lifecycles = new WeakMap<NonNullable<PlatformToolService["operations"]>, RuntimePluginOperationLifecycle>();
export function registerRuntimePluginOperationLifecycle(tools: PlatformToolService | undefined, lifecycle: RuntimePluginOperationLifecycle): void {
  if (!tools?.operations) throw new Error("Runtime plugin operations require an operation registry.");
  if (lifecycles.has(tools.operations)) throw new Error("Runtime plugin operation lifecycle is already registered.");
  lifecycles.set(tools.operations, lifecycle);
}
export function runtimePluginOperationLifecycle(tools: PlatformToolService | undefined): RuntimePluginOperationLifecycle | undefined {
  return tools?.operations ? lifecycles.get(tools.operations) : undefined;
}

const entryIdentity = (entry: PlatformPluginRegistryEntry) => JSON.stringify([
  entry.id, entry.module, entry.exportName ?? null, entry.moduleSha256 ?? null,
  entry.descriptorVersion ?? null, entry.activationScope ?? null, entry.builtIn === true
]);
const managed = (entry: PlatformPluginRegistryEntry) => entry.activationScope === "marketplace"
  || (entry.activationScope !== "platform" && !entry.builtIn);
const ownerOf = (plugin: PlatformPluginDescriptor) => ({ kind: "plugin" as const, id: plugin.id, ...(plugin.version ? { version: plugin.version } : {}) });
function nativeContributions(plugin: PlatformPluginDescriptor): boolean {
  return Boolean(plugin.services || plugin.capabilities?.length || plugin.routes?.length || plugin.routeContext
    || plugin.actionContributions || plugin.governedWriteExecutorContributions || plugin.dataConnectionConnectorAdapters
    || plugin.ontologyContributions || plugin.dataConnectionObjectRecordExtensions || plugin.objectProviderRegistryExtensions
    || plugin.ontologyObjectSourceContributions);
}

/** Trusted in-process composition only. Installation records, rather than this cache, grant scoped access. */
export function createRuntimePluginOperationLifecycle(options: RuntimePluginOperationLifecycleOptions): RuntimePluginOperationLifecycle {
  let services = options.services;
  const operations = services.tools?.operations;
  if (!operations) throw new Error("Runtime plugin operations require an operation registry.");
  const composed = new Map<string, PlatformPluginDescriptor>();
  const configured = new Map<string, PlatformPluginRegistryEntry>();
  const activated = new Map<string, { identity: string; plugin: PlatformPluginDescriptor; receipt: RuntimePluginOperationActivation }>();
  let registryDigest: string | undefined;
  let receipts: RuntimePluginOperationActivation[] = [];
  let queue: Promise<unknown> = Promise.resolve();

  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task, task);
    queue = result.catch(() => undefined);
    return result;
  }

  function contributions(plugin: PlatformPluginDescriptor, entry?: PlatformPluginRegistryEntry): PlatformOperationContribution[] {
    const declared = plugin.operationContributions?.(services) ?? [];
    if (!entry) return declared;
    const identity = entryIdentity(entry);
    return declared.map((operation) => {
      if (operation.definition.scopeAuthority || operation.resolveScopeAuthority) {
        throw new Error(`Plugin '${plugin.id}' already declares a scope authority; an explicit composition adapter is required.`);
      }
      return {
        ...operation,
        definition: { ...operation.definition, ...(managed(entry) ? {scope: "project" as const} : {}), scopeAuthority: { provider: managed(entry) ? PLATFORM_OPERATION_INSTALLATION_SCOPE_PROVIDER : "platform.plugin-registry.v1" } },
        async resolveScopeAuthority(context) {
          const current = (await readPlatformPluginRegistryManifest(options)).manifest.plugins.find((candidate) => candidate.id === entry.id);
          if (!current || current.enabled === false || entryIdentity(current) !== identity) {
            throw new PlatformOperationError("operation_unavailable", "Plugin activation is no longer available.", 404);
          }
          const installation = managed(current) ? await options.resolveInstallationAuthority(current, context)
            : {provider: "platform.plugin-registry.v1", revision: entryIdentity(current)};
          return {...installation, revision: createHash("sha256").update(JSON.stringify([installation, current.activationId ?? null])).digest("hex")};
        }
      };
    });
  }

  function revoke(id: string): void {
    const previous = activated.get(id);
    if (previous) operations!.replaceOwner(ownerOf(previous.plugin), []);
    activated.delete(id);
  }

  function reconcile(registry: PlatformPluginRegistry): RuntimePluginOperationActivation[] {
    configured.clear();
    for (const entry of registry.manifest.plugins) configured.set(entry.id, entry);
    const current = new Map(registry.manifest.plugins.filter((entry) => entry.enabled !== false).map((entry) => [entry.id, entry]));
    for (const id of activated.keys()) if (!current.has(id)) revoke(id);
    const next: RuntimePluginOperationActivation[] = [];
    for (const entry of current.values()) {
      const plugin = registry.plugins.find((candidate) => candidate.id === entry.id);
      const identity = entryIdentity(entry);
      const existing = activated.get(entry.id);
      if (plugin && existing?.identity === identity && existing.plugin === plugin) {
        next.push(existing.receipt);
        continue;
      }
      if (!plugin || registry.diagnostics.some((diagnostic) => diagnostic.level === "error" && diagnostic.pluginId === entry.id)) {
        revoke(entry.id);
        next.push({ pluginId: entry.id, status: "failed", operationApiNames: [], reason: "Plugin descriptor failed registry validation." });
        continue;
      }
      if (nativeContributions(plugin) && composed.get(entry.id) !== plugin) {
        revoke(entry.id);
        next.push({ pluginId: entry.id, status: "requires_restart", operationApiNames: [], reason: "Native plugin services and providers must be composed during runtime startup." });
        continue;
      }
      try {
        const declared = contributions(plugin, entry);
        operations!.replaceOwner(ownerOf(plugin), declared);
        const receipt: RuntimePluginOperationActivation = { pluginId: entry.id, status: "active", operationApiNames: declared.map((operation) => operation.definition.apiName) };
        activated.set(entry.id, { identity, plugin, receipt });
        next.push(receipt);
      } catch (error) {
        revoke(entry.id);
        next.push({ pluginId: entry.id, status: "failed", operationApiNames: [], reason: error instanceof Error ? error.message : "Plugin operation activation failed." });
      }
    }
    receipts = next;
    return structuredClone(next);
  }

  async function refresh(expected?: PlatformPluginRegistry): Promise<RuntimePluginOperationActivation[]> {
    return serialized(async () => {
      try {
        const metadata = await readPlatformPluginRegistryManifest(options);
        const digest = createHash("sha256").update(JSON.stringify(metadata.manifest)).digest("hex");
        if (digest !== registryDigest) {
          const registry = await loadPlatformPluginRegistry({ ...options, manifestPath: metadata.source });
          reconcile(registry);
          registryDigest = createHash("sha256").update(JSON.stringify(registry.manifest)).digest("hex");
        }
        const result = structuredClone(receipts);
        for (const entry of expected?.manifest.plugins ?? []) {
          if (entry.enabled === false) continue;
          const current = configured.get(entry.id);
          if (expected!.source === metadata.source && current && current.enabled !== false && entryIdentity(current) === entryIdentity(entry)) continue;
          const receipt: RuntimePluginOperationActivation = { pluginId: entry.id, status: "failed", operationApiNames: [], reason: "Plugin registry changed after installation preparation; reconcile against the current module." };
          const index = result.findIndex((item) => item.pluginId === entry.id);
          if (index < 0) result.push(receipt); else result[index] = receipt;
        }
        return result;
      } catch (error) {
        const affected = new Set([...activated.keys(), ...(expected?.manifest.plugins.filter((entry) => entry.enabled !== false).map((entry) => entry.id) ?? [])]);
        const failed = [...affected].map((pluginId) => ({ pluginId, status: "failed" as const, operationApiNames: [], reason: "Plugin registry is unavailable." }));
        for (const id of activated.keys()) revoke(id);
        registryDigest = undefined;
        receipts = failed;
        return structuredClone(failed);
      }
    });
  }

  return {
    validatePlugin(plugin, entry) { operations.validateOwner(ownerOf(plugin), contributions(plugin, entry)); },
    // Reread under our local queue: another instance may have changed the registry after installation prepared it.
    activate: (registry) => { registryDigest = undefined; return refresh(registry); },
    refresh: () => refresh(),
    bind(currentServices, plugins, registry) {
      if (currentServices.tools?.operations !== operations) throw new Error("Plugin lifecycle cannot move to another operation registry.");
      services = currentServices;
      composed.clear(); configured.clear(); activated.clear(); registryDigest = undefined;
      for (const plugin of plugins) composed.set(plugin.id, plugin);
      for (const entry of registry?.manifest.plugins ?? []) configured.set(entry.id, entry);
      for (const plugin of plugins) {
        const entry = configured.get(plugin.id);
        if (!entry || entry.enabled === false) continue;
        activated.set(plugin.id, { identity: entryIdentity(entry), plugin,
          receipt: { pluginId: plugin.id, status: "active", operationApiNames: contributions(plugin, entry).map((operation) => operation.definition.apiName) } });
      }
    },
    contributions: (plugin) => contributions(plugin, configured.get(plugin.id))
  };
}
