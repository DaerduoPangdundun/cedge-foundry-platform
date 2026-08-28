import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallRequest,
  MarketplaceProduct
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  preflightMarketplaceInstallation
} from "../installation/marketplace_installation_preflight.js";

test("validates and rewrites a typed Ontology object input", () => {
  const result = preflightMarketplaceInstallation(
    product(),
    "project-target",
    request("TargetInspection"),
    registry()
  );

  assert.equal(result.response.status, "ready");
  assert.deepEqual(
    result.actionTypes[0]?.definition.objectTypes,
    ["TargetInspection"]
  );
  assert.equal(
    result.actionTypes[0]?.definition.ontology.primaryObjectType,
    "TargetInspection"
  );
  assert.deepEqual(
    result.actionTypes[0]?.dependencies.ontologyObjectTypeIds,
    ["TargetInspection"]
  );
});

test("resolves portable preset API names in the target Ontology", () => {
  const portableProduct = product();
  portableProduct.inputs[0]!.presetPolicy = {
    method: "source",
    presets: [{
      id: "source",
      label: "Inspection",
      value: "targetInspection",
      locator: { kind: "api_name", value: "targetInspection" }
    }],
    defaultPresetId: "source",
    allowCustomValues: false
  };
  const portableRequest = request("targetInspection");
  portableRequest.inputPresetSelections = {
    "ontology-object:Inspection": { presetId: "source" }
  };

  const result = preflightMarketplaceInstallation(
    portableProduct,
    "project-target",
    portableRequest,
    registry()
  );

  assert.equal(result.response.status, "ready");
  assert.deepEqual(result.actionTypes[0]?.definition.objectTypes, ["TargetInspection"]);
});

test("blocks missing and schema-incompatible Ontology object bindings", () => {
  const missing = preflightMarketplaceInstallation(
    product(),
    "project-target",
    request(""),
    registry()
  );
  assert.deepEqual(
    missing.response.issues.map((issue) => issue.code),
    ["missing_ontology_object_binding"]
  );

  const incompatibleRegistry = registry();
  incompatibleRegistry.objectTypes[0]!.properties[0]!.type = "timestamp";
  const incompatible = preflightMarketplaceInstallation(
    product(),
    "project-target",
    request("TargetInspection"),
    incompatibleRegistry
  );
  assert.deepEqual(
    incompatible.response.issues.map((issue) => issue.code),
    ["target_ontology_object_incompatible"]
  );
});

test("rewrites Ontology display and API names as one consistent install-prefix graph", () => {
  const prefixed = preflightMarketplaceInstallation(
    ontologyOutputProduct(),
    "project-target",
    request(""),
    emptyRegistry(),
    [],
    {
      projectId: "project-target",
      ontologyInstallPrefix: "Prod",
      ontologyInstallPrefixMode: "display_and_api_name"
    }
  );

  assert.equal(prefixed.response.status, "ready");
  assert.equal(prefixed.ontologyObjects[0]?.definition.id, "ProdAsset");
  assert.equal(prefixed.ontologyObjects[0]?.definition.apiName, "ProdAsset");
  assert.equal(prefixed.ontologyObjects[0]?.definition.label, "Prod Asset");
  assert.equal(prefixed.ontologyLinks[0]?.definition.id, "ProdAssetParent");
  assert.deepEqual(
    [prefixed.ontologyLinks[0]?.definition.from, prefixed.ontologyLinks[0]?.definition.to],
    ["ProdAsset", "ProdAsset"]
  );
  assert.equal(prefixed.actionTypes[0]?.definition.id, "ProdReviewAsset");
  assert.deepEqual(prefixed.actionTypes[0]?.definition.objectTypes, ["ProdAsset"]);
  assert.deepEqual(prefixed.actionTypes[0]?.dependencies.ontologyObjectTypeIds, ["ProdAsset"]);

  const collision = preflightMarketplaceInstallation(
    ontologyOutputProduct(),
    "project-target",
    request(""),
    {
      ...emptyRegistry(),
      objectTypes: [{ id: "Asset", apiName: "Asset" }]
    } as unknown as OntologyRegistryResponse
  );
  assert.deepEqual(collision.response.issues.map((issue) => issue.code), [
    "ontology_install_prefix_conflict"
  ]);
});

function request(objectTypeId: string): MarketplaceInstallRequest {
  return {
    productId: "inspection-action",
    projectId: "project-target",
    installedBy: "tester",
    inputValues: {
      "ontology-object:Inspection": objectTypeId
    }
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "inspection-action",
    storeId: "local",
    name: "Inspection action",
    summary: "Inspection action",
    description: "Inspection action",
    category: "Actions",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "take-action",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Foundry DevOps",
    content: {
      ontologyObjects: [],
      actionTypes: [{
        definition: {
          id: "review_inspection",
          title: "Review inspection",
          description: "Review inspection",
          objectTypes: ["Inspection"],
          ontology: {
            primaryObjectType: "Inspection",
            affectedObjectTypes: ["Inspection"],
            effectObjectTypes: []
          }
        },
        dependencies: {
          ontologyObjectTypeIds: ["Inspection"],
          interfaceIds: [],
          structTypeIds: [],
          functionIds: [],
          scheduleRids: [],
          workshopModuleIds: []
        }
      }],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "ontology-object:Inspection",
      label: "Inspection object type",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Inspection",
        requiredProperties: [{ id: "inspectionId", type: "string" }]
      }
    }],
    changelog: []
  } as unknown as MarketplaceProduct;
}

function registry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "TargetInspection",
      apiName: "targetInspection",
      label: "Target inspection",
      description: "Target inspection",
      category: "Quality",
      primaryKey: "inspectionId",
      displayField: "inspectionId",
      dataSources: [],
      properties: [{
        id: "inspectionId",
        label: "Inspection ID",
        type: "string"
      }],
      tools: []
    }],
    dataSources: [],
    sourceMappings: []
  } as unknown as OntologyRegistryResponse;
}

function emptyRegistry(): OntologyRegistryResponse {
  return { objectTypes: [], dataSources: [], sourceMappings: [] } as unknown as OntologyRegistryResponse;
}

function ontologyOutputProduct(): MarketplaceProduct {
  const base = product();
  return {
    ...base,
    content: {
      ...base.content,
      ontologyObjects: [{
        definition: {
          id: "Asset",
          apiName: "Asset",
          label: "Asset",
          description: "Asset",
          category: "Core",
          primaryKey: "assetId",
          displayField: "assetId",
          dataSources: [],
          properties: [{ id: "assetId", label: "Asset ID", type: "string" }],
          tools: []
        },
        datasourceMode: "none"
      }],
      ontologyLinks: [{
        definition: {
          id: "assetParent",
          label: "Asset parent",
          from: "Asset",
          to: "Asset",
          cardinality: "many_to_one",
          description: "Asset parent",
          dataSources: [],
          resolverTools: [],
          implemented: true
        }
      }],
      actionTypes: [{
        ...base.content.actionTypes[0]!,
        definition: {
          ...base.content.actionTypes[0]!.definition,
          id: "reviewAsset",
          title: "Review asset",
          objectTypes: ["Asset"],
          ontology: {
            primaryObjectType: "Asset",
            affectedObjectTypes: ["Asset"],
            effectObjectTypes: []
          }
        },
        dependencies: {
          ...base.content.actionTypes[0]!.dependencies,
          ontologyObjectTypeIds: ["Asset"]
        }
      }]
    },
    inputs: []
  } as MarketplaceProduct;
}
