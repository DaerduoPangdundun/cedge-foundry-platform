import type { MessageKey } from "../../../i18n";
import type {
  FoundryConfigDraftRecord,
  MarketplaceReleaseReadinessResponse,
} from "../../../shared/types";

export type MarketplacePublishingDraftKind = "store" | "product" | "product_group";

export interface MarketplacePublishingDraft {
  draft: FoundryConfigDraftRecord;
  kind: MarketplacePublishingDraftKind;
  name: string;
}

export interface MarketplacePublishingSummary {
  blockedChecks: number;
  pendingDrafts: number;
  publishedDrafts: number;
  readyChecks: number;
  rejectedDrafts: number;
  warningChecks: number;
}

export function marketplacePublishingDrafts(
  drafts: FoundryConfigDraftRecord[],
): MarketplacePublishingDraft[] {
  return drafts.flatMap((draft) => {
    const payload = draft.payload as {
      marketplaceProduct?: { name?: unknown };
      marketplaceStore?: { name?: unknown };
    };
    const kind: MarketplacePublishingDraftKind | null = payload.marketplaceStore
      ? "store"
      : payload.marketplaceProduct
        ? "product"
        : draft.resourceType === "marketplace_product_draft_group"
          ? "product_group"
          : null;
    if (!kind) return [];
    const payloadName = kind === "store"
      ? payload.marketplaceStore?.name
      : payload.marketplaceProduct?.name;
    const name = typeof payloadName === "string" && payloadName.trim()
      ? payloadName.trim()
      : draft.resourceName || draft.title;
    return [{ draft, kind, name }];
  }).sort((left, right) => right.draft.updatedAt.localeCompare(left.draft.updatedAt));
}

export function marketplacePublishingSummary(
  drafts: MarketplacePublishingDraft[],
  readiness: MarketplaceReleaseReadinessResponse | null,
): MarketplacePublishingSummary {
  return {
    blockedChecks: readiness?.checks.filter((check) => check.status === "blocked").length ?? 0,
    pendingDrafts: drafts.filter(({ draft }) => draft.status !== "published" && draft.status !== "rejected").length,
    publishedDrafts: drafts.filter(({ draft }) => draft.status === "published").length,
    readyChecks: readiness?.checks.filter((check) => check.status === "ready").length ?? 0,
    rejectedDrafts: drafts.filter(({ draft }) => draft.status === "rejected").length,
    warningChecks: readiness?.checks.filter((check) => check.status === "warning").length ?? 0,
  };
}

export function marketplacePublishingDraftKindLabelKey(
  kind: MarketplacePublishingDraftKind,
): MessageKey {
  if (kind === "store") return "marketplace.publishing.kind.store";
  if (kind === "product_group") return "marketplace.publishing.kind.productGroup";
  return "marketplace.publishing.kind.product";
}

export function marketplaceReleaseCheckLabelKey(
  id: MarketplaceReleaseReadinessResponse["checks"][number]["id"],
): MessageKey {
  return `marketplace.publishing.check.${id}`;
}

export function marketplaceReleaseCheckDescriptionKey(
  id: MarketplaceReleaseReadinessResponse["checks"][number]["id"],
): MessageKey {
  return `marketplace.publishing.check.${id}.description`;
}

export function marketplacePublishingStatusIntent(
  status: FoundryConfigDraftRecord["status"] | MarketplaceReleaseReadinessResponse["checks"][number]["status"],
): "success" | "warning" | "danger" | "primary" | "none" {
  if (status === "published" || status === "ready") return "success";
  if (status === "rejected" || status === "blocked") return "danger";
  if (status === "validated" || status === "in_review") return "primary";
  if (status === "warning") return "warning";
  return "none";
}
