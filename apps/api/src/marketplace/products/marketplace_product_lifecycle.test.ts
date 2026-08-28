import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { MarketplaceProduct } from "#shared/marketplace";
import {
  activeMarketplaceProducts,
  marketplaceProductLifecyclePoliciesFromPublishedHistory
} from "./marketplace_product_lifecycle.js";

test("uses the latest published product deprecation and hides it from storefront products", () => {
  const policies = marketplaceProductLifecyclePoliciesFromPublishedHistory([
    publishedDeprecation("2026-01-01T00:00:00.000Z", "Old reason"),
    publishedDeprecation("2026-02-01T00:00:00.000Z", "Current reason")
  ]);

  assert.equal(policies.length, 1);
  assert.equal(policies[0]?.reason, "Current reason");
  assert.deepEqual(
    activeMarketplaceProducts([product("starter"), product("replacement")], policies)
      .map((candidate) => candidate.productId),
    ["replacement"]
  );
});

test("ignores unpublished or malformed deprecation policies", () => {
  const draft = publishedDeprecation("2026-01-01T00:00:00.000Z", "Reason");
  draft.status = "draft";
  assert.deepEqual(marketplaceProductLifecyclePoliciesFromPublishedHistory([
    draft,
    { ...draft, status: "published", payload: {} }
  ]), []);
});

function publishedDeprecation(
  publishedAt: string,
  reason: string
): FoundryConfigDraftRecord {
  return {
    draftId: `deprecation-${publishedAt}`,
    kind: "workspace",
    title: "Deprecate Starter",
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    createdBy: "owner",
    publishedBy: "owner",
    projectId: "store-project",
    payload: {
      marketplaceProductLifecyclePolicy: {
        productId: "starter",
        storeId: "local",
        status: "deprecated",
        reason,
        replacementProductId: "replacement",
        requestedAt: publishedAt,
        requestedBy: "owner"
      }
    },
    notes: []
  };
}

function product(productId: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name: productId,
    summary: productId,
    description: productId,
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
