import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigDraftRecord
} from "./foundry_config_types.js";
import { writeFoundryConfigOntologyOverlayImportPlan } from "./foundry_config_overlay_import_writes.js";

describe("foundry config overlay import writes", () => {
  it("assembles import persistence operations in one write batch", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);
    const importedAt = "2026-05-24T10:00:00.000Z";
    const overlay = ontologyObjectTypeOverlay();
    const approval = overlayApproval();

    const result = await writeFoundryConfigOntologyOverlayImportPlan({
      appRoot: "unused-with-persistence",
      approval,
      importedAt,
      importedBy: "importer-1",
      lifecycleEvent: {
        event: "ontology_overlays.import_committed",
        actor: "importer-1",
        imported: 1
      },
      items: [{
        overlay,
        publishedRecordId: "overlay-part-v1",
        writeDraft: true,
        writePublished: true
      }],
      latest: overlay,
      persistence,
      storage: { namespace: "import-write-test" },
      tenant: {
        organizationId: "org-import-write",
        spaceId: "space-import-write"
      }
    });

    assert.equal(batches.length, 1);
    const operations = batches[0];
    assert.deepEqual(operations.slice(0, 6).map((operation) => operation.kind), [
      "foundry-config.draft.upsert",
      "foundry-config.published-draft.upsert",
      "ontology-definition.projections.replace",
      "foundry-config.workspace.set",
      "foundry-config.overlay-approval.upsert",
      "foundry-config.audit.append"
    ]);

    const [draft, published, projection, workspace, importedApproval] = operations;
    assert.equal(draft.kind, "foundry-config.draft.upsert");
    assert.equal(draft.draft.draftId, overlay.draftId);
    assert.equal(published.kind, "foundry-config.published-draft.upsert");
    assert.equal(published.recordId, "overlay-part-v1");
    assert.equal(projection.kind, "ontology-definition.projections.replace");
    assert.equal(projection.draftId, overlay.draftId);
    assert.deepEqual(projection.definitions.map((definition: { definitionId: string }) => definition.definitionId), ["OverlayPart"]);
    assert.equal(workspace.kind, "foundry-config.workspace.set");
    assert.equal(workspace.latestPublished.latestPublishedDraftId, overlay.draftId);
    assert.equal(importedApproval.kind, "foundry-config.overlay-approval.upsert");
    assert.equal(importedApproval.approval.approvalId, approval.approvalId);
    assert.equal(importedApproval.approval.status, "imported");
    const importAudit = operations[5];
    assert.equal(importAudit.kind, "foundry-config.audit.append");
    assert.equal(importAudit.eventType, "ontology_overlays.import_committed");
    for (const operation of operations.slice(0, 6)) {
      assert.equal("organizationId" in operation ? operation.organizationId : undefined, "org-import-write");
      assert.equal("spaceId" in operation ? operation.spaceId : undefined, "space-import-write");
    }
    assert.equal(result.approval?.status, "imported");
    assert.equal(result.approval?.imported, 1);
    assert.equal(result.approval?.importedBy, "importer-1");
    assert.equal(result.writeProjection.projectionPlan.provider, "ontology_projection");
    assert.equal(result.writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(result.writeProjection.activeView.rowCount, 1);
    assert.equal(result.publishReceipt.status, "published");
    assert.equal(result.publishReceipt.provider, "ontology_projection");
    assert.equal(result.publishReceipt.transactionId, result.writeProjection.transactions[0]?.transactionId);
    assert.equal(result.activeView.transactionId, result.writeProjection.activeView.transactionId);

    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "import-write-test",
      organizationId: "org-import-write",
      spaceId: "space-import-write"
    });
    assert.deepEqual(ledger.map((entry) => entry.payload.provider), ["ontology_projection"]);
    assert.equal(ledger[0]?.payload.rowEventCount, 1);
    assert.equal(ledger[0]?.payload.activeView.rowCount, 1);
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(memoryPersistence, {
      namespace: "import-write-test",
      organizationId: "org-import-write",
      spaceId: "space-import-write",
      datasetId: "ontology-projection",
      limit: 1
    });
    assert.equal(activeViews[0]?.payload.transactionId, result.writeProjection.activeView.transactionId);
  });

  it("publishes empty import projections as governed DatasetKernel versions", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = recordProjectionWrites(memoryPersistence, batches);
    const importedAt = "2026-05-24T11:00:00.000Z";

    const result = await writeFoundryConfigOntologyOverlayImportPlan({
      appRoot: "unused-with-persistence",
      importedAt,
      importedBy: "importer-empty",
      lifecycleEvent: {
        event: "ontology_overlays.import_skipped",
        actor: "importer-empty",
        skipped: 1
      },
      items: [],
      persistence,
      storage: { namespace: "import-empty-write-test" }
    });

    assert.equal(batches.length, 1);
    const operationKinds = batches[0]?.map((operation) => operation.kind) ?? [];
    assert.deepEqual(operationKinds, [
      "foundry-config.audit.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);
    assert.equal(result.writeProjection.projectionPlan.provider, "ontology_projection");
    assert.equal(result.writeProjection.activeView.dataset.datasetId, "ontology-projection");
    assert.equal(result.writeProjection.activeView.rowCount, 0);
    assert.equal(result.writeProjection.rowEvents.length, 0);
    assert.equal(result.writeProjection.schemaGovernance?.fieldFingerprint, "ontology-projection:empty");
    assert.equal(result.publishReceipt.status, "published");
    assert.equal(result.publishReceipt.rowEventCount, 0);
    assert.equal(result.activeView.transactionId, result.writeProjection.activeView.transactionId);

    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "import-empty-write-test"
    });
    assert.deepEqual(ledger.map((entry) => entry.payload.provider), ["ontology_projection"]);
    assert.equal(ledger[0]?.payload.rowEventCount, 0);
    assert.equal(ledger[0]?.payload.activeView.rowCount, 0);
  });

  it("does not publish overlay state when the atomic lifecycle batch fails", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence: PlatformPersistenceService = {
      ...memoryPersistence,
      writeBatch: async (operations) => {
        batches.push(operations);
        throw new Error("atomic import write failed");
      }
    };
    const overlay = ontologyObjectTypeOverlay();

    await assert.rejects(
      () => writeFoundryConfigOntologyOverlayImportPlan({
        appRoot: "unused-with-persistence",
        importedAt: "2026-05-24T12:00:00.000Z",
        importedBy: "importer-failure",
        items: [{
          overlay,
          publishedRecordId: "overlay-part-v1",
          writeDraft: true,
          writePublished: true
        }],
        lifecycleEvent: {
          event: "ontology_overlays.import_committed",
          actor: "importer-failure",
          imported: 1
        },
        persistence,
        storage: { namespace: "import-write-failure-test" }
      }),
      /atomic import write failed/
    );

    assert.equal(batches.length, 1);
    assert.equal(batches[0]?.some((operation) => operation.kind === "foundry-config.draft.upsert"), true);
    assert.equal(batches[0]?.some((operation) => operation.kind === "foundry-config.audit.append"), true);
    const ledger = await listPlatformDatasetKernelProjectionTestEntries(memoryPersistence, {
      namespace: "import-write-failure-test"
    });
    assert.deepEqual(ledger, []);
  });
});

function ontologyObjectTypeOverlay(): FoundryConfigDraftRecord {
  return {
    draftId: "overlay-part",
    kind: "ontology_object_type",
    title: "Overlay Part",
    status: "published",
    createdAt: "2026-05-24T09:00:00.000Z",
    updatedAt: "2026-05-24T09:00:00.000Z",
    createdBy: "source-runtime",
    payload: {
      id: "OverlayPart",
      label: "Overlay Part",
      primaryKey: "number",
      displayField: "name",
      properties: [
        { id: "number", label: "Number", type: "string" },
        { id: "name", label: "Name", type: "string" }
      ]
    },
    notes: [],
    publishedAt: "2026-05-24T09:00:00.000Z",
    publishedBy: "source-runtime",
    publishedVersion: "overlay-part-v1"
  };
}

function overlayApproval(): FoundryConfigOntologyOverlayApprovalRecord {
  return {
    approvalId: "approval-1",
    kind: "foundry_config_ontology_overlay_approval",
    status: "approved",
    createdAt: "2026-05-24T09:30:00.000Z",
    updatedAt: "2026-05-24T09:30:00.000Z",
    approvedAt: "2026-05-24T09:30:00.000Z",
    approvedBy: "approver-1",
    notes: [],
    artifact: {
      artifactId: "artifact-1",
      digestAlgorithm: "sha256",
      digest: "digest-1",
      digestVerified: true,
      signaturePolicy: "required",
      signatureConfigured: true,
      signatureProvided: true,
      signatureVerified: true
    },
    preview: {
      generatedAt: "2026-05-24T09:30:00.000Z",
      overlays: 1,
      promoted: {
        objectTypeIds: ["OverlayPart"],
        linkIds: [],
        dataSourceIds: [],
        sourceMappingIds: [],
        queryPatternIds: [],
        sharedPropertyIds: [],
        groupIds: [],
        interfaceIds: [],
        valueTypeIds: [],
        ontologyCodeRepositoryIds: []
      },
      diff: {
        added: 1,
        updated: 0,
        deleted: 0,
        unchanged: 0,
        total: 1
      },
      warnings: []
    }
  };
}

function recordProjectionWrites(
  persistence: PlatformPersistenceService,
  batches: PlatformPersistenceWriteOperation[][]
): PlatformPersistenceService {
  return {
    ...persistence,
    writeBatch: async (operations) => {
      batches.push(operations);
      await persistence.writeBatch(operations);
    }
  };
}
