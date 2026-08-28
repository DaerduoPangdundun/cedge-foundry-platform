import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceCatalogSeed, MarketplaceProduct } from "#shared/marketplace";
import { getMarketplaceProduct, MarketplaceError } from "./marketplace.js";

test("resolves the exact requested Marketplace product version", () => {
  const v1 = product("1.0.0");
  const v2 = product("2.0.0");
  const catalog: MarketplaceCatalogSeed = {
    stores: [],
    products: [v2],
    productVersions: [version(v2), version(v1)]
  };

  assert.equal(getMarketplaceProduct("starter", catalog, "1.0.0").version, "1.0.0");
  assert.throws(
    () => getMarketplaceProduct("starter", catalog, "9.0.0"),
    (error) => error instanceof MarketplaceError && error.status === 404
  );
});

test("keeps deprecated products out of direct installation paths without deleting versions", () => {
  const v1 = product("1.0.0");
  const catalog: MarketplaceCatalogSeed = {
    stores: [],
    products: [],
    productVersions: [version(v1)],
    productLifecyclePolicies: [{
      productId: "starter",
      storeId: "local",
      status: "deprecated",
      reason: "Superseded",
      requestedAt: "2026-02-01T00:00:00.000Z",
      requestedBy: "owner"
    }]
  };

  assert.equal(catalog.productVersions?.length, 1);
  assert.throws(
    () => getMarketplaceProduct("starter", catalog, "1.0.0"),
    (error) => error instanceof MarketplaceError && error.status === 410
  );
});

function version(productValue: MarketplaceProduct) {
  return {
    productId: productValue.productId,
    version: productValue.version,
    releaseChannel: productValue.releaseChannel,
    status: "available" as const,
    publishedAt: productValue.updatedAt,
    product: productValue
  };
}

function product(version: string): MarketplaceProduct {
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
    updatedAt: `2026-01-0${version.startsWith("1") ? "1" : "2"}T00:00:00.000Z`,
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
