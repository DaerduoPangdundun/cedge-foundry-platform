import assert from "node:assert/strict";
import test from "node:test";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import {
  marketplaceInstallationBatchIdentity
} from "./marketplace_installation_batch.js";
import {
  getMarketplaceInstallationBatchCommand,
  writeMarketplaceInstallationBatchCommand
} from "./marketplace_installation_batch_persistence.js";
import {
  emptyTargetRegistry,
  linkedBatchCatalog
} from "./marketplace_installation_batch.test_support.js";

test("resumes a durable running batch command after runtime restart", async () => {
  const persistence = createMemoryPlatformPersistence();
  const request = linkedRequest();
  const namespace = persistenceNamespace();
  const identity = marketplaceInstallationBatchIdentity(request, {
    namespace,
    projectId: "project-target"
  });
  await writeMarketplaceInstallationBatchCommand(
    persistence,
    namespace,
    {
      schemaVersion: "marketplace-installation-batch-command/v1",
      batchId: identity.batchId,
      idempotencyKey: identity.idempotencyKey,
      requestFingerprint: identity.requestFingerprint,
      request,
      status: "running",
      startedAt: "2026-07-30T00:00:00.000Z",
      updatedAt: "2026-07-30T00:00:00.000Z",
      completedProductIds: []
    },
    {}
  );
  const service = createMarketplaceService(
    "unused",
    linkedBatchCatalog(),
    {},
    persistence,
    { ontologyRegistryForScope: async () => emptyTargetRegistry() }
  );

  const results = await service.resumeInstallationBatches!({}, 10);

  assert.equal(results.length, 1);
  assert.equal(results[0]?.batch.status, "awaiting_review");
  assert.equal(results[0]?.batch.installations.length, 2);
  assert.equal((await service.installations(
    { projectId: "project-target" }
  )).length, 2);
  assert.equal(
    (await getMarketplaceInstallationBatchCommand(
      persistence, namespace, identity.batchId, {}
    ))?.status,
    "awaiting_review"
  );
});

function linkedRequest() {
  return {
    idempotencyKey: "linked-batch-scheduler-recovery-0001",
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
