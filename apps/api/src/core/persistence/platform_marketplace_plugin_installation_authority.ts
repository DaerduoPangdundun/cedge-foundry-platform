import type { MarketplaceInstallation } from "#shared/marketplace";
import type { MarketplacePluginInstallationAuthorityOptions } from "../../platform/experience_persistence.js";

export function assertMarketplacePluginAuthorityLookup(namespace: string, options: MarketplacePluginInstallationAuthorityOptions): void {
  if (!namespace?.trim() || !options || [options.organizationId, options.spaceId, options.projectId, options.pluginId, options.module]
    .some((value) => typeof value !== "string" || !value.trim())) throw new Error("Marketplace plugin authority requires explicit namespace, tenant, project and plugin identity.");
  if (options.moduleSha256 !== undefined && !/^[a-f0-9]{64}$/.test(options.moduleSha256)) throw new Error("Marketplace plugin module hash is invalid.");
  if (options.descriptorVersion !== undefined && !options.descriptorVersion.trim()) throw new Error("Marketplace plugin descriptor version is invalid.");
}

export function marketplacePluginInstallationMatches(installation: MarketplaceInstallation, options: MarketplacePluginInstallationAuthorityOptions): boolean {
  const runtime = installation.activation?.runtime;
  const plugin = runtime?.plugin;
  return installation.projectId === options.projectId && installation.status === "installed" && runtime?.status === "active"
    && plugin?.pluginId === options.pluginId && plugin.module === options.module
    && (plugin.exportName ?? null) === (options.exportName ?? null)
    && (options.moduleSha256 === undefined || plugin.moduleSha256 === options.moduleSha256)
    && (options.descriptorVersion === undefined || plugin.descriptorVersion === options.descriptorVersion);
}
