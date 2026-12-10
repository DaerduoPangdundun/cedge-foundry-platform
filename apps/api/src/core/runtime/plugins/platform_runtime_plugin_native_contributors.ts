import { createPlatformPluginActionRuntimeAuthority } from "../../plugins/platform_plugin_action_authority.js";
import type { PlatformPluginRegistry } from "../../plugins/platform_plugin_registry.js";
import { createMarketplacePluginInstallationAuthority } from "../../../marketplace/core/marketplace_plugin_installation_authority.js";
import type { PlatformRuntime } from "../platform_runtime_core.js";
import { composePlatformPluginDataConnectionContributors } from "./platform_runtime_plugin_data_connections.js";

/** Collect once at startup. Consumers must still construct the actual native services. */
export function composePlatformPluginNativeContributors(options: {
  appRoot: string;
  runtime: PlatformRuntime;
  registry: PlatformPluginRegistry;
}) {
  const { appRoot, runtime, registry } = options;
  const seen = new Set<string>();
  // Validate all owners before invoking any descriptor code, including adapters.
  const owned = registry.plugins.map(plugin => {
    const entries = registry.manifest.plugins.filter(entry => entry.id === plugin.id && entry.enabled !== false);
    if (seen.has(plugin.id) || entries.length !== 1) throw new Error(`Native plugin '${plugin.id}' requires one loaded registry owner.`);
    seen.add(plugin.id);
    const entry = entries[0]!;
    if (entry.descriptorVersion !== undefined && entry.descriptorVersion !== plugin.version) throw new Error(`Native plugin '${plugin.id}' registry version differs from its descriptor.`);
    return { plugin, entry };
  });
  const connectors = composePlatformPluginDataConnectionContributors(options);
  const contributions = owned.map(({ plugin, entry }) => ({
    entry,
    actions: plugin.actionContributions?.(runtime) ?? [],
    executors: plugin.governedWriteExecutorContributions?.(runtime) ?? [],
    ontology: plugin.ontologyContributions?.(runtime) ?? [],
    records: plugin.dataConnectionObjectRecordExtensions?.(runtime) ?? [],
    providers: plugin.objectProviderRegistryExtensions?.(runtime) ?? [],
    objectSources: plugin.ontologyObjectSourceContributions?.(runtime) ?? []
  }));
  const owners = contributions.flatMap(({ actions, entry }) => actions.map(action => ({ action, entry })));
  const actionRuntimeAuthority = createPlatformPluginActionRuntimeAuthority({
    appRoot,
    ...(registry.source !== "built-in" && registry.source !== "provided" ? { manifestPath: registry.source } : {}),
    owners,
    resolveInstallationAuthority: async (entry, scope) => {
      const persistence = runtime.services?.persistence;
      if (!persistence) throw Object.assign(new Error("Action installation authority is not ready."), { status: 503 });
      return createMarketplacePluginInstallationAuthority(persistence, runtime.id)(entry, {
        actor: scope.actor!, organizationId: scope.organizationId!, spaceId: scope.spaceId!,
        access: { ...scope, principal: { id: scope.actor! } }
      });
    }
  });
  return {
    ...connectors,
    actionTypes: owners.map(({ action }) => action),
    actionRuntimeAuthority,
    governedWriteExecutorBindings: contributions.flatMap(value => value.executors),
    ontologyContributions: contributions.flatMap(value => value.ontology),
    dataConnectionObjectRecordExtensions: contributions.flatMap(value => value.records),
    objectProviderRegistryExtensions: contributions.flatMap(value => value.providers),
    ontologyObjectSourceProviders: contributions.flatMap(value => value.objectSources)
  };
}
