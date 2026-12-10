import { getMarketplaceCatalog, getMarketplaceProduct } from "../core/marketplace.js";
import { latestMarketplaceProducts, marketplaceProductVersions } from "../products/marketplace_product_versions.js";
import { marketplaceStoresFromPublishedHistory } from "../stores/marketplace_store_catalog.js";
import { marketplaceRemoteStorePoliciesFromPublishedHistory } from "../stores/marketplace_remote_store_policy.js";
import type { MarketplaceCatalogOptions } from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";
import { MARKETPLACE_PUBLISHED_PAYLOAD_KEYS } from "./marketplace_catalog_service.js";
import { mergeMarketplacePolicies } from "./marketplace_catalog_service.js";
import { listMarketplacePublishedHistory } from "./marketplace_catalog_service.js";
import { readMarketplaceCatalogProjection } from "./marketplace_catalog_service.js";

export function createMarketplaceCatalogOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "catalog" | "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog" | "uninstallPreview" | "attachUninstallJobs">): Pick<PlatformMarketplaceService, "catalog" | "stores" | "products" | "product" | "previewUninstall" | "remoteStoreGovernance"> {
 const { appRoot, catalog, storage, persistence, context, scopedFilters, effectiveCatalog, uninstallPreview, attachUninstallJobs } = dependencies;
 return {
catalog: async (filters = {}, options: MarketplaceCatalogOptions = {}) => {
      const result = await getMarketplaceCatalog(
        appRoot,
        await effectiveCatalog(filters),
        storage,
        persistence,
        scopedFilters(filters),
        options
      );
      return {
        ...result,
        installations: await attachUninstallJobs(
          result.installations,
          filters
        )
      };
    },
stores: async (filters = {}) => (await getMarketplaceCatalog(
      appRoot,
      await effectiveCatalog(filters),
      storage,
      persistence,
      scopedFilters(filters),
      { includeInstallations: false }
    )).stores,
products: async (storeId, filters = {}) => {
      const marketplaceCatalog = await getMarketplaceCatalog(
        appRoot,
        await effectiveCatalog(filters),
        storage,
        persistence,
        scopedFilters(filters),
        { includeInstallations: false }
      );
      return storeId
        ? marketplaceCatalog.products.filter((product) => product.storeId === storeId)
        : marketplaceCatalog.products;
    },
product: async (productId, filters = {}) => getMarketplaceProduct(
      productId,
      await effectiveCatalog(filters)
    ),
previewUninstall: uninstallPreview,
remoteStoreGovernance: async (filters = {}) => {
      const governanceScope = scopedFilters(filters);
      const projectedPublished = await readMarketplaceCatalogProjection(
        persistence,
        persistenceNamespace(storage.namespace),
        governanceScope
      );
      const published = projectedPublished ?? (context.foundryConfig?.listPublishedDrafts
        ? await listMarketplacePublishedHistory(context.foundryConfig, {
            kind: "workspace",
            payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
            ...governanceScope
          })
        : []);
      const stores = marketplaceStoresFromPublishedHistory(catalog.stores, published)
        .filter((store) => store.kind === "remote" && Boolean(store.remote));
      const products = latestMarketplaceProducts(
        marketplaceProductVersions(
          catalog.products,
          published,
          catalog.productVersions ?? []
        )
      );
      const policyByStore = new Map(
        mergeMarketplacePolicies(
          catalog.remoteStorePolicies ?? [],
          marketplaceRemoteStorePoliciesFromPublishedHistory(published),
          (policy) => policy.storeId
        )
          .map((policy) => [policy.storeId, policy])
      );
      return {
        stores: stores
          .map((store) => {
            const policy = policyByStore.get(store.storeId);
            return {
              store: {
                ...store,
                productCount: products.filter((product) => product.storeId === store.storeId).length
              },
              ...(policy ? { policy } : {}),
              effectiveEnabled: policy?.enabled !== false,
              effectiveAudience: policy?.allowedGroupIds.length
                ? "selected-groups" as const
                : "all-groups" as const
            };
          })
          .sort((left, right) => left.store.name.localeCompare(right.store.name)),
        ...(governanceScope.organizationId
          ? { organizationId: governanceScope.organizationId }
          : {})
      };
    }
 };
}
