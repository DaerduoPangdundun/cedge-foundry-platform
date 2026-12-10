import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import {
  PLATFORM_MARKETPLACE_CATALOG
} from "../core/platform_core_runtime_seed.js";
import { PLATFORM_AIP_NOW_MARKETPLACE_PRODUCTS } from "./foundry_platform_aip_now_products.js";
import { PLATFORM_AGENT_REFERENCE_MARKETPLACE_PRODUCTS } from "./foundry_platform_agent_reference_products.js";

export const PLATFORM_VERTICAL_MARKETPLACE_PRODUCTS: NonNullable<MarketplaceCatalogSeed["products"]> = PLATFORM_AIP_NOW_MARKETPLACE_PRODUCTS;

export const FOUNDRY_PLATFORM_MARKETPLACE_CATALOG: MarketplaceCatalogSeed = {
  ...PLATFORM_MARKETPLACE_CATALOG,
  products: [
    ...(PLATFORM_MARKETPLACE_CATALOG.products ?? []),
    ...PLATFORM_VERTICAL_MARKETPLACE_PRODUCTS,
    ...PLATFORM_AGENT_REFERENCE_MARKETPLACE_PRODUCTS
  ]
};
