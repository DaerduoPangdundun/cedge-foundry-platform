import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  marketplaceStoresFromPublishedHistory
} from "./marketplace_store_catalog.js";

test("adds governed published local stores to the Marketplace catalog", () => {
  const stores = marketplaceStoresFromPublishedHistory([], [
    publishedStore("store-one", "First name", "2026-01-01T00:00:00.000Z"),
    publishedStore("store-one", "Current name", "2026-02-01T00:00:00.000Z")
  ]);

  assert.deepEqual(stores.map((store) => ({
    storeId: store.storeId,
    name: store.name,
    projectId: store.projectId,
    featuredProductIds: store.featuredProductIds,
    linkedStoreIds: store.linkedStoreIds,
  })), [{
    storeId: "store-one",
    name: "Current name",
    projectId: "store-project",
    featuredProductIds: ["operations", "starter"],
    linkedStoreIds: ["shared-store"],
  }]);
});

function publishedStore(
  storeId: string,
  name: string,
  publishedAt: string
): FoundryConfigDraftRecord {
  return {
    draftId: `${storeId}-${publishedAt}`,
    kind: "workspace",
    title: name,
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    createdBy: "builder",
    publishedBy: "builder",
    payload: {
      marketplaceStore: {
        storeId,
        projectId: "store-project",
        name,
        description: "Store description",
        kind: "local",
        owner: "builder",
        tags: ["governed"],
        featuredProductIds: ["operations", "starter", "operations"],
        linkedStoreIds: ["shared-store", storeId, "shared-store"],
        updatedAt: publishedAt
      }
    },
    notes: []
  };
}
