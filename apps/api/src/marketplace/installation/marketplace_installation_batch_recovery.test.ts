import assert from "node:assert/strict";
import test from "node:test";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listFoundryConfigDrafts
} from "../../platform/foundry-config/foundry_config.js";
import {
  emptyTargetRegistry,
  linkedBatchCatalog
} from "./marketplace_installation_batch.test_support.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";

test("resumes an interrupted linked-product batch from atomic child transactions", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  persistence.writeBatch = async (operations) => {
    if (
      operations.some((operation) => operation.kind === "foundry-config.draft.upsert")
    ) {
      throw new Error("simulated linked child transaction interruption");
    }
    if (
      operations.some((operation) =>
        operation.kind === "marketplace-installation.upsert"
        && operation.installation.status === "failed"
      )
    ) {
      throw new Error("simulated hard child interruption before failure persistence");
    }
    await writeBatch(operations);
  };
  const service = createMarketplaceService(
    "unused",
    linkedBatchCatalog(),
    {},
    persistence,
    { ontologyRegistryForScope: async () => emptyTargetRegistry() }
  );

  const interrupted = await service.installBatch!(
    request(), { projectId: "project-target" }, marketplaceTestProjectAccess()
  );
  assert.equal(interrupted.batch.status, "failed");
  assert.equal(interrupted.batch.installations.length, 1);
  assert.equal(interrupted.batch.installations[0]?.job?.completedOutputs, 0);
  assert.equal(interrupted.batch.installations[0]?.resourceTransaction?.status, "prepared");
  assert.equal((await drafts(persistence)).length, 0);

  persistence.writeBatch = writeBatch;
  const resumed = await service.installBatch!(
    request(), { projectId: "project-target" }, marketplaceTestProjectAccess()
  );

  assert.equal(resumed.batch.status, "awaiting_review");
  assert.equal(resumed.batch.installations.length, 2);
  assert.equal(resumed.batch.installations[0]?.job?.attempt, 2);
  assert.deepEqual(
    resumed.batch.installations.map((installation) => installation.batch?.position),
    [1, 2]
  );
  assert.equal((await service.installations(
    { projectId: "project-target" }
  )).length, 2);
  assert.equal((await drafts(persistence)).length, 4);
});

function drafts(
  persistence: ReturnType<typeof createMemoryPlatformPersistence>
) {
  return listFoundryConfigDrafts(
    "unused", { projectId: "project-target" }, {}, persistence
  );
}

function request() {
  return {
    idempotencyKey: "linked-batch-recovery-0001",
    projectId: "project-target",
    projectName: "Target",
    items: [{
      productId: "inspection-application",
      installedBy: "tester",
      inputValues: { "ontology-object:Inspection": "Inspection" }
    }, {
      productId: "inspection-ontology",
      installedBy: "tester",
      dataSourceBindings: {
        "data-source:source-inspections": {
          dataSourceId: "target-inspections",
          sourceMappingId: "target-mapping",
          columnMappings: { inspection_id: "target_inspection_id" }
        }
      }
    }]
  };
}
