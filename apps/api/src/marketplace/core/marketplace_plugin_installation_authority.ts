import { createHash } from "node:crypto";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPluginRegistryEntry } from "../../core/plugins/platform_plugin_registry.js";
import type { PlatformOperationContext } from "../../platform/operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../platform/operations/platform_operation_registry.js";
import { marketplacePluginInstallationMatches } from "../../core/persistence/platform_marketplace_plugin_installation_authority.js";

export function createMarketplacePluginInstallationAuthority(persistence: PlatformPersistenceService, namespace: string) {
  return async (entry: PlatformPluginRegistryEntry, context: PlatformOperationContext) => {
    const fail = () => new PlatformOperationError("operation_unavailable", "Marketplace plugin requires a current pinned project installation; reconcile the installation to migrate legacy authority.", 404);
    if (!namespace?.trim() || !context.organizationId?.trim() || !context.spaceId?.trim() || !context.access.projectId?.trim()
      || entry.enabled === false || !entry.moduleSha256 || !entry.descriptorVersion || !persistence.experience?.getMarketplacePluginInstallationAuthority) throw fail();
    const options = { organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId,
      pluginId: entry.id, module: entry.module, ...(entry.exportName ? { exportName: entry.exportName } : {}),
      moduleSha256: entry.moduleSha256, descriptorVersion: entry.descriptorVersion };
    const installation = await persistence.experience.getMarketplacePluginInstallationAuthority(namespace, options);
    const activationId = installation?.activation?.runtime.activationId;
    if (!installation || !activationId?.trim() || !marketplacePluginInstallationMatches(installation, options)) throw fail();
    return { provider: "marketplace.plugin-installation.v1" as const, revision: createHash("sha256").update(JSON.stringify([
      installation.installationId, activationId, entry.activationId ?? null, entry.id, entry.module, entry.exportName ?? null, entry.moduleSha256, entry.descriptorVersion
    ])).digest("hex") };
  };
}
