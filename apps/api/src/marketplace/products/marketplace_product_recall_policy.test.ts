import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { MarketplaceProduct } from "#shared/marketplace";
import {
  latestMarketplaceProducts,
  marketplaceProductVersions
} from "./marketplace_product_versions.js";

test("published recall policy blocks only the recalled product version", () => {
  const v1 = product("1.0.0", "2026-01-01T00:00:00.000Z");
  const v2 = product("2.0.0", "2026-02-01T00:00:00.000Z");
  const versions = marketplaceProductVersions([v1, v2], [
    publishedRecall("starter", "2.0.0")
  ]);

  assert.deepEqual(versions.map((entry) => ({
    version: entry.version,
    status: entry.status
  })), [
    { version: "2.0.0", status: "recalled" },
    { version: "1.0.0", status: "available" }
  ]);
  assert.equal(latestMarketplaceProducts(versions)[0]?.version, "1.0.0");
});

function publishedRecall(productId: string, version: string): FoundryConfigDraftRecord {
  const publishedAt = "2026-03-01T00:00:00.000Z";
  return {
    draftId: "recall-v2",
    kind: "workspace",
    title: "Recall v2",
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    publishedBy: "release-manager",
    createdBy: "release-manager",
    payload: {
      marketplaceProductVersionPolicy: {
        productId,
        storeId: "local",
        version,
        status: "recalled",
        reason: "Critical package defect",
        requestedAt: publishedAt,
        requestedBy: "release-manager"
      }
    },
    notes: []
  };
}

function product(version: string, updatedAt: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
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
