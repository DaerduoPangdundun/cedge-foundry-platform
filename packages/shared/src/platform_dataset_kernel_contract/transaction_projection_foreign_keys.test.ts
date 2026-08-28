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

function foreignKeyFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-foreign-key",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T05:00:00.000Z",
    createdAt: "2026-06-23T04:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-foreign-key-file-1",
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
    generatedAt: "2026-06-23T05:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection foreign keys", () => {
  it("blocks active views without a transaction foreign key", () => {
    const { transaction, rowEvents, activeView } = foreignKeyFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T05:01:00.000Z",
      transaction,
      rowEvents,
      activeView: { ...activeView, transactionId: "" }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_transaction_id_missing"]);
  });

  it("blocks row events without a transaction foreign key", () => {
    const { transaction, rowEvents, activeView } = foreignKeyFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T05:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], transactionId: "" }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_transaction_id_missing:evt-foreign-key-file-1"]);
  });
});
