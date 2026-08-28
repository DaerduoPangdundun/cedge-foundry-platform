import type { PlatformObjectProviderRegistryResponse } from "#shared/objects";
import { platformObjectProviderRegistry } from "../../platform/objects/platform_object_provider.js";
import { MANUFACTURING_SEED_OBJECT_PROVIDERS } from "./manufacturing_seed_object_providers.js";

export { MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE } from "./manufacturing_seed_object_model.js";
export { buildManufacturingSeedObjectRecords } from "./manufacturing_seed_object_materialization.js";
export { MANUFACTURING_SEED_OBJECT_PROVIDERS } from "./manufacturing_seed_object_providers.js";

export function manufacturingSeedObjectProviderRegistry(): PlatformObjectProviderRegistryResponse {
  return platformObjectProviderRegistry(MANUFACTURING_SEED_OBJECT_PROVIDERS);
}
