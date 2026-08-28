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

function statusFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-status",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T07:00:00.000Z",
    createdAt: "2026-06-23T06:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-status-file-1",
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
    generatedAt: "2026-06-23T07:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection status", () => {
  it("blocks transactions without a status", () => {
    const { transaction, rowEvents, activeView } = statusFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction: { ...transaction, status: "" as typeof transaction.status },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_status_missing"]);
  });

  it("blocks transactions with an invalid status", () => {
    const { transaction, rowEvents, activeView } = statusFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction: { ...transaction, status: "completed" as typeof transaction.status },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_status_invalid:completed"]);
  });

  it("blocks valid transactions that are not committed", () => {
    const { transaction, rowEvents, activeView } = statusFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction: { ...transaction, status: "aborted" },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_not_committed"]);
  });
});
