import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { createMarketplacePluginInstallationAuthority } from "../../marketplace/core/marketplace_plugin_installation_authority.js";
import {
  createRuntimePluginOperationLifecycle, registerRuntimePluginOperationLifecycle
} from "../../core/runtime/plugins/platform_runtime_plugin_operations.js";

export function attachPlatformCoreRuntimePluginOperations(
  services: PlatformRuntimeServices,
  options: { appRoot: string; persistence: PlatformPersistenceService; namespace: string }
): void {
  if (!services.tools?.operations) return;
  registerRuntimePluginOperationLifecycle(services.tools, createRuntimePluginOperationLifecycle({
    appRoot: options.appRoot,
    services,
    resolveInstallationAuthority: createMarketplacePluginInstallationAuthority(options.persistence, options.namespace)
  }));
}
