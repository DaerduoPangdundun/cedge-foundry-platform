import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  marketplaceVersionSatisfiesRange,
  planMarketplaceInstallationBatch
} from "./marketplace_installation_batch.js";

test("orders verified same-store linked products before their consumers", () => {
  const upstream = product("ontology");
  const downstream = product("application");
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection"
    }]
  }];

  const plan = planMarketplaceInstallationBatch(catalog(upstream, downstream), {
    projectId: "project-target",
    projectName: "Target",
    items: [{
      productId: downstream.productId,
      inputValues: { "ontology-object:Inspection": "Inspection" }
    }, {
      productId: upstream.productId
    }]
  }, "project-target");

  assert.deepEqual(plan.productIds, ["ontology", "application"]);
  assert.equal(plan.items[1]?.request.projectId, "project-target");
  assert.equal(plan.items[0]?.request.version, "1.0.0");
  assert.deepEqual(plan.dependencyGraph.edges, [{
    downstreamProductId: "application",
    upstreamProductId: "ontology",
    upstreamStoreId: "local",
    source: "same_store",
    versionRange: "^1.0.0",
    required: false,
    resolution: "batch",
    objectMappingCount: 1,
    resourceMappingCount: 0
  }]);
});

test("keeps linked products in one dependency-ordered job across target projects", () => {
  const upstream = product("ontology");
  const downstream = product("application");
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection"
    }]
  }];
  const plan = planMarketplaceInstallationBatch(catalog(upstream, downstream), {
    projectId: "project-upstream",
    projectName: "Upstream",
    items: [{
      productId: downstream.productId,
      projectId: "project-downstream",
      projectName: "Downstream",
      inputValues: { "ontology-object:Inspection": "Inspection" }
    }, {
      productId: upstream.productId,
      projectId: "project-upstream",
      projectName: "Upstream"
    }]
  }, "project-upstream");

  assert.deepEqual(plan.productIds, ["ontology", "application"]);
  assert.deepEqual(plan.projectIds, ["project-upstream", "project-downstream"]);
  assert.equal(plan.items[0]?.request.projectId, "project-upstream");
  assert.equal(plan.items[1]?.request.projectId, "project-downstream");
});

test("keeps a governed upstream upgrade in the same dependency-ordered job", () => {
  const upstreamV1 = product("ontology");
  const upstreamV12 = { ...upstreamV1, version: "1.2.0" };
  const downstream = product("application");
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstreamV12.productId,
    upstreamProductName: upstreamV12.name,
    upstreamStoreId: upstreamV12.storeId,
    versionRange: "^1.0.0",
    required: true,
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection",
    }],
  }];
  const existing: MarketplaceInstallation = {
    installationId: "installation-upstream-v1",
    productId: upstreamV1.productId,
    productName: upstreamV1.name,
    version: upstreamV1.version,
    productSnapshot: upstreamV1,
    projectId: "project-upstream",
    projectName: "Upstream",
    status: "installed",
    installedAt: "2026-08-14T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: [],
  };
  const plan = planMarketplaceInstallationBatch({
    stores: [],
    products: [upstreamV12, downstream],
    productVersions: [upstreamV1, upstreamV12, downstream].map((item) => ({
      productId: item.productId,
      version: item.version,
      releaseChannel: item.releaseChannel,
      status: "available" as const,
      publishedAt: item.updatedAt,
      product: item,
    })),
  }, {
    projectId: "project-downstream",
    items: [{
      productId: upstreamV12.productId,
      version: upstreamV12.version,
      operation: "upgrade",
      sourceInstallationId: existing.installationId,
      projectId: existing.projectId,
    }, {
      productId: downstream.productId,
      inputValues: { "ontology-object:Inspection": "Inspection" },
    }],
  }, "project-downstream", [existing]);

  assert.deepEqual(plan.productIds, ["ontology", "application"]);
  assert.equal(plan.items[0]?.request.operation, "upgrade");
  assert.equal(plan.items[0]?.request.sourceInstallationId, existing.installationId);
  assert.equal(plan.dependencyGraph.edges[0]?.resolution, "batch");
});

test("rejects forged linked mappings and duplicate products", () => {
  const upstream = product("ontology");
  const downstream = product("application");
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection"
    }]
  }];
  assert.throws(() => planMarketplaceInstallationBatch(
    catalog(upstream, downstream),
    {
      projectId: "project-target",
      items: [
        { productId: upstream.productId },
        {
          productId: downstream.productId,
          inputValues: { "ontology-object:Inspection": "ForgedInspection" }
        }
      ]
    },
    "project-target"
  ), /verified upstream output/);
  assert.throws(() => planMarketplaceInstallationBatch(
    catalog(upstream),
    {
      projectId: "project-target",
      items: [{ productId: upstream.productId }, { productId: upstream.productId }]
    },
    "project-target"
  ), /duplicate product/);
});

test("applies semantic caret ranges without crossing compatibility boundaries", () => {
  assert.equal(marketplaceVersionSatisfiesRange("1.4.0", "^1.2.3"), true);
  assert.equal(marketplaceVersionSatisfiesRange("2.0.0", "^1.2.3"), false);
  assert.equal(marketplaceVersionSatisfiesRange("0.2.9", "^0.2.3"), true);
  assert.equal(marketplaceVersionSatisfiesRange("0.3.0", "^0.2.3"), false);
});

test("rejects cross-store products included in the same installation job", () => {
  const upstream = product("model");
  upstream.storeId = "provider-store";
  const downstream = product("chatbot");
  downstream.storeId = "consumer-store";
  downstream.linkedProducts = [{
    source: "cross_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    required: true,
    mappings: []
  }];

  assert.throws(
    () => planMarketplaceInstallationBatch(catalog(upstream, downstream), {
      projectId: "project-target",
      items: [{ productId: downstream.productId }, { productId: upstream.productId }]
    }, "project-target"),
    /installed or upgraded in one job must come from the same store/,
  );
});

test("validates typed resource mappings in the dependency graph", () => {
  const upstream = product("model");
  upstream.resourceManifest = {
    schemaVersion: 1,
    resources: [{
      kind: "runtime_plugin",
      resourceId: "shipment-runtime",
      label: "Shipment runtime",
      required: true,
      strategy: "runtime_plugin_registry",
      dependencies: []
    }]
  };
  const downstream = product("chatbot");
  downstream.inputs = [{
    id: "runtime-input",
    label: "Runtime",
    type: "marketplace_resource",
    required: true,
    resourceDependency: {
      sourceResourceKey: "runtime_plugin:shipment-runtime",
      requiredKind: "runtime_plugin"
    }
  }];
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    mappings: [],
    resourceMappings: [{
      inputId: "runtime-input",
      sourceResourceKey: "runtime_plugin:shipment-runtime",
      upstreamResourceKey: "runtime_plugin:shipment-runtime"
    }]
  }];

  const plan = planMarketplaceInstallationBatch(catalog(upstream, downstream), {
    projectId: "project-target",
    items: [
      {
        productId: downstream.productId,
        inputValues: { "runtime-input": "runtime_plugin:shipment-runtime" }
      },
      { productId: upstream.productId }
    ]
  }, "project-target");

  assert.deepEqual(plan.productIds, ["model", "chatbot"]);
  assert.equal(plan.dependencyGraph.edges[0]?.resourceMappingCount, 1);
});

test("rejects metadata-only upstream outputs in the dependency graph", () => {
  const upstream = product("scenario");
  upstream.resourceManifest = {
    schemaVersion: 1,
    resources: [{
      kind: "scenario",
      resourceId: "shipment-scenario",
      label: "Shipment scenario",
      required: true,
      strategy: "metadata_only",
      dependencies: []
    }]
  };
  const downstream = product("chatbot");
  downstream.inputs = [{
    id: "scenario-input",
    label: "Scenario",
    type: "marketplace_resource",
    required: true,
    resourceDependency: {
      sourceResourceKey: "scenario:shipment-scenario",
      requiredKind: "scenario"
    }
  }];
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    required: true,
    mappings: [],
    resourceMappings: [{
      inputId: "scenario-input",
      sourceResourceKey: "scenario:shipment-scenario",
      upstreamResourceKey: "scenario:shipment-scenario"
    }]
  }];

  assert.throws(
    () => planMarketplaceInstallationBatch(catalog(upstream, downstream), {
      projectId: "project-target",
      items: [{
        productId: downstream.productId,
        inputValues: { "scenario-input": "scenario:shipment-scenario" }
      }, { productId: upstream.productId }]
    }, "project-target"),
    /non-installable upstream output/
  );
});

test("accepts a required installation-based dependency from the scoped project", () => {
  const upstream = product("ontology");
  const downstream = product("chatbot");
  downstream.linkedProducts = [{
    source: "installation",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    sourceInstallationId: "installation-1",
    versionRange: "^1.0.0",
    required: true,
    mappings: []
  }];
  const existing: MarketplaceInstallation = {
    installationId: "installation-1",
    productId: upstream.productId,
    productName: upstream.name,
    version: upstream.version,
    projectId: "project-target",
    projectName: "Target",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };

  const plan = planMarketplaceInstallationBatch(catalog(upstream, downstream), {
    projectId: "project-target",
    items: [{ productId: downstream.productId }]
  }, "project-target", [existing]);

  assert.deepEqual(plan.productIds, ["chatbot"]);
  assert.deepEqual(plan.dependencyGraph.edges, [{
    downstreamProductId: "chatbot",
    upstreamProductId: "ontology",
    upstreamStoreId: "local",
    source: "installation",
    versionRange: "^1.0.0",
    required: true,
    resolution: "installed",
    sourceInstallationId: "installation-1",
    sourceProjectId: "project-target",
    objectMappingCount: 0,
    resourceMappingCount: 0
  }]);
  assert.deepEqual(plan.referenceProjectIds, ["project-target"]);
  assert.deepEqual(plan.items[0]?.request.linkedProductReferences, [{
    upstreamProductId: "ontology",
    upstreamStoreId: "local",
    installationId: "installation-1",
    projectId: "project-target"
  }]);
});

test("references an existing cross-store installation from another project in the same space", () => {
  const upstream = product("ontology");
  upstream.storeId = "shared-store";
  const downstream = product("application");
  downstream.linkedProducts = [{
    source: "cross_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    required: true,
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection"
    }]
  }];
  const existing: MarketplaceInstallation = {
    installationId: "installation-external",
    productId: upstream.productId,
    productName: upstream.name,
    version: upstream.version,
    productSnapshot: upstream,
    projectId: "project-upstream",
    projectName: "Upstream",
    status: "installed",
    installedAt: "2026-08-07T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };

  const plan = planMarketplaceInstallationBatch(catalog(upstream, downstream), {
    projectId: "project-downstream",
    items: [{
      productId: downstream.productId,
      inputValues: { "ontology-object:Inspection": "Inspection" },
      linkedProductReferences: [{
        upstreamProductId: upstream.productId,
        upstreamStoreId: upstream.storeId,
        installationId: existing.installationId,
        projectId: existing.projectId
      }]
    }]
  }, "project-downstream", [existing]);

  assert.deepEqual(plan.productIds, ["application"]);
  assert.deepEqual(plan.projectIds, ["project-downstream"]);
  assert.deepEqual(plan.referenceProjectIds, ["project-upstream"]);
  assert.deepEqual(plan.dependencyGraph.nodes.find((node) => node.productId === "ontology"), {
    productId: "ontology",
    productName: "ontology",
    storeId: "shared-store",
    version: "1.0.0",
    resolution: "installed",
    sourceInstallationId: "installation-external",
    sourceProjectId: "project-upstream"
  });
});

function catalog(...products: MarketplaceProduct[]): MarketplaceCatalogSeed {
  return { stores: [], products };
}

function product(productId: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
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
      ontologyObjects: productId === "ontology" ? [{
        definition: {
          id: "Inspection",
          label: "Inspection",
          description: "Inspection",
          category: "Test",
          primaryKey: "id",
          displayField: "id",
          dataSources: [],
          properties: [],
          tools: []
        },
        datasourceMode: "batch"
      }] : [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: productId === "application" ? [{
      id: "ontology-object:Inspection",
      label: "Inspection",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Inspection",
        requiredProperties: []
      }
    }] : [],
    changelog: []
  };
}
