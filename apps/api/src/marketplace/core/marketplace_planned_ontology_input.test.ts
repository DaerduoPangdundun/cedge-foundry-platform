import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProduct
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  preflightMarketplaceInstallation
} from "../installation/marketplace_installation_preflight.js";

test("accepts a verified Ontology output planned earlier in the same batch", () => {
  const result = preflightMarketplaceInstallation(
    downstream(),
    "project-target",
    {
      productId: "application",
      projectId: "project-target",
      inputValues: { "ontology-object:Inspection": "Inspection" }
    },
    registry(),
    [plannedInspection()]
  );

  assert.equal(result.response.status, "ready");
  assert.deepEqual(
    result.actionTypes[0]?.dependencies.ontologyObjectTypeIds,
    ["Inspection"]
  );
  assert.deepEqual(
    result.response.ontologyObjectOptions[0]?.candidates,
    [{
      objectTypeId: "Inspection",
      label: "Inspection",
      status: "ready"
    }]
  );
});

test("does not let a planned output mask an incompatible existing object", () => {
  const target = registry();
  target.objectTypes.push({
    ...plannedInspection().definition,
    projectId: "project-target",
    properties: [{
      ...plannedInspection().definition.properties[0]!,
      type: "timestamp"
    }]
  });
  const result = preflightMarketplaceInstallation(
    downstream(),
    "project-target",
    {
      productId: "application",
      projectId: "project-target",
      inputValues: { "ontology-object:Inspection": "Inspection" }
    },
    target,
    [plannedInspection()]
  );

  assert.deepEqual(
    result.response.issues.map((issue) => issue.code),
    ["target_ontology_object_incompatible"]
  );
});

function downstream(): MarketplaceProduct {
  return {
    productId: "application",
    storeId: "local",
    name: "Application",
    summary: "Application",
    description: "Application",
    category: "Test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "application",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [{
        definition: { id: "review", title: "Review", objectTypes: ["Inspection"] },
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
      label: "Inspection",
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

function plannedInspection(): MarketplaceOntologyObjectTypePackage {
  return {
    definition: {
      id: "Inspection",
      label: "Inspection",
      description: "Inspection",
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
    },
    datasourceMode: "none"
  };
}

function registry(): OntologyRegistryResponse {
  return {
    objectTypes: [],
    dataSources: [],
    sourceMappings: []
  } as unknown as OntologyRegistryResponse;
}
