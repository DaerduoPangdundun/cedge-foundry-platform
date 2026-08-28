import type {
  MarketplaceConnectedHub,
  MarketplaceConnectedHubPublication,
} from "#shared/marketplace";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface MarketplaceConnectedHubStoredRecord<T> {
  payload: T;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceConnectedHubUpsertOptions {
  createdAt: string;
  updatedAt: string;
  expectedUpdatedAt?: string;
}

export interface PlatformMarketplaceConnectedHubPersistence {
  listHubs(
    namespace: string,
    tenant?: PlatformTenantScope,
    limit?: number,
  ): Promise<Array<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHub>>>;
  getHub(
    namespace: string,
    hubId: string,
    tenant?: PlatformTenantScope,
  ): Promise<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHub> | null>;
  upsertHub(
    namespace: string,
    hub: MarketplaceConnectedHub,
    options: MarketplaceConnectedHubUpsertOptions,
    tenant?: PlatformTenantScope,
  ): Promise<void>;
  getPublication(
    namespace: string,
    publicationId: string,
    tenant?: PlatformTenantScope,
  ): Promise<MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHubPublication> | null>;
  upsertPublication(
    namespace: string,
    publication: MarketplaceConnectedHubPublication,
    options: MarketplaceConnectedHubUpsertOptions,
    tenant?: PlatformTenantScope,
  ): Promise<void>;
}
