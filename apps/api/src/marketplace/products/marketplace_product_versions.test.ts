import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceProduct,
  MarketplaceProductVersion
} from "#shared/marketplace";
import {
  latestMarketplaceProducts,
  marketplaceProductVersions
} from "./marketplace_product_versions.js";

test("retains every immutable published Marketplace product version", () => {
  const versions = marketplaceProductVersions(
    [product("starter", "1.0.0", "2026-01-01T00:00:00.000Z")],
    [
      published("draft-v2", product("starter", "2.0.0"), "2026-02-01T00:00:00.000Z"),
      published("draft-v3", product("starter", "3.0.0"), "2026-03-01T00:00:00.000Z")
    ]
  );

  assert.deepEqual(versions.map((entry) => entry.version), ["3.0.0", "2.0.0", "1.0.0"]);
  assert.equal(versions[0]?.sourceDraftId, "draft-v3");
  assert.equal(latestMarketplaceProducts(versions)[0]?.version, "3.0.0");
});

test("deduplicates a republished coordinate using the newest publication", () => {
  const versions = marketplaceProductVersions([], [
    published("draft-old", product("starter", "2.0.0"), "2026-02-01T00:00:00.000Z"),
    published("draft-new", product("starter", "2.0.0"), "2026-02-02T00:00:00.000Z")
  ]);

  assert.equal(versions.length, 1);
  assert.equal(versions[0]?.sourceDraftId, "draft-new");
});

test("retains seeded historical versions and lets newer published history replace the same coordinate", () => {
  const seeded: MarketplaceProductVersion = {
    productId: "starter",
    version: "1.0.0",
    releaseChannel: "release",
    status: "recalled",
    publishedAt: "2026-01-01T00:00:00.000Z",
    recalledAt: "2026-01-02T00:00:00.000Z",
    recallReason: "Seeded provider recall",
    product: product("starter", "1.0.0")
  };
  const versions = marketplaceProductVersions(
    [product("starter", "2.0.0", "2026-04-01T00:00:00.000Z")],
    [published("draft-v1-republished", product("starter", "1.0.0"), "2026-03-01T00:00:00.000Z")],
    [seeded]
  );

  assert.deepEqual(versions.map((entry) => entry.version), ["2.0.0", "1.0.0"]);
  assert.equal(versions[1]?.sourceDraftId, "draft-v1-republished");
  assert.equal(versions[1]?.status, "available");
});

function product(
  productId: string,
  version: string,
  updatedAt = "2026-01-01T00:00:00.000Z"
): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name: `Starter ${version}`,
    summary: "Starter",
    description: "Starter product",
    category: "Applications",
    version,
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt,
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

function published(
  draftId: string,
  marketplaceProduct: MarketplaceProduct,
  publishedAt: string
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "workspace",
    title: draftId,
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    publishedBy: "builder",
    createdBy: "builder",
    payload: { marketplaceProduct },
    notes: []
  };
}
