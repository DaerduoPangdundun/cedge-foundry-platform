import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { MarketplaceStoreSeed } from "#shared/marketplace";
import {
  normalizeMarketplaceFeaturedProductIds,
  normalizeMarketplaceStoreTagCategories,
} from "./marketplace_store_settings.js";

export function marketplaceStoresFromPublishedHistory(
  seedStores: MarketplaceStoreSeed[],
  publishedDrafts: FoundryConfigDraftRecord[]
): MarketplaceStoreSeed[] {
  const byId = new Map(seedStores.map((store) => [store.storeId, store]));
  for (const draft of [...publishedDrafts].sort(comparePublishedDraft)) {
    const store = marketplaceStoreFromDraft(draft);
    if (store) byId.set(store.storeId, store);
  }
  return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function marketplaceStoreFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceStoreSeed | null {
  const value = draft.payload.marketplaceStore;
  if (!value || typeof value !== "object") return null;
  const store = value as Partial<MarketplaceStoreSeed>;
  if (
    typeof store.storeId !== "string"
    || !store.storeId.trim()
    || typeof store.projectId !== "string"
    || !store.projectId.trim()
    || typeof store.name !== "string"
    || !store.name.trim()
    || typeof store.description !== "string"
    || store.kind !== "local"
    || typeof store.owner !== "string"
    || !store.owner.trim()
    || !Array.isArray(store.tags)
  ) return null;
  let tagCategories: MarketplaceStoreSeed["tagCategories"];
  let featuredProductIds: MarketplaceStoreSeed["featuredProductIds"];
  try {
    tagCategories = Array.isArray(store.tagCategories)
      ? normalizeMarketplaceStoreTagCategories(store.tagCategories)
      : undefined;
    featuredProductIds = Array.isArray(store.featuredProductIds)
      ? normalizeMarketplaceFeaturedProductIds(store as MarketplaceStoreSeed, store.featuredProductIds)
      : undefined;
  } catch {
    return null;
  }
  return {
    storeId: store.storeId.trim(),
    projectId: store.projectId.trim(),
    name: store.name.trim(),
    description: store.description.trim(),
    kind: "local",
    owner: store.owner.trim(),
    tags: store.tags.filter((tag): tag is string => typeof tag === "string" && Boolean(tag.trim())),
    ...(tagCategories?.length ? { tagCategories } : {}),
    ...(featuredProductIds?.length ? { featuredProductIds } : {}),
    ...(typeof store.requireApprovalForNewVersions === "boolean"
      ? { requireApprovalForNewVersions: store.requireApprovalForNewVersions }
      : {}),
    ...(Array.isArray(store.linkedStoreIds)
      ? {
          linkedStoreIds: [...new Set(store.linkedStoreIds
            .filter((storeId): storeId is string => typeof storeId === "string")
            .map((storeId) => storeId.trim())
            .filter((storeId) => storeId && storeId !== store.storeId))].sort(),
        }
      : {}),
    updatedAt: draft.publishedAt ?? draft.updatedAt
  };
}

function comparePublishedDraft(
  left: FoundryConfigDraftRecord,
  right: FoundryConfigDraftRecord
) {
  return (left.publishedAt ?? left.updatedAt).localeCompare(
    right.publishedAt ?? right.updatedAt
  ) || left.draftId.localeCompare(right.draftId);
}
