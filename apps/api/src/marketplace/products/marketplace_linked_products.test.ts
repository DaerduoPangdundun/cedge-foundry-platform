import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import {
  marketplaceLinkedStoreIdsByStore,
  marketplaceProductsWithDependencyLinks,
  marketplaceProductsWithSameStoreLinks
} from "./marketplace_linked_products.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";

test("links same-store upstream Ontology outputs to typed downstream inputs", () => {
  const [upstream, downstream, remote] = marketplaceProductsWithSameStoreLinks([
    product("ontology", "local", ["Inspection"]),
    product("application", "local", [], "Inspection"),
    product("remote-ontology", "remote", ["Inspection"])
  ]);

  assert.deepEqual(upstream?.linkedProducts, []);
  assert.deepEqual(downstream?.linkedProducts, [{
    source: "same_store",
    upstreamProductId: "ontology",
    upstreamProductName: "ontology",
    upstreamStoreId: "local",
    versionRange: "^1.0.0",
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection"
    }]
  }]);
  assert.deepEqual(remote?.linkedProducts, []);
});

test("derives same-store links for typed Marketplace resource inputs", () => {
  const upstream = product("model", "local", []);
  upstream.resourceManifest = {
    schemaVersion: 1,
    resources: [{
      kind: "model",
      resourceId: "shipment-model",
      label: "Shipment model",
      required: true,
      strategy: "unsupported",
      dependencies: []
    }]
  };
  const downstream = product("chatbot", "local", []);
  downstream.inputs = [{
    id: "model-input",
    label: "Model",
    type: "marketplace_resource",
    required: true,
    resourceDependency: {
      sourceResourceKey: "model:shipment-model",
      requiredKind: "model"
    }
  }];

  const result = marketplaceProductsWithDependencyLinks([upstream, downstream]);
  assert.deepEqual(result[1]?.linkedProducts?.[0]?.resourceMappings, [{
    inputId: "model-input",
    sourceResourceKey: "model:shipment-model",
    upstreamResourceKey: "model:shipment-model"
  }]);
});

test("preserves only governed explicit cross-store links and installation links", () => {
  const downstream = product("chatbot", "consumer-store", []);
  downstream.linkedProducts = [{
    source: "cross_store",
    upstreamProductId: "model",
    upstreamProductName: "model",
    upstreamStoreId: "provider-store",
    versionRange: "^1.0.0",
    required: true,
    mappings: []
  }, {
    source: "installation",
    upstreamProductId: "ontology",
    upstreamProductName: "ontology",
    upstreamStoreId: "consumer-store",
    sourceInstallationId: "installation-1",
    versionRange: "^1.0.0",
    required: true,
    mappings: []
  }];

  const [withoutStoreLink] = marketplaceProductsWithDependencyLinks([downstream]);
  assert.deepEqual(withoutStoreLink?.linkedProducts?.map((link) => link.source), ["installation"]);
  const [result] = marketplaceProductsWithDependencyLinks(
    [downstream],
    [downstream],
    {
      linkedStoreIdsByStore: new Map([
        ["consumer-store", new Set(["provider-store"])],
      ]),
    },
  );
  assert.deepEqual(result?.linkedProducts?.map((link) => link.source), ["cross_store", "installation"]);
});

test("derives one-way cross-store links only for configured local stores", () => {
  const upstream = product("ontology", "provider-store", ["Inspection"]);
  const downstream = product("application", "consumer-store", [], "Inspection");
  const graph = marketplaceLinkedStoreIdsByStore([
    store("consumer-store", ["provider-store"]),
    store("provider-store"),
    { ...store("remote-store"), kind: "remote" },
  ]);
  const linked = marketplaceProductsWithDependencyLinks(
    [downstream],
    [upstream, downstream],
    { linkedStoreIdsByStore: graph },
  )[0]?.linkedProducts;
  assert.equal(linked?.length, 1);
  assert.equal(linked?.[0]?.source, "cross_store");
  assert.equal(linked?.[0]?.upstreamStoreId, "provider-store");

  const reverse = marketplaceProductsWithDependencyLinks(
    [upstream],
    [upstream, downstream],
    { linkedStoreIdsByStore: graph },
  )[0]?.linkedProducts;
  assert.deepEqual(reverse, []);
});

test("product package validation rejects forged linked-product contracts", () => {
  const downstream = product("application", "consumer-store", []);
  downstream.linkedProducts = [{
    source: "cross_store",
    upstreamProductId: "ontology",
    upstreamProductName: "Ontology",
    upstreamStoreId: "provider-store",
    versionRange: "^1.0.0",
    mappings: [],
  }];
  assert.doesNotThrow(() => validateMarketplaceProductPackage(downstream));

  const invalidRange = structuredClone(downstream);
  invalidRange.linkedProducts![0]!.versionRange = "latest";
  assert.throws(
    () => validateMarketplaceProductPackage(invalidRange),
    /invalid semantic version range/u,
  );

  const forgedSameStore = structuredClone(downstream);
  forgedSameStore.linkedProducts![0]!.source = "same_store";
  assert.throws(
    () => validateMarketplaceProductPackage(forgedSameStore),
    /must belong to 'consumer-store'/u,
  );

  const missingInstallation = structuredClone(downstream);
  missingInstallation.linkedProducts![0]!.source = "installation";
  assert.throws(
    () => validateMarketplaceProductPackage(missingInstallation),
    /requires sourceInstallationId/u,
  );
});

function product(
  productId: string,
  storeId: string,
  outputs: string[],
  input?: string
): MarketplaceProduct {
  return {
    productId,
    storeId,
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: outputs.map((id) => ({
        definition: { id },
        datasourceMode: "batch"
      })),
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: input ? [{
      id: `ontology-object:${input}`,
      label: input,
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: input,
        requiredProperties: []
      }
    }] : [],
    changelog: []
  } as unknown as MarketplaceProduct;
}

function store(storeId: string, linkedStoreIds: string[] = []) {
  return {
    storeId,
    projectId: `${storeId}-project`,
    name: storeId,
    description: storeId,
    kind: "local" as const,
    owner: "test",
    tags: [],
    linkedStoreIds,
    updatedAt: "2026-08-14T00:00:00.000Z",
  };
}
