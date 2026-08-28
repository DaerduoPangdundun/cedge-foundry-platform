import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceProduct
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { listFoundryConfigDrafts } from "../../platform/foundry-config/foundry_config.js";
import { installMarketplaceProduct } from "./marketplace.js";

test("installs an Action with its typed Ontology input rewritten to the target object", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-object-input-install-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const response = await installMarketplaceProduct(
      appRoot,
      catalog(),
      {
        idempotencyKey: "ontology-input-install-0001",
        productId: "inspection-action",
        projectId: "project-target",
        projectName: "Target",
        installedBy: "tester",
        inputValues: {
          "ontology-object:Inspection": "TargetInspection"
        }
      },
      {},
      persistence,
      { projectId: "project-target" },
      { ontologyRegistryForScope: async () => registry() }
    );

    assert.equal(response.installation.status, "installing");
    assert.equal(response.installation.job?.phase, "awaiting_review");
    assert.equal(response.installation.resourceManifest?.resources[0]?.kind, "action_type");
    assert.equal(response.installation.resourceStates?.[0]?.status, "materialized");
    assert.equal(response.installation.resourceStates?.[0]?.generatedDraftId, response.installation.generatedDraftIds[0]);
    const drafts = await listFoundryConfigDrafts(
      appRoot,
      { limit: 20, projectId: "project-target" },
      {},
      persistence
    );
    const actionDraft = drafts.find((draft) => draft.kind === "action_type");
    const definition = actionDraft?.payload as {
      objectTypes?: string[];
      ontology?: { primaryObjectType?: string };
    };
    assert.deepEqual(definition.objectTypes, ["TargetInspection"]);
    assert.equal(definition.ontology?.primaryObjectType, "TargetInspection");
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function catalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "tester",
      tags: [],
      updatedAt: "2026-07-30T00:00:00.000Z"
    }],
    products: [product()]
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
          version: "1.0.0",
          title: "Review inspection",
          description: "Review inspection",
          operation: "review_inspection",
          objectTypes: ["Inspection"],
          ontology: {
            primaryObjectType: "Inspection",
            affectedObjectTypes: ["Inspection"],
            effectObjectTypes: []
          },
          riskLevel: "low",
          executionMode: "proposal_only",
          approvalRequired: false,
          realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
          parameters: [],
          validationRules: [],
          effects: [],
          requiredToolboxes: [],
          guardrails: []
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
      label: "Inspection object",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Inspection",
        requiredProperties: [{ id: "inspectionId", type: "string" }]
      }
    }],
    changelog: []
  };
}

function registry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "TargetInspection",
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
