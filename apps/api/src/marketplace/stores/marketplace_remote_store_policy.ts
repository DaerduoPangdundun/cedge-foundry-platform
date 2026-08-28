import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceRemoteStorePolicy,
  MarketplaceStoreSeed
} from "#shared/marketplace";

export function marketplaceRemoteStorePoliciesFromPublishedHistory(
  published: FoundryConfigDraftRecord[]
): MarketplaceRemoteStorePolicy[] {
  const latest = new Map<string, {
    policy: MarketplaceRemoteStorePolicy;
    publishedAt: string;
    draftId: string;
  }>();
  for (const draft of published) {
    if (draft.status !== "published") continue;
    const policy = marketplaceRemoteStorePolicyFromDraft(draft);
    if (!policy) continue;
    const current = latest.get(policy.storeId);
    const publishedAt = draft.publishedAt ?? draft.updatedAt;
    if (
      current
      && (
        current.publishedAt > publishedAt
        || (current.publishedAt === publishedAt && current.draftId > draft.draftId)
      )
    ) {
      continue;
    }
    latest.set(policy.storeId, { policy, publishedAt, draftId: draft.draftId });
  }
  return [...latest.values()]
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt))
    .map((entry) => entry.policy);
}

export function marketplaceRemoteStorePolicyFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceRemoteStorePolicy | undefined {
  const value = draft.payload?.marketplaceRemoteStorePolicy;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const policy = value as Partial<MarketplaceRemoteStorePolicy>;
  if (
    !stringValue(policy.storeId)
    || typeof policy.enabled !== "boolean"
    || !Array.isArray(policy.allowedGroupIds)
    || policy.allowedGroupIds.some((groupId) => !stringValue(groupId))
    || !stringValue(policy.updatedAt)
    || !stringValue(policy.updatedBy)
  ) {
    return undefined;
  }
  return {
    storeId: policy.storeId!.trim(),
    enabled: policy.enabled,
    allowedGroupIds: [...new Set(policy.allowedGroupIds.map((groupId) => groupId.trim()))],
    ...(stringValue(policy.organizationId)
      ? { organizationId: policy.organizationId!.trim() }
      : {}),
    updatedAt: policy.updatedAt!.trim(),
    updatedBy: policy.updatedBy!.trim()
  };
}

export function marketplaceCatalogForRemoteStoreAccess(
  stores: MarketplaceStoreSeed[],
  products: MarketplaceProduct[],
  versions: MarketplaceProductVersion[],
  policies: MarketplaceRemoteStorePolicy[],
  viewerGroupIds: string[]
): {
  stores: MarketplaceStoreSeed[];
  products: MarketplaceProduct[];
  versions: MarketplaceProductVersion[];
} {
  const groups = new Set(viewerGroupIds);
  const policyByStore = new Map(policies.map((policy) => [policy.storeId, policy]));
  const visibleStoreIds = new Set(stores.filter((store) => {
    if (store.kind === "local") return true;
    if (!store.remote || store.remote.syncStatus !== "ready") return false;
    const policy = policyByStore.get(store.storeId);
    if (!policy) return true;
    if (!policy.enabled) return false;
    return !policy.allowedGroupIds.length
      || policy.allowedGroupIds.some((groupId) => groups.has(groupId));
  }).map((store) => store.storeId));
  return {
    stores: stores.filter((store) => visibleStoreIds.has(store.storeId)),
    products: products.filter((product) => visibleStoreIds.has(product.storeId)),
    versions: versions.filter((version) => visibleStoreIds.has(version.product.storeId))
  };
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
