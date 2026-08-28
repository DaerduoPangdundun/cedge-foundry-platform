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

function temporalFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-temporal",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T04:00:00.000Z",
    createdAt: "2026-06-23T03:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-temporal-file-1",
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
    generatedAt: "2026-06-23T04:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection temporal cursors", () => {
  it("blocks transactions without a committed-at cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction: { ...transaction, committedAt: "" },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_committed_at_missing"]);
  });

  it("blocks transactions created after commit", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction: {
        ...transaction,
        transactionId: "tx-created-after-commit",
        createdAt: "2026-06-23T04:00:01.000Z"
      },
      rowEvents: [{
        ...rowEvents[0],
        eventId: "evt-created-after-commit-file-1",
        transactionId: "tx-created-after-commit"
      }],
      activeView: {
        ...activeView,
        transactionId: "tx-created-after-commit"
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_created_after_commit",
      "row_event_committed_before_transaction:evt-created-after-commit-file-1"
    ]);
  });

  it("blocks transactions without a created-at cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const invalidTransaction = { ...transaction };
    delete invalidTransaction.createdAt;

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction: invalidTransaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_created_at_missing"]);
  });

  it("blocks row events without a committed-at cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], committedAt: "" }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_committed_at_missing:evt-temporal-file-1"]);
  });

  it("blocks active views without a generated-at cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents,
      activeView: { ...activeView, generatedAt: "" }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_generated_at_missing"]);
  });

  it("blocks projection plans without a generated-at cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["projection_plan_generated_at_missing"]);
  });

  it("blocks projection plans generated before their active view", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:00:59.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["projection_plan_generated_before_active_view"]);
  });

  it("blocks malformed temporal cursors before ordering checks", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "not-a-plan-time",
      transaction: {
        ...transaction,
        committedAt: "not-a-commit-time",
        createdAt: "not-a-create-time"
      },
      rowEvents: [{ ...rowEvents[0], committedAt: "not-a-row-time" }],
      activeView: {
        ...activeView,
        generatedAt: "not-a-view-time",
        transactionCommittedAt: "not-a-view-commit-time"
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_committed_at_invalid:not-a-commit-time",
      "transaction_created_at_invalid:not-a-create-time",
      "active_view_generated_at_invalid:not-a-view-time",
      "active_view_transaction_committed_at_invalid:not-a-view-commit-time",
      "projection_plan_generated_at_invalid:not-a-plan-time",
      "row_event_committed_at_invalid:evt-temporal-file-1:not-a-row-time"
    ]);
  });

  it("blocks row events with malformed optional temporal cursors", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        ingestedAt: "not-an-ingest-time",
        deletedAt: "not-a-delete-time"
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_ingested_at_invalid:evt-temporal-file-1:not-an-ingest-time",
      "row_event_deleted_at_invalid:evt-temporal-file-1:not-a-delete-time"
    ]);
  });

  it("blocks row events committed after their dataset transaction", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        eventId: "evt-row-event-after-transaction",
        committedAt: "2026-06-23T04:00:01.000Z"
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_committed_after_transaction:evt-row-event-after-transaction"
    ]);
  });

  it("blocks row events committed before their dataset transaction starts", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        eventId: "evt-row-event-before-transaction",
        committedAt: "2026-06-23T03:58:59.000Z"
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_committed_before_transaction:evt-row-event-before-transaction"
    ]);
  });

  it("blocks delete row events without a tombstone cursor", () => {
    const { transaction, rowEvents, activeView } = temporalFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], operation: "delete" }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_deleted_at_missing:evt-temporal-file-1"]);
  });
});
