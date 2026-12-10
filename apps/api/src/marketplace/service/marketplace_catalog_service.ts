import { MarketplaceError } from "../core/marketplace.js";
import { hydrateMarketplacePublishedProductPackages } from "../packages/marketplace_product_blob_package.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { latestMarketplaceProducts, marketplaceProductVersions } from "../products/marketplace_product_versions.js";
import { marketplaceStoresFromPublishedHistory } from "../stores/marketplace_store_catalog.js";
import { marketplaceProductsWithEffectiveStoreTags } from "../stores/marketplace_store_settings.js";
import { marketplaceAutoUpgradePoliciesFromPublishedHistory } from "../products/marketplace_auto_upgrade_policy.js";
import { activeMarketplaceProducts, marketplaceProductLifecyclePoliciesFromPublishedHistory } from "../products/marketplace_product_lifecycle.js";
import { marketplaceCatalogForRemoteStoreAccess, marketplaceRemoteStorePoliciesFromPublishedHistory } from "../stores/marketplace_remote_store_policy.js";
import { marketplaceLinkedStoreIdsByStore, marketplaceProductsWithDependencyLinks } from "../products/marketplace_linked_products.js";
import { listFoundryConfigPublishedHistory } from "../../platform/foundry-config/history/foundry_config_published_history.js";
import type { FoundryConfigPublishedHistoryReader } from "../../platform/foundry-config/history/foundry_config_published_history.js";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/contracts/foundry_config_types.js";
import type { FoundryConfigPublishedDraftListOptions, FoundryConfigPublishedDraftRecord } from "../../platform/foundry-config/persistence/foundry_config_persistence.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES, marketplaceCatalogProjectionDraftFromEntry } from "../../platform/marketplace_catalog_persistence.js";
import type { MarketplaceCatalogProjectionCursor } from "../../platform/marketplace_catalog_persistence.js";

import type { MarketplaceServiceScope } from "./marketplace_service_scope.js";

export const MARKETPLACE_PUBLISHED_PAYLOAD_KEYS = [
  "marketplaceProduct",
  "marketplaceStore",
  "marketplaceRemoteStorePolicy",
  "marketplaceProductVersionPolicy",
  "marketplaceProductLifecyclePolicy",
  "marketplaceAutoUpgradePolicy"
];

const MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS = 250_000;

export async function listMarketplacePublishedHistory(
  reader: FoundryConfigPublishedHistoryReader,
  options: Omit<FoundryConfigPublishedDraftListOptions, "limit" | "cursor">
): Promise<FoundryConfigDraftRecord[]> {
  try {
    return await listFoundryConfigPublishedHistory(reader, options, {
      maxRecords: MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("published history exceeds the configured")) {
      throw new MarketplaceError(
        `Marketplace publication history exceeds the configured ${MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS}-record read budget; archive old publication records before retrying`,
        503
      );
    }
    throw error;
  }
}

export async function readMarketplaceCatalogProjection(
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  tenant: PlatformTenantScope
): Promise<FoundryConfigDraftRecord[] | undefined> {
  const projection = persistence?.marketplaceCatalog;
  if (!projection) return undefined;
  try {
    if (!await projection.projectionReady(namespace, tenant)) return undefined;
    const entries = [];
    const seenCursors = new Set<string>();
    let cursor: MarketplaceCatalogProjectionCursor | undefined;
    for (;;) {
      const page = await projection.listCurrentEntriesPage(namespace, {
        ...tenant,
        limit: 5000,
        ...(cursor ? { cursor } : {})
      });
      entries.push(...page.entries);
      if (entries.length > MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES) {
        throw new MarketplaceError(
          `Marketplace catalog projection exceeds the configured ${MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES}-entry read budget; archive or rebuild old catalog versions before retrying`,
          503
        );
      }
      if (!page.nextCursor) break;
      const cursorKey = `${page.nextCursor.entryKind}:${page.nextCursor.entryId}`;
      if (seenCursors.has(cursorKey)) {
        throw new MarketplaceError(
          "Marketplace catalog projection pagination cursor did not advance",
          500
        );
      }
      seenCursors.add(cursorKey);
      cursor = page.nextCursor;
    }
    const productEntries = entries.filter((entry) => entry.entryKind === "product");
    if (!productEntries.length) return entries.map(marketplaceCatalogProjectionDraftFromEntry);

    // Product projection rows deliberately omit package bytes. Restore the
    // authoritative published product bodies in bounded tenant-scoped bulk reads;
    // if the source boundary is unavailable or incomplete, use full history
    // instead of serving a partial catalog to installers.
    const foundryConfigPersistence = persistence.foundryConfig;
    if (!foundryConfigPersistence?.getPublishedDraftsByRecordIds) return undefined;
    const sourceRecordIds = [...new Set(productEntries.map((entry) => entry.sourceRecordId))];
    const sourceDrafts: FoundryConfigPublishedDraftRecord[] = [];
    for (let offset = 0; offset < sourceRecordIds.length; offset += 5000) {
      sourceDrafts.push(...await foundryConfigPersistence.getPublishedDraftsByRecordIds(
        namespace,
        sourceRecordIds.slice(offset, offset + 5000),
        tenant
      ));
    }
    const draftsBySourceRecordId = new Map(sourceDrafts.map((draft) => [draft.recordId, draft] as const));
    if (sourceRecordIds.some((recordId) => !draftsBySourceRecordId.has(recordId))) return undefined;
    return entries.map((entry) => {
      if (entry.entryKind !== "product") return marketplaceCatalogProjectionDraftFromEntry(entry);
      return draftsBySourceRecordId.get(entry.sourceRecordId)!;
    });
  } catch (error) {
    if (error instanceof MarketplaceError) throw error;
    // The publication history remains authoritative while an older database
    // is converging on the projection schema.
    return undefined;
  }
}

export function mergeMarketplacePolicies<T>(
  seeded: T[],
  published: T[],
  key: (policy: T) => string
): T[] {
  const byKey = new Map<string, T>();
  for (const policy of seeded) byKey.set(key(policy), policy);
  for (const policy of published) byKey.set(key(policy), policy);
  return [...byKey.values()];
}

export async function rebuildMarketplaceCatalogProjection(
  persistence: PlatformPersistenceService | undefined,
  foundryConfig: Pick<PlatformFoundryConfigService, "listPublishedDrafts"> | undefined,
  namespace: string,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  if (!persistence?.marketplaceCatalog || !foundryConfig?.listPublishedDrafts) return;
  const records = await listMarketplacePublishedHistory(foundryConfig, {
    kind: "workspace",
    payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
    ...tenant
  });
  await persistence.marketplaceCatalog.rebuild({
    namespace: persistenceNamespace(namespace),
    records,
    ...tenant
  });
}

export function createMarketplaceCatalogReader(dependencies: MarketplaceServiceScope) {
 const { appRoot, catalog, storage, persistence, context, scopedFilters } = dependencies;
const effectiveCatalog = async (
    filters: PlatformTenantScope & { projectId?: string; viewerGroupIds?: string[] } = {}
  ): Promise<MarketplaceCatalogSeed> => {
    const catalogScope = scopedFilters(filters);
    const {
      projectId: _targetProjectId,
      viewerGroupIds = [],
      ...tenantCatalogScope
    } = catalogScope;
    const projectedPublished = await readMarketplaceCatalogProjection(
      persistence,
      persistenceNamespace(storage.namespace),
      tenantCatalogScope
    );
    const publishedSource = projectedPublished ?? (context.foundryConfig?.listPublishedDrafts
      ? await listMarketplacePublishedHistory(context.foundryConfig, {
          kind: "workspace",
          payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
          ...tenantCatalogScope
        })
      : []);
    const published = await hydrateMarketplacePublishedProductPackages(
      publishedSource,
      createPlatformBlobStore(appRoot, storage),
      tenantCatalogScope
    );
    const versions = marketplaceProductVersions(
      catalog.products,
      published,
      catalog.productVersions ?? []
    );
    const productLifecyclePolicies = mergeMarketplacePolicies(
      catalog.productLifecyclePolicies ?? [],
      marketplaceProductLifecyclePoliciesFromPublishedHistory(published),
      (policy) => policy.productId
    );
    const remoteStorePolicies = mergeMarketplacePolicies(
      catalog.remoteStorePolicies ?? [],
      marketplaceRemoteStorePoliciesFromPublishedHistory(published),
      (policy) => policy.storeId
    );
    const remoteAccess = marketplaceCatalogForRemoteStoreAccess(
      marketplaceStoresFromPublishedHistory(catalog.stores, published),
      latestMarketplaceProducts(versions),
      versions,
      remoteStorePolicies,
      viewerGroupIds
    );
    const visibleProducts = marketplaceProductsWithEffectiveStoreTags(activeMarketplaceProducts(
      remoteAccess.products,
      productLifecyclePolicies
    ), remoteAccess.stores);
    const linkedStoreIdsByStore = marketplaceLinkedStoreIdsByStore(remoteAccess.stores);
    const linkedProducts = marketplaceProductsWithDependencyLinks(
      visibleProducts,
      visibleProducts,
      { linkedStoreIdsByStore },
    );
    return {
      ...catalog,
      stores: remoteAccess.stores,
      products: linkedProducts,
      productVersions: remoteAccess.versions.map((version) => ({
        ...version,
        product: marketplaceProductsWithDependencyLinks(
          [version.product],
          linkedProducts,
          { linkedStoreIdsByStore },
        )[0]!
      })),
      autoUpgradePolicies: mergeMarketplacePolicies(
        catalog.autoUpgradePolicies ?? [],
        marketplaceAutoUpgradePoliciesFromPublishedHistory(published),
        (policy) => [
          policy.projectId,
          policy.productId,
          policy.installationId ?? "legacy-project-product-policy"
        ].join("\u0000")
      ),
      productLifecyclePolicies,
      remoteStorePolicies
    };
  };
 return { effectiveCatalog };
}
