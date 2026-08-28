import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  assertMarketplaceProductPublicationActor,
  marketplaceProductPublicationPolicyFromDraft,
  marketplaceProductPublicationPolicyIssues
} from "./marketplace_product_publication_policy.js";

test("requires a different publisher when the store enables version approval", () => {
  const draft = productDraft(true);
  assert.deepEqual(marketplaceProductPublicationPolicyFromDraft(draft), {
    schemaVersion: "marketplace-product-publication-policy/v1",
    storeId: "local",
    requireSeparateApprover: true
  });
  assert.throws(
    () => assertMarketplaceProductPublicationActor(draft, "author"),
    /approver different from the draft author/u
  );
  assert.doesNotThrow(() => assertMarketplaceProductPublicationActor(draft, "reviewer"));
});

test("validates malformed policies but preserves stores that do not require approval", () => {
  assert.doesNotThrow(() => assertMarketplaceProductPublicationActor(productDraft(false), "author"));
  const malformed = productDraft(true);
  malformed.payload.marketplaceProductPublicationPolicy = {
    schemaVersion: "unknown"
  };
  assert.deepEqual(marketplaceProductPublicationPolicyIssues(malformed), [
    "Marketplace product publication policy is malformed."
  ]);
});

function productDraft(requireSeparateApprover: boolean): FoundryConfigDraftRecord {
  return {
    draftId: "product-draft",
    kind: "workspace",
    title: "Product",
    status: "validated",
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z",
    createdBy: "author",
    projectId: "store-project",
    payload: {
      marketplaceProduct: {},
      marketplaceProductPublicationPolicy: {
        schemaVersion: "marketplace-product-publication-policy/v1",
        storeId: "local",
        requireSeparateApprover
      }
    },
    notes: []
  };
}
