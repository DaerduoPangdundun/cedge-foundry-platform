import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  emptyTargetRegistry,
  linkedBatchCatalog
} from "./marketplace_installation_batch.test_support.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";

test("replays one governed batch without duplicating child installations", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-batch-idempotency-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const service = createMarketplaceService(
      appRoot,
      linkedBatchCatalog(),
      {},
      persistence,
      { ontologyRegistryForScope: async () => emptyTargetRegistry() }
    );
    const request = linkedRequest();
    const projectAccess = marketplaceTestProjectAccess();
    const first = await service.installBatch!(request, { projectId: "project-target" }, projectAccess);
    const replay = await service.installBatch!(request, { projectId: "project-target" }, projectAccess);
    const installations = await service.installations({ projectId: "project-target" });

    assert.equal(replay.batch.batchId, first.batch.batchId);
    assert.equal(replay.batch.idempotencyKey, request.idempotencyKey);
    assert.deepEqual(
      replay.batch.installations.map((installation) => installation.installationId),
      first.batch.installations.map((installation) => installation.installationId)
    );
    assert.equal(installations.length, 2);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function linkedRequest() {
  return {
    idempotencyKey: "linked-batch-idempotency-0001",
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
