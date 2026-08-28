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

describe("platform dataset kernel transaction projection active views", () => {
  function activeViewFixture() {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-active-view",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-23T01:00:00.000Z",
      createdAt: "2026-06-23T00:59:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-active-view-file-1",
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
      generatedAt: "2026-06-23T01:01:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    return { transaction, rowEvents, activeView };
  }

  it("blocks active views without a stable view id", () => {
    const fixture = activeViewFixture();
    const activeView = {
      ...fixture.activeView,
      viewId: ""
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction: fixture.transaction,
      rowEvents: fixture.rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_id_missing"]);
  });

  it("blocks active views with blank optional key columns", () => {
    const { transaction, rowEvents, activeView } = activeViewFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView: {
        ...activeView,
        branchName: " ",
        schemaDigest: ""
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "active_view_branch_name_invalid",
      "active_view_schema_digest_invalid"
    ]);
  });

  it("blocks active-view commit cursors that do not match the transaction", () => {
    const { transaction, rowEvents, activeView } = activeViewFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView: {
        ...activeView,
        transactionCommittedAt: "2026-06-23T00:59:59.000Z"
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_transaction_committed_at_mismatch"]);
  });

  it("blocks active views without a materialized row count", () => {
    const { transaction, rowEvents, activeView } = activeViewFixture();
    const invalidActiveView = { ...activeView };
    delete invalidActiveView.rowCount;

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView: invalidActiveView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_row_count_missing"]);
  });

  it("blocks active views without a content digest", () => {
    const { transaction, rowEvents, activeView } = activeViewFixture();
    const invalidActiveView = { ...activeView };
    delete invalidActiveView.contentDigest;

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView: invalidActiveView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_content_digest_missing"]);
  });

  it("blocks active views generated before their dataset transaction commits", () => {
    const { transaction, rowEvents, activeView } = activeViewFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T01:01:00.000Z",
      transaction,
      rowEvents,
      activeView: {
        ...activeView,
        generatedAt: "2026-06-23T00:59:59.000Z"
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_generated_before_transaction"]);
  });
});
