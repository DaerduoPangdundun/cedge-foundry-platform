import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct, MarketplaceStoreSeed } from "#shared/marketplace";
import {
  marketplaceProductPublicationPolicy,
  marketplaceProductsWithEffectiveStoreTags,
  marketplaceStoreWithSettings,
  normalizeMarketplaceStoreMavenGroup,
} from "./marketplace_store_settings.js";

test("normalizes the store-derived connected-hub Maven group", () => {
  assert.equal(
    normalizeMarketplaceStoreMavenGroup("local", " COM.PALANTIRFOUNDRY.Acme.Operations.Local "),
    "com.palantirfoundry.acme.operations.local",
  );
  assert.throws(
    () => normalizeMarketplaceStoreMavenGroup("local", "com.palantirfoundry.acme.other"),
    /must end with the store identifier/u,
  );
  assert.throws(
    () => normalizeMarketplaceStoreMavenGroup("local", "invalid"),
    /at least three/u,
  );
});

test("normalizes governed store tag categories and approval settings", () => {
  const updated = marketplaceStoreWithSettings(store(), {
    tagCategories: [{
      categoryId: "industry",
      name: "Industry",
      tags: [
        { tagId: "maritime", name: "Maritime" },
        { tagId: "manufacturing", name: "Manufacturing" }
      ]
    }],
    requireApprovalForNewVersions: true,
    linkedStoreIds: ["shared-upstream"],
  }, [store(), { ...store(), storeId: "shared-upstream" }]);

  assert.deepEqual(updated.tags, ["Maritime", "Manufacturing"]);
  assert.equal(updated.requireApprovalForNewVersions, true);
  assert.deepEqual(updated.linkedStoreIds, ["shared-upstream"]);
  assert.deepEqual(marketplaceProductPublicationPolicy(updated), {
    schemaVersion: "marketplace-product-publication-policy/v1",
    storeId: "local",
    requireSeparateApprover: true
  });
});

test("rejects self, unknown, and remote store links", () => {
  assert.throws(
    () => marketplaceStoreWithSettings(store(), { linkedStoreIds: ["local"] }, [store()]),
    /cannot link to themselves/u,
  );
  assert.throws(
    () => marketplaceStoreWithSettings(store(), { linkedStoreIds: ["missing"] }, [store()]),
    /was not found/u,
  );
  assert.throws(
    () => marketplaceStoreWithSettings(
      store(),
      { linkedStoreIds: ["remote"] },
      [store(), { ...store(), storeId: "remote", kind: "remote" }],
    ),
    /must be a local store/u,
  );
});

test("governs ordered featured products within the owning store", () => {
  const first = product();
  const second = { ...product(), productId: "operations", name: "Operations" };
  const updated = marketplaceStoreWithSettings(
    store(),
    { featuredProductIds: [second.productId, first.productId, second.productId] },
    [],
    [first, second],
  );

  assert.deepEqual(updated.featuredProductIds, ["operations", "starter"]);
  assert.throws(
    () => marketplaceStoreWithSettings(
      store(),
      { featuredProductIds: ["other-store-product"] },
      [],
      [{ ...product(), productId: "other-store-product", storeId: "other" }],
    ),
    /must belong to store 'local'/u,
  );
  assert.throws(
    () => marketplaceStoreWithSettings(
      store(),
      { featuredProductIds: ["missing"] },
      [],
      [first],
    ),
    /was not found/u,
  );
});

test("rejects duplicate tag names and removes deleted store tags from products", () => {
  assert.throws(
    () => marketplaceStoreWithSettings(store(), {
      tagCategories: [{
        categoryId: "industry",
        name: "Industry",
        tags: [
          { tagId: "maritime", name: "Maritime" },
          { tagId: "shipping", name: "maritime" }
        ]
      }]
    }),
    /must be unique/u
  );
  const governedStore = marketplaceStoreWithSettings(store(), {
    tagCategories: [{
      categoryId: "industry",
      name: "Industry",
      tags: [{ tagId: "maritime", name: "Maritime" }]
    }]
  });
  assert.deepEqual(
    marketplaceProductsWithEffectiveStoreTags([
      { ...product(), tags: ["maritime", "Maritime", "deleted"] }
    ], [governedStore])[0]?.tags,
    ["maritime", "Maritime"]
  );
});

function store(): MarketplaceStoreSeed {
  return {
    storeId: "local",
    projectId: "store-project",
    name: "Local store",
    description: "Local store",
    kind: "local",
    owner: "owner",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
