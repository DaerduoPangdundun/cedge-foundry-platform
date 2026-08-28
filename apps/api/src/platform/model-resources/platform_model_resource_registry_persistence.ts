import type {
  PlatformModelAsset,
  PlatformModelBinding,
  PlatformModelEndpoint,
  PlatformVectorIndex
} from "#shared/model-resources";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface StoredModelResourceRegistry {
  version: 1;
  generatedAt: string;
  assets: PlatformModelAsset[];
  endpoints: PlatformModelEndpoint[];
  bindings: PlatformModelBinding[];
  vectorIndexes: PlatformVectorIndex[];
}

export interface ModelResourceRegistryUpsertOperation extends PlatformTenantScope {
  kind: "model-resource-registry.upsert";
  namespace: string;
  registry: StoredModelResourceRegistry;
}

export interface PlatformModelResourceRegistryPersistence {
  getRegistry(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredModelResourceRegistry | null>;
}
