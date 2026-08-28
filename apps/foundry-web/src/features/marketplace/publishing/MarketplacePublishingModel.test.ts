import { describe, expect, it } from "vitest";
import type { FoundryConfigDraftRecord, MarketplaceReleaseReadinessResponse } from "../../../shared/types";
import {
  marketplacePublishingDrafts,
  marketplacePublishingSummary,
  marketplaceReleaseCheckLabelKey,
} from "./MarketplacePublishingModel";

describe("MarketplacePublishingModel", () => {
  it("keeps only Marketplace publication drafts and classifies them", () => {
    const drafts = marketplacePublishingDrafts([
      draft("store", "draft", { marketplaceStore: { storeId: "store-one" } }),
      draft("product", "in_review", { marketplaceProduct: { productId: "product-one" } }),
      { ...draft("group", "published", {}), resourceType: "marketplace_product_draft_group" },
      draft("unrelated", "draft", { other: true }),
    ]);
    expect(drafts.map((item) => item.kind)).toEqual(["product", "store", "product_group"]);
  });

  it("summarizes governance drafts and release checks separately", () => {
    const drafts = marketplacePublishingDrafts([
      draft("store", "draft", { marketplaceStore: {} }),
      draft("product", "published", { marketplaceProduct: {} }),
      draft("rejected", "rejected", { marketplaceProduct: {} }),
    ]);
    const readiness = {
      ready: false,
      checkedAt: "2026-08-23T00:00:00.000Z",
      checks: [
        { id: "persistence", status: "ready", message: "ok" },
        { id: "connected_hubs", status: "warning", message: "attention" },
        { id: "blob_store", status: "blocked", message: "blocked" },
      ],
      summary: { stores: 1, products: 1, versions: 1 },
    } satisfies MarketplaceReleaseReadinessResponse;
    expect(marketplacePublishingSummary(drafts, readiness)).toEqual({
      blockedChecks: 1,
      pendingDrafts: 1,
      publishedDrafts: 1,
      readyChecks: 1,
      rejectedDrafts: 1,
      warningChecks: 1,
    });
    expect(marketplaceReleaseCheckLabelKey("foundry_config")).toBe("marketplace.publishing.check.foundry_config");
  });
});

function draft(
  id: string,
  status: FoundryConfigDraftRecord["status"],
  payload: Record<string, unknown>,
): FoundryConfigDraftRecord {
  return {
    draftId: id,
    kind: "workspace",
    title: id,
    status,
    createdAt: `2026-08-23T00:00:0${id.length}.000Z`,
    updatedAt: `2026-08-23T00:00:0${id.length}.000Z`,
    createdBy: "builder",
    payload,
    notes: [],
  };
}
