import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import { createVertexGraphDocument } from "#shared/vertex";
import { validateMarketplaceProductPackage } from "./marketplace_product_package_validation.js";

describe("Marketplace Vertex product validation", () => {
  it("requires every graph Object Type to be an output or typed installation input", () => {
    const product = vertexProduct();
    assert.doesNotThrow(() => validateMarketplaceProductPackage(product));

    product.inputs = [];
    assert.throws(
      () => validateMarketplaceProductPackage(product),
      /must be a product output or typed Ontology input/
    );
  });
});

function vertexProduct(): MarketplaceProduct {
  const document = createVertexGraphDocument("asset-network", "Asset network");
  document.graph.layers = [{
    id: "assets",
    name: "Assets",
    objectTypeId: "Asset",
    savedObjectSetId: "asset-set",
    display: "node",
    colorMode: "object-type",
    color: "#2d72d2",
    badgePropertyIds: []
  }];
  return {
    productId: "vertex-product",
    storeId: "store-one",
    name: "Vertex product",
    summary: "Portable graph",
    description: "Portable graph",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "graph",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "user-one",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      vertexGraphPackages: [{
        graphId: "asset-network",
        title: "Asset network",
        document,
        objectSets: [{
          objectSetId: "asset-set",
          name: "Assets",
          query: { objectTypeId: "Asset" }
        }]
      }],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "ontology-object:Asset",
      label: "Asset target type",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Asset",
        requiredProperties: []
      }
    }],
    changelog: []
  };
}
