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

describe("platform dataset kernel transaction projection metrics", () => {
  it("blocks transactions without a row-count metric", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-row-count-metric",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:05:00.000Z",
        createdAt: "2026-06-22T02:04:00.000Z",
        createdBy: "operator",
        fileCount: 1
      })
    };
    delete transaction.metrics;
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-count-metric-file-1",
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
      generatedAt: "2026-06-22T02:06:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:06:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_row_count_missing"]);
  });

  it("blocks transactions whose row-count metric does not match row events", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-count-mismatch",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:07:00.000Z",
      createdAt: "2026-06-22T02:06:00.000Z",
      createdBy: "operator",
      fileCount: 2
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-count-mismatch-file-1",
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
      generatedAt: "2026-06-22T02:08:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:08:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_row_count_mismatch"]);
  });

  it("blocks transactions whose row-count metric is not a non-negative integer", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-row-count-invalid",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:09:00.000Z",
        createdAt: "2026-06-22T02:08:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      metrics: { rowCount: -1, fileCount: 1 }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-count-invalid-file-1",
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
      generatedAt: "2026-06-22T02:10:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:10:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_row_count_invalid"]);
  });

  it("blocks transactions whose file-count metric is not a non-negative integer", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-file-count-invalid",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:11:00.000Z",
        createdAt: "2026-06-22T02:10:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      metrics: { rowCount: 1, fileCount: -1 }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-file-count-invalid-file-1",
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
      generatedAt: "2026-06-22T02:12:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:12:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_file_count_invalid"]);
  });

  it("blocks transactions whose byte-count metric is not a non-negative integer", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-byte-count-invalid",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:13:00.000Z",
        createdAt: "2026-06-22T02:12:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      metrics: { rowCount: 1, fileCount: 1, byteCount: 1.5 }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-byte-count-invalid-file-1",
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
      generatedAt: "2026-06-22T02:14:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:14:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_byte_count_invalid"]);
  });

  it("blocks active views whose row count is not a non-negative integer", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-active-view-row-count-invalid",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:11:00.000Z",
      createdAt: "2026-06-22T02:10:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-active-view-row-count-invalid-file-1",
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
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:12:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      rowCount: 1.5
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:12:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_row_count_invalid"]);
  });

  it("blocks active views whose file count is not a non-negative integer", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-active-view-file-count-invalid",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:15:00.000Z",
      createdAt: "2026-06-22T02:14:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-active-view-file-count-invalid-file-1",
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
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:16:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      fileCount: -1
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:16:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["active_view_file_count_invalid"]);
  });
});
