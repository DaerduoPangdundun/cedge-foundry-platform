import type {
  MarketplaceCatalogOptions,
  MarketplaceCatalogResponse,
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationsResponse,
  MarketplaceStore
} from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { MarketplaceContext } from "./marketplace.js";
import { withMarketplaceCatalog } from "./marketplace_product_contract.js";
import {
  MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  listInstallationsInternal,
  listInstallationsPageInternal,
  marketplaceInstallationPageLimit,
  marketplaceInstallationStorageMetadata,
  marketplaceRoot
} from "./marketplace_installation_repository.js";

function nowIso(): string {
  return new Date().toISOString();
}

function storesWithCounts(catalog: MarketplaceCatalogSeed): MarketplaceStore[] {
  const productCounts = new Map<string, number>();
  for (const product of catalog.products ?? []) {
    productCounts.set(product.storeId, (productCounts.get(product.storeId) ?? 0) + 1);
  }
  return (catalog.stores ?? []).map((store) => ({
    ...store,
    productCount: productCounts.get(store.storeId) ?? 0
  }));
}

/** Catalog projection and installation queries share one read boundary. */
export async function getMarketplaceCatalog(
  appRoot: string,
  catalogSeed?: MarketplaceCatalogSeed
): Promise<MarketplaceCatalogResponse>;
export async function getMarketplaceCatalog(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed | undefined,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  filters?: MarketplaceContext,
  options?: MarketplaceCatalogOptions
): Promise<MarketplaceCatalogResponse>;
export async function getMarketplaceCatalog(
  _appRoot: string,
  catalogSeed?: MarketplaceCatalogSeed,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  options: MarketplaceCatalogOptions = {}
): Promise<MarketplaceCatalogResponse> {
  const catalog = withMarketplaceCatalog(catalogSeed);
  const generatedAt = nowIso();
  const includeInstallations = options.includeInstallations !== false;
  const installationPageOptions = includeInstallations && options.installationPage
    ? {
        ...options.installationPage,
        limit: marketplaceInstallationPageLimit(options.installationPage.limit)
      }
    : undefined;
  const installationPage = installationPageOptions
    ? await listInstallationsPageInternal(storage, persistence, filters, installationPageOptions)
    : undefined;
  const installations = !includeInstallations
    ? []
    : installationPage?.installations ?? await listInstallationsInternal(
        storage,
        persistence,
        filters,
        {},
        MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS
      );
  return {
    ok: true,
    kind: "marketplace_catalog",
    root: marketplaceRoot(storage),
    generatedAt,
    stores: storesWithCounts(catalog),
    products: catalog.products,
    productVersions: catalog.productVersions,
    autoUpgradePolicies: catalog.autoUpgradePolicies,
    productLifecyclePolicies: catalog.productLifecyclePolicies,
    installations,
    ...(installationPage ? {
      installationPage: {
        limit: installationPageOptions!.limit,
        nextCursor: installationPage.nextCursor ?? null
      }
    } : {}),
    ...(includeInstallations ? {
      storage: await marketplaceInstallationStorageMetadata(
        "marketplace_catalog",
        generatedAt,
        storage,
        persistence,
        filters
      )
    } : {})
  };
}

export async function listMarketplaceInstallations(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {}
): Promise<MarketplaceInstallation[]> {
  return listInstallationsInternal(
    storage,
    persistence,
    filters,
    {},
    MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS
  );
}

export async function getMarketplaceInstallations(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {}
): Promise<MarketplaceInstallationsResponse> {
  const generatedAt = nowIso();
  const limit = MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS;
  const page = await listInstallationsPageInternal(storage, persistence, filters, { limit });
  return {
    items: page.installations,
    page: { limit, nextCursor: page.nextCursor ?? null },
    storage: await marketplaceInstallationStorageMetadata(
      "marketplace_installations",
      generatedAt,
      storage,
      persistence,
      filters
    )
  };
}

export async function listMarketplaceInstallationsPage(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  options: MarketplaceInstallationPageOptions = {}
): Promise<MarketplaceInstallationsResponse> {
  const generatedAt = nowIso();
  const limit = marketplaceInstallationPageLimit(options.limit);
  const page = await listInstallationsPageInternal(storage, persistence, filters, { ...options, limit });
  return {
    items: page.installations,
    page: {
      limit,
      nextCursor: page.nextCursor ?? null
    },
    storage: await marketplaceInstallationStorageMetadata(
      "marketplace_installations",
      generatedAt,
      storage,
      persistence,
      filters
    )
  };
}
