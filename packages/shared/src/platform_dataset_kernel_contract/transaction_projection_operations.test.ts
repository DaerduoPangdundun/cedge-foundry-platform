import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelActiveViewFromProjectResourceFiles,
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

function operationFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-operation",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T06:00:00.000Z",
    createdAt: "2026-06-23T05:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-operation-file-1",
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
  const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
    generatedAt: "2026-06-23T06:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection operations", () => {
  it("blocks transactions without an operation", () => {
    const { transaction, rowEvents, activeView } = operationFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T06:01:00.000Z",
      transaction: { ...transaction, operation: "" as typeof transaction.operation },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_operation_missing"]);
  });

  it("blocks transactions with an invalid operation", () => {
    const { transaction, rowEvents, activeView } = operationFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T06:01:00.000Z",
      transaction: { ...transaction, operation: "merge" as typeof transaction.operation },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_operation_invalid:merge"]);
  });

  it("blocks row events without an operation", () => {
    const { transaction, rowEvents, activeView } = operationFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T06:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], operation: "" as typeof rowEvents[0]["operation"] }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_operation_missing:evt-operation-file-1"]);
  });

  it("blocks row events with an invalid operation", () => {
    const { transaction, rowEvents, activeView } = operationFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T06:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], operation: "replace" as typeof rowEvents[0]["operation"] }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_operation_invalid:evt-operation-file-1:replace"]);
  });
});
