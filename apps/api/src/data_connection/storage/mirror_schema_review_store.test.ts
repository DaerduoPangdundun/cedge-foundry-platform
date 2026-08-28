import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionDatasetKernelReadPlanDiagnostic,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionSourceMirrorStore } from "./source_mirror_store.js";
import {
  readPlatformDatasetKernelRepairDispatchReceiptInventory
} from "../../core/persistence/platform_dataset_kernel_repair_inventory.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE
} from "../../core/persistence/platform_dataset_kernel_repair_receipt.js";
import {
  createDataConnectionMirrorSchemaReviewStore,
  writeDataConnectionMirrorSchemaReviewFromKernelRead
} from "./mirror_schema_review_store.js";

describe("Data Connection mirror schema review store", () => {
  it("routes DatasetKernel governance repairs into the schema review lane", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "runtime-one" };
    const response = await writeDataConnectionMirrorSchemaReviewFromKernelRead({
      kernelRead: kernelRead({
        status: "missing_schema_governance",
        recommendedAction: "repair_governance"
      }),
      schedule: syncSchedule(),
      mirrorId: "source-mirror-demo",
      targetDatasetId: "dataset:postgres-demo",
      organizationId: "org-demo",
      spaceId: "space-demo"
    }, storage, persistence);
    const datasetKernelRepairReviewId =
      "dataset-kernel-review:dataset-kernel:data_connection_mirror:mirror-run-demo:repair_governance";
    const reviews = (await persistence.dataConnectionAudit?.listMirrorSchemaReviewsPage("runtime-one", {
      limit: 10,
      organizationId: "org-demo",
      spaceId: "space-demo",
      projectId: "demo-project",
      status: "pending",
      targetDatasetId: "dataset:postgres-demo",
      datasetKernelRepairReviewId
    }))?.reviews;
    const governance = await createDataConnectionSourceMirrorStore({ storage, persistence }).governance({
      organizationId: "org-demo",
      spaceId: "space-demo",
      projectId: "demo-project",
      sourceId: "source-postgres-demo",
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const repairInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "runtime-one",
      organizationId: "org-demo",
      spaceId: "space-demo",
      limit: 10
    });

    assert.equal(response?.review.status, "pending");
    assert.equal(response?.review.provenance.provider, "dataset_kernel_read_plan");
    assert.equal(response?.review.targetDatasetId, "dataset:postgres-demo");
    assert.equal(response?.review.datasetKernelRepairReviewId, datasetKernelRepairReviewId);
    assert.equal(response?.review.fieldFingerprint, "dataset-kernel:dataset:postgres-demo:missing_schema_governance");
    assert.equal(response?.review.change.changedFields[0], "dataset-kernel:missing_schema_governance");
    assert.deepEqual(response?.review.evidence, [
      "DatasetKernel read plan dataset-kernel:read:dataset:postgres-demo:latest",
      "Dataset dataset:postgres-demo",
      "Governed status missing_schema_governance",
      "Recommended action repair_governance",
      "Ledger dataset-kernel:data_connection_mirror:mirror-run-demo"
    ]);
    assert.deepEqual(reviews?.map((review) => review.reviewId), [response?.review.reviewId]);
    assert.equal(governance.summary.schemaReviews.pending, 1);
    assert.equal(governance.summary.schemaReviews.changed, 1);
    assert.equal(governance.health.reasons.includes("pending_schema_reviews"), true);
    assert.equal(repairInventory.reviewExternalReferenceInventory.referenceCount, 1);
    assert.deepEqual(repairInventory.reviewExternalReferenceInventory.reviewIds, [datasetKernelRepairReviewId]);
    assert.deepEqual(repairInventory.reviewExternalReferenceInventory.externalSystemCounts, { data_connection: 1 });
    assert.deepEqual(repairInventory.reviewExternalReferenceInventory.externalStatusCounts, { pending: 1 });
    assert.deepEqual(repairInventory.reviewLifecycleInventory.closedReviewIds, []);
  });

  it("updates the DatasetKernel external review reference when the schema review is decided", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "runtime-one" };
    const store = createDataConnectionMirrorSchemaReviewStore({ storage, persistence });
    const response = await store.writeKernelReadReview({
      kernelRead: kernelRead({
        status: "missing_schema_governance",
        recommendedAction: "repair_governance"
      }),
      schedule: syncSchedule(),
      mirrorId: "source-mirror-demo",
      targetDatasetId: "dataset:postgres-demo",
      organizationId: "org-demo",
      spaceId: "space-demo"
    });

    await store.decideReview(response!.review.reviewId, {
      decision: "approved",
      decidedBy: "governance-admin",
      reason: "schema contract accepted"
    }, {
      organizationId: "org-demo",
      spaceId: "space-demo",
      projectId: "demo-project"
    });
    await persistence.upsertRecord(manualReviewReceiptRecord());

    const repairInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "runtime-one",
      organizationId: "org-demo",
      spaceId: "space-demo",
      limit: 10
    });

    assert.equal(repairInventory.reviewExternalReferenceInventory.referenceCount, 1);
    assert.deepEqual(repairInventory.reviewExternalReferenceInventory.externalStatusCounts, { approved: 1 });
    assert.equal(repairInventory.reviewExternalReferenceInventory.records[0]?.externalReferenceId, response?.review.reviewId);
    assert.deepEqual([repairInventory.reviewBacklog.routingDecision.controlAction, repairInventory.reviewBacklog.routingDecision.nextReviewIds], ["reconcile_external_owner", [response?.review.datasetKernelRepairReviewId]]);
    assert.deepEqual(repairInventory.reviewLifecycleInventory.closedReviewIds, []);
  });

  it("does not create schema reviews for non-governance read-plan actions", async () => {
    const persistence = createMemoryPlatformPersistence();
    const response = await writeDataConnectionMirrorSchemaReviewFromKernelRead({
      kernelRead: kernelRead({
        status: "active_view_row_count_mismatch",
        recommendedAction: "repair_projection"
      }),
      schedule: syncSchedule()
    }, { namespace: "runtime-one" }, persistence);
    const reviews = (await persistence.dataConnectionAudit?.listMirrorSchemaReviewsPage("runtime-one", { limit: 10 }))?.reviews;

    assert.equal(response, undefined);
    assert.deepEqual(reviews, []);
  });

  it("summarizes schema reviews without traversing history pages", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    let pageReads = 0;
    audit.listMirrorSchemaReviewsPage = async () => {
      pageReads += 1;
      throw new Error("history pages must not be read for a summary");
    };
    const store = createDataConnectionMirrorSchemaReviewStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    const summary = await store.summarizeReviews({ projectId: "demo-project" });
    assert.equal(summary.total, 0);
    assert.equal(pageReads, 0);
  });
});

function kernelRead(
  overrides: Partial<Pick<DataConnectionDatasetKernelReadPlanDiagnostic, "status" | "recommendedAction">>
): DataConnectionDatasetKernelReadPlanDiagnostic {
  return {
    kind: "data_connection_dataset_kernel_read_diagnostics",
    planId: "dataset-kernel:read:dataset:postgres-demo:latest",
    strategy: "governed_active_view",
    datasetId: "dataset:postgres-demo",
    generatedAt: "2026-06-24T00:00:01.000Z",
    status: overrides.status ?? "missing_schema_governance",
    recommendedAction: overrides.recommendedAction ?? "repair_governance",
    ledgerTransactionId: "dataset-kernel:data_connection_mirror:mirror-run-demo",
    provider: "data_connection_mirror"
  };
}

function syncSchedule(): DataConnectionSyncScheduleRecord {
  return {
    scheduleId: "schedule-one",
    projectId: "demo-project",
    resourceId: "postgres-source-resource",
    resourceType: "data-connection-source",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-postgres-demo",
    sourceName: "Postgres demo",
    status: "active",
    schedule: "Every 1 minute",
    intervalMs: 60_000,
    nextRunAt: "2026-06-24T00:00:00.000Z",
    dryRun: false,
    requestedBy: "scheduler",
    createdAt: "2026-06-24T00:00:00.000Z",
    updatedAt: "2026-06-24T00:00:00.000Z",
    diagnostics: []
  };
}

function manualReviewReceiptRecord() {
  return {
    namespace: "runtime-one",
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
    recordId: "dataset-kernel-repair:dataset-kernel:data_connection_mirror:mirror-run-demo:repair_governance:2026-06-24T00:00:01.000Z",
    createdAt: "2026-06-24T00:00:01.000Z",
    updatedAt: "2026-06-24T00:00:01.000Z",
    organizationId: "org-demo",
    spaceId: "space-demo",
    payload: {
      kind: "platform_dataset_kernel_repair_dispatch_receipt" as const,
      dispatchId: "dataset-kernel-repair:dataset-kernel:data_connection_mirror:mirror-run-demo:repair_governance",
      status: "manual_review" as const,
      target: "governance" as const,
      action: "repair_governance" as const,
      provider: "data_connection_mirror" as const,
      datasetId: "dataset:postgres-demo",
      transactionId: "mirror-run-demo",
      ledgerTransactionId: "dataset-kernel:data_connection_mirror:mirror-run-demo",
      priority: "high" as const,
      governedStatus: "missing_schema_governance" as const,
      attentionReasons: ["governed_missing_schema_governance"],
      reason: "schema or lineage governance repair requires review"
    }
  };
}
