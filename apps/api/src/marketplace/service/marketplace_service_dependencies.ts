import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { MarketplaceServiceScope } from "./marketplace_service_scope.js";
import type { createMarketplaceCatalogReader } from "./marketplace_catalog_service.js";
import type { createMarketplaceAuthoringPreview } from "./marketplace_authoring_preview.js";
import type { createMarketplaceInstallationPreview } from "./marketplace_installation_preview.js";

export type MarketplaceCatalogReader = ReturnType<typeof createMarketplaceCatalogReader>;
export type MarketplaceServiceDependencies = MarketplaceServiceScope & MarketplaceCatalogReader
  & ReturnType<typeof createMarketplaceAuthoringPreview>
  & ReturnType<typeof createMarketplaceInstallationPreview>
  & { service: PlatformMarketplaceService };
