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

describe("platform dataset kernel transaction projection relations", () => {
  it("blocks projection plans without a transaction relation", () => {
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:01:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-transaction-shape",
      transactionCommittedAt: "2026-06-22T02:00:00.000Z"
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:01:00.000Z",
      transaction: "not-transaction" as never,
      rowEvents: [],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.dataset, { datasetId: "invalid-transaction" });
    assert.deepEqual(plan.blockers, ["transaction_invalid"]);
  });

  it("blocks projection plans without an array-shaped row-event relation", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-events-shape",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:02:00.000Z",
      createdAt: "2026-06-22T02:01:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:03:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:03:00.000Z",
      transaction,
      rowEvents: "not-row-events" as never,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.rowEvents, []);
    assert.deepEqual(plan.blockers, ["row_events_invalid"]);
  });

  it("blocks malformed row-event relation entries without dropping valid entries", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-event-entry-shape",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:04:00.000Z",
      createdAt: "2026-06-22T02:03:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvent = projectResourceFileRowEvent({
      eventId: "evt-row-event-entry-file-1",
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
    });
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:05:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:05:00.000Z",
      transaction,
      rowEvents: [rowEvent, { eventId: "evt-malformed" }] as never,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.rowEvents.map((event) => event.eventId), ["evt-row-event-entry-file-1"]);
    assert.deepEqual(plan.blockers, ["row_event_invalid:1"]);
  });

  it("blocks projection plans without an active-view relation", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-active-view-shape",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:06:00.000Z",
      createdAt: "2026-06-22T02:05:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvent = projectResourceFileRowEvent({
      eventId: "evt-active-view-shape-file-1",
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
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:07:00.000Z",
      transaction,
      rowEvents: [rowEvent],
      activeView: "not-active-view" as never
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_invalid"]);
  });
});
