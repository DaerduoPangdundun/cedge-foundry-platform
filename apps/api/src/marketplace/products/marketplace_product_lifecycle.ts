import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceProduct,
  MarketplaceProductLifecyclePolicy
} from "#shared/marketplace";

export function marketplaceProductLifecyclePoliciesFromPublishedHistory(
  published: FoundryConfigDraftRecord[]
): MarketplaceProductLifecyclePolicy[] {
  const latest = new Map<string, {
    policy: MarketplaceProductLifecyclePolicy;
    publishedAt: string;
    draftId: string;
  }>();
  for (const draft of published) {
    if (draft.status !== "published") continue;
    const policy = marketplaceProductLifecyclePolicyFromDraft(draft);
    if (!policy) continue;
    const current = latest.get(policy.productId);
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
    latest.set(policy.productId, {
      policy,
      publishedAt,
      draftId: draft.draftId
    });
  }
  return [...latest.values()]
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt))
    .map((entry) => entry.policy);
}

export function marketplaceProductLifecyclePolicyFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceProductLifecyclePolicy | undefined {
  const value = draft.payload?.marketplaceProductLifecyclePolicy;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const policy = value as Partial<MarketplaceProductLifecyclePolicy>;
  if (
    policy.status !== "deprecated"
    || !stringValue(policy.productId)
    || !stringValue(policy.storeId)
    || !stringValue(policy.reason)
    || !stringValue(policy.requestedAt)
    || !stringValue(policy.requestedBy)
    || (
      policy.replacementProductId !== undefined
      && !stringValue(policy.replacementProductId)
    )
  ) {
    return undefined;
  }
  return {
    productId: policy.productId!.trim(),
    storeId: policy.storeId!.trim(),
    status: "deprecated",
    reason: policy.reason!.trim(),
    ...(policy.replacementProductId
      ? { replacementProductId: policy.replacementProductId.trim() }
      : {}),
    requestedAt: policy.requestedAt!.trim(),
    requestedBy: policy.requestedBy!.trim()
  };
}

export function activeMarketplaceProducts(
  products: MarketplaceProduct[],
  policies: MarketplaceProductLifecyclePolicy[]
): MarketplaceProduct[] {
  return filterMarketplaceProducts(products, new Set(
    policies
      .filter((policy) => policy.status === "deprecated")
      .map((policy) => policy.productId)
  ));
}

function filterMarketplaceProducts<T extends { productId: string }>(
  products: T[],
  deprecatedProductIds: Set<string>
): T[] {
  return products.filter((product) => !deprecatedProductIds.has(product.productId));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
