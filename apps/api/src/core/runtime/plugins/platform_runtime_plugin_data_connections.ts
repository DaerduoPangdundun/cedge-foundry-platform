import type { DataConnectionConnectorAdapter } from "../../../data_connection/connectors/adapter.js";
import type { ResolveDataConnectionSourceRuntimeAuthority } from "../../../data_connection/scope/source_runtime_authority.js";
import { createMarketplacePluginInstallationAuthority } from "../../../marketplace/core/marketplace_plugin_installation_authority.js";
import type { PlatformPluginRegistry } from "../../plugins/platform_plugin_registry.js";
import { createPlatformPluginSourceRuntimeAuthority } from "../../plugins/platform_plugin_source_authority.js";
import type { PlatformRuntime } from "../platform_runtime_core.js";

/** Startup composition, not a hot-activation or installation authorization. */
export function composePlatformPluginDataConnectionContributors(options: {
  appRoot: string;
  runtime: PlatformRuntime;
  registry: PlatformPluginRegistry;
}): {
  dataConnectionConnectorAdapters: DataConnectionConnectorAdapter[];
  dataConnectionSourceRuntimeAuthority: ResolveDataConnectionSourceRuntimeAuthority;
} {
  const {appRoot, runtime, registry} = options;
  const connectors = registry.plugins.flatMap(plugin => {
    const entry = registry.manifest.plugins.find(candidate => candidate.id === plugin.id && candidate.enabled !== false);
    const adapters = plugin.dataConnectionConnectorAdapters?.(runtime) ?? [];
    if (adapters.length && !entry) throw new Error(`Connector plugin '${plugin.id}' has no loaded registry owner.`);
    return adapters.map(adapter => ({adapter, entry: entry!}));
  });
  const dataConnectionSourceRuntimeAuthority = createPlatformPluginSourceRuntimeAuthority({
    appRoot,
    ...(registry.source !== "built-in" && registry.source !== "provided" ? {manifestPath: registry.source} : {}),
    owners: connectors.map(({adapter, entry}) => ({sourceTypeId: adapter.manifest.sourceTypeId, entry})),
    resolveInstallationAuthority: async (entry, scope) => {
      // The real persistence bag is attached after the native services are built.
      const persistence = runtime.services?.persistence;
      if (!persistence) throw Object.assign(new Error("Connector installation authority is not ready."), {status: 503});
      return createMarketplacePluginInstallationAuthority(persistence, runtime.id)(entry, {
        actor: scope.actor!, organizationId: scope.organizationId!, spaceId: scope.spaceId!,
        access: {projectId: scope.projectId!, organizationId: scope.organizationId!, spaceId: scope.spaceId!, mode: "read",
          principal: {id: scope.actor!, source: "verified_session", permissions: []}}
      });
    }
  });
  return {dataConnectionConnectorAdapters: connectors.map(({adapter}) => adapter), dataConnectionSourceRuntimeAuthority};
}
