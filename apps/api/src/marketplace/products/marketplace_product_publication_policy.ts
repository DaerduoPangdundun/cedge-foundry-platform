import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { MarketplaceProductPublicationPolicy } from "#shared/marketplace";

export function marketplaceProductStoreIdFromDraft(
  draft: FoundryConfigDraftRecord
): string | undefined {
  const value = draft.payload.marketplaceProduct;
  if (!value || typeof value !== "object") return undefined;
  const storeId = (value as { storeId?: unknown }).storeId;
  return typeof storeId === "string" && storeId.trim() ? storeId.trim() : undefined;
}

export function marketplaceProductPublicationPolicyFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceProductPublicationPolicy | undefined {
  if (!draft.payload.marketplaceProduct) return undefined;
  const value = draft.payload.marketplaceProductPublicationPolicy;
  if (!value || typeof value !== "object") return undefined;
  const policy = value as Partial<MarketplaceProductPublicationPolicy>;
  if (
    policy.schemaVersion !== "marketplace-product-publication-policy/v1"
    || typeof policy.storeId !== "string"
    || !policy.storeId.trim()
    || typeof policy.requireSeparateApprover !== "boolean"
  ) return undefined;
  return {
    schemaVersion: policy.schemaVersion,
    storeId: policy.storeId.trim(),
    requireSeparateApprover: policy.requireSeparateApprover
  };
}

export function marketplaceProductPublicationPolicyIssues(
  draft: FoundryConfigDraftRecord
): string[] {
  if (!draft.payload.marketplaceProduct) return [];
  const storeId = marketplaceProductStoreIdFromDraft(draft);
  const policy = marketplaceProductPublicationPolicyFromDraft(draft);
  if (draft.payload.marketplaceProductPublicationPolicy === undefined) return [];
  if (!policy) return ["Marketplace product publication policy is malformed."];
  return storeId === policy.storeId
    ? []
    : ["Marketplace product publication policy does not match the product store."];
}

export function assertMarketplaceProductPublicationActor(
  draft: FoundryConfigDraftRecord,
  actor: string,
  authoritativePolicy = marketplaceProductPublicationPolicyFromDraft(draft)
): void {
  if (!authoritativePolicy?.requireSeparateApprover) return;
  if (draft.createdBy.trim() === actor.trim()) {
    throw new Error(
      `Marketplace store '${authoritativePolicy.storeId}' requires a product-version approver different from the draft author.`
    );
  }
}
