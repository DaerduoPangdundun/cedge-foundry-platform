import type { PlatformMarketplaceContext } from "./marketplace_service_context.js";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";

import { createMarketplaceServiceScope } from "./marketplace_service_scope.js";
import { createMarketplaceCatalogReader } from "./marketplace_catalog_service.js";
import { createMarketplaceAuthoringPreview } from "./marketplace_authoring_preview.js";
import { createMarketplaceInstallationPreview } from "./marketplace_installation_preview.js";
import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";
import { createMarketplaceCatalogOperations } from "./marketplace_catalog_operations.js";
import { createMarketplaceAuthoringOperations } from "./marketplace_authoring_operations.js";
import { createMarketplaceTransferOperations } from "./marketplace_transfer_operations.js";
import { createMarketplacePolicyOperations } from "./marketplace_policy_operations.js";
import { createMarketplaceLifecycleOperations } from "./marketplace_lifecycle_operations.js";
import { createMarketplaceAutoUpgradeOperations } from "./marketplace_auto_upgrade_operations.js";
import { createMarketplaceInstallationQueries } from "./marketplace_installation_queries.js";
import { createMarketplaceHubOperations } from "./marketplace_hub_operations.js";
import { createMarketplaceBatchOperations } from "./marketplace_batch_operations.js";
import { createMarketplaceUninstallOperations } from "./marketplace_uninstall_operations.js";
import { createMarketplaceInstallOperations } from "./marketplace_install_operations.js";

export function createMarketplaceService(
  appRoot: string,
  catalog: MarketplaceCatalogSeed,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: PlatformMarketplaceContext = {},
  tenantLocked = false
): PlatformMarketplaceService {
 const scope = createMarketplaceServiceScope(appRoot, catalog, storage, persistence, context, tenantLocked);
 const { productTransferDownloads } = scope;
 const readModel = createMarketplaceCatalogReader(scope);
 const authoring = createMarketplaceAuthoringPreview({ ...scope, ...readModel });
 const previews = createMarketplaceInstallationPreview({ ...scope, ...readModel });
 // Construct one service identity before installing its mutually referential operations.
 // No operation is invoked until the fully assembled service is returned.
 const service = {
forTenant: (tenant) => createMarketplaceService(appRoot, catalog, storage, persistence, {
      ...context,
      productTransferDownloads,
      tenant: { ...context.tenant, ...tenant },
      ...(context.foundryConfig
        ? { foundryConfig: context.foundryConfig.forTenant(tenant) }
        : {})
    }, true)
 } as PlatformMarketplaceService;
 const dependencies: MarketplaceServiceDependencies = { ...scope, ...readModel, ...authoring, ...previews, service };
 Object.assign(service,
  createMarketplaceCatalogOperations(dependencies),
  createMarketplaceAuthoringOperations(dependencies),
  createMarketplaceTransferOperations(dependencies),
  createMarketplacePolicyOperations(dependencies),
  createMarketplaceLifecycleOperations(dependencies),
  createMarketplaceAutoUpgradeOperations(dependencies),
  createMarketplaceInstallationQueries(dependencies),
  createMarketplaceHubOperations(dependencies),
  createMarketplaceBatchOperations(dependencies),
  createMarketplaceUninstallOperations(dependencies),
  createMarketplaceInstallOperations(dependencies)
 );
 return service;
}
