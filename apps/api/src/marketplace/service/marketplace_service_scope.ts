import type { PlatformMarketplaceContext } from "./marketplace_service_context.js";
import { createMarketplaceProductTransferDownloadRegistry } from "../products/marketplace_product_transfer_download.js";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export function createMarketplaceServiceScope(
  appRoot: string,
  catalog: MarketplaceCatalogSeed,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: PlatformMarketplaceContext = {},
  tenantLocked = false
){
const productTransferDownloads = context.productTransferDownloads
    ?? createMarketplaceProductTransferDownloadRegistry();
const scopedFilters = <T extends PlatformTenantScope>(filters: T): T & PlatformTenantScope => (
    tenantLocked ? { ...filters, ...context.tenant } : { ...context.tenant, ...filters }
  ) as T & PlatformTenantScope;
const connectedHubDependencies = (filters: PlatformTenantScope = {}) => ({
    namespace: persistenceNamespace(storage.namespace),
    tenant: scopedFilters(filters),
    persistence,
    secrets: context.connectedHubSecrets,
    client: context.connectedHubClient,
  });
const installationDraftDependencies = (filters: PlatformTenantScope = {}) => ({
    namespace: persistenceNamespace(storage.namespace),
    tenant: scopedFilters(filters),
    persistence,
  });
return { appRoot, catalog, storage, persistence, context, productTransferDownloads, scopedFilters, connectedHubDependencies, installationDraftDependencies };
}
export type MarketplaceServiceScope = ReturnType<typeof createMarketplaceServiceScope>;
