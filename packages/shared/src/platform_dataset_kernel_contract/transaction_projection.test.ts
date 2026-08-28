import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_VERSION,
  platformDatasetKernelActiveViewFromProjectResourceFiles,
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelTransactionFromProjectResourceFile,
  platformDatasetKernelTransactionProjectionPlan
} from "../platform_dataset_kernel.js";

function projectResourceFileRowEvent(
  rowEvent: Parameters<typeof platformDatasetKernelRowEventFromProvider>[1]
) {
  return platformDatasetKernelRowEventFromProvider("project_resource_files", {
    sourcePrimaryKey: rowEvent.rowId,
    contentDigest: `project-resource-row:${rowEvent.rowId}:${rowEvent.transactionId ?? "none"}`,
    ...rowEvent
  });
}

describe("platform dataset kernel transaction projection plans", () => {
  it("declares one transaction-to-row-events-to-active-view write contract", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-1",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T01:00:00.000Z",
      createdAt: "2026-06-22T00:59:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-file-1",
        rowId: "file-1",
        dataset: transaction.dataset,
        operation: "upsert",
        transactionId: transaction.transactionId,
        payload: { fileId: "file-1", fileName: "parts.csv" },
        committedAt: transaction.committedAt,
        diagnostics: [],
        source: {
          sourceId: "file-1",
          sourceSystem: "project_resource_files",
          runId: transaction.transactionId
        }
      })
    ];
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([{
      projectId: "demo",
      resourceId: "parts",
      fileId: "file-1",
      fileName: "parts.csv",
      sizeBytes: 42,
      sha256: "sha-file-1",
      createdAt: transaction.committedAt,
      createdBy: "operator"
    }], {
      generatedAt: "2026-06-22T01:01:00.000Z",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView
    });
    const readModel = platformDatasetKernelReadModelFromTransactionProjectionPlan(plan);

    assert.equal(plan.kind, "platform_dataset_kernel_transaction_projection_plan");
    assert.equal(plan.contractVersion, PLATFORM_DATASET_KERNEL_VERSION);
    assert.equal(plan.status, "ready");
    assert.deepEqual(plan.blockers, []);
    assert.equal(plan.rowEvents, rowEvents);
    assert.equal(plan.commitContract.kind, "platform_dataset_kernel_transaction_commit_contract");
    assert.equal(plan.commitContract.decision, "commit");
    assert.equal(plan.commitContract.transactionId, "tx-1");
    assert.deepEqual(plan.commitContract.primitiveTableIds, [
      "platform_storage_kernel.primitive.dataset_transaction",
      "platform_storage_kernel.primitive.row_event",
      "platform_storage_kernel.primitive.active_view",
      "platform_storage_kernel.primitive.lineage_contract"
    ]);
    assert.deepEqual(plan.commitContract.requiredPrimitives.map((primitive) => primitive.primitive), [
      "dataset_transaction",
      "row_event",
      "active_view",
      "lineage_contract"
    ]);
    assert.equal(plan.commitContract.rowEventCount, 1);
    assert.equal(plan.commitContract.activeView.transactionId, "tx-1");
    assert.equal(plan.commitContract.lineage.upstreamCount, 1);
    assert.deepEqual(plan.lineage.upstream.map((source) => source.sourceId), [
      "project-resource:demo:parts"
    ]);
    assert.deepEqual(plan.lineage.downstream.map((dataset) => dataset.datasetId), ["project-resource:demo:parts"]);
    assert.equal(readModel.projectionPlan.status, "ready");
    assert.equal(readModel.projectionPlan.commitContract.decision, "commit");
    assert.equal(readModel.projectionPlan.commitContract.rowEventCount, 1);
    assert.equal(readModel.rowEvents, rowEvents);
    assert.equal(readModel.adapters?.[0]?.provider, "project_resource_files");
    assert.equal(readModel.transactions[0]?.transactionId, "tx-1");
    assert.equal(readModel.rowEvents[0]?.eventId, "evt-file-1");
    assert.equal(readModel.activeView.transactionId, "tx-1");
  });

  it("blocks projection plans that do not close the dataset transaction loop", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-2",
      transactionType: "APPEND",
      status: "open",
      committedAt: "2026-06-22T02:00:00.000Z",
      createdAt: "2026-06-22T01:59:00.000Z",
      createdBy: "operator",
      fileCount: 0
    });
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:01:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: "other-tx"
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:01:00.000Z",
      transaction,
      rowEvents: [],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.equal(plan.commitContract.decision, "reject");
    assert.deepEqual(plan.commitContract.blockers, plan.blockers);
    assert.equal(plan.commitContract.rowEventCount, 0);
    assert.deepEqual(plan.blockers, [
      "transaction_not_committed",
      "active_view_transaction_mismatch",
      "active_view_transaction_committed_at_missing"
    ]);
  });

});
