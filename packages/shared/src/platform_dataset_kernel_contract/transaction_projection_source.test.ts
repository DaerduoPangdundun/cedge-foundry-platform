import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelActiveViewFromProjectResourceFiles,
  platformDatasetKernelLineageFromDataset,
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

describe("platform dataset kernel transaction projection source identity", () => {
  it("blocks transactions without a source provider", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-source-provider",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-23T04:00:00.000Z",
        createdAt: "2026-06-23T03:59:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      source: {
        provider: "" as never,
        sourceId: "project-resource:demo:parts",
        sourceSystem: "project_resource_files",
        runId: "tx-source-provider"
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-source-provider-file-1",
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

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [rowEvents[0].source],
        evidence: ["lineage:transaction-source-provider"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_source_provider_missing"]);
  });

  it("blocks transactions without a source system", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-source-system",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:07:00.000Z",
        createdAt: "2026-06-22T02:06:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      source: {
        provider: "project_resource_files" as const,
        sourceId: "project-resource:demo:parts",
        runId: "tx-source-system"
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-source-system-file-1",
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
    assert.deepEqual(plan.blockers, ["transaction_source_system_missing"]);
  });

  it("blocks transactions without a source run id", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-source-run-id",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:08:00.000Z",
        createdAt: "2026-06-22T02:07:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      source: {
        provider: "project_resource_files" as const,
        sourceId: "project-resource:demo:parts",
        sourceSystem: "project_resource_files"
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-source-run-id-file-1",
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
      generatedAt: "2026-06-22T02:09:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:09:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["transaction_source_run_id_missing"]);
  });

  it("blocks row events without a source provider", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-source-provider",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-23T04:02:00.000Z",
      createdAt: "2026-06-23T04:01:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      {
        ...projectResourceFileRowEvent({
          eventId: "evt-row-source-provider-file-1",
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
        }),
        source: {
          provider: "" as never,
          sourceId: "file-1",
          sourceSystem: "project_resource_files",
          runId: transaction.transactionId
        }
      }
    ];
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-23T04:03:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T04:03:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source],
        evidence: ["lineage:row-source-provider"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_source_provider_missing:evt-row-source-provider-file-1"]);
  });

  it("blocks row events without a source system", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-source-system",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:09:00.000Z",
      createdAt: "2026-06-22T02:08:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-source-system-file-1",
        rowId: "file-1",
        dataset: transaction.dataset,
        operation: "upsert",
        transactionId: transaction.transactionId,
        payload: { fileId: "file-1", fileName: "parts.csv" },
        committedAt: transaction.committedAt,
        diagnostics: [],
        source: {
          sourceId: "file-1",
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
    assert.deepEqual(plan.blockers, [
      "row_event_source_system_missing:evt-row-source-system-file-1"
    ]);
  });

  it("blocks row events without a source run id", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-source-run-id",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:10:00.000Z",
      createdAt: "2026-06-22T02:09:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-source-run-id-file-1",
        rowId: "file-1",
        dataset: transaction.dataset,
        operation: "upsert",
        transactionId: transaction.transactionId,
        payload: { fileId: "file-1", fileName: "parts.csv" },
        committedAt: transaction.committedAt,
        diagnostics: [],
        source: {
          sourceId: "file-1",
          sourceSystem: "project_resource_files"
        }
      })
    ];
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:11:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:11:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_source_run_id_missing:evt-row-source-run-id-file-1"
    ]);
  });

  it("blocks row events without a source primary key", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-row-source-primary-key",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:11:00.000Z",
      createdAt: "2026-06-22T02:10:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-row-source-primary-key-file-1",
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
    delete rowEvents[0].sourcePrimaryKey;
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
    assert.deepEqual(plan.blockers, ["row_event_source_primary_key_missing:evt-row-source-primary-key-file-1"]);
  });

  it("blocks source refs with blank optional composite key segments", () => {
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-source-optional-key",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:12:00.000Z",
        createdAt: "2026-06-22T02:11:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      source: {
        provider: "project_resource_files" as const,
        sourceId: "project-resource:demo:parts",
        sourceSystem: "project_resource_files",
        sourceInstanceId: " ",
        mirrorId: "",
        runId: "tx-source-optional-key"
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-source-optional-key-file-1",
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
          sourceInstanceId: "",
          mirrorId: " ",
          runId: transaction.transactionId
        }
      })
    ];
    const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
      generatedAt: "2026-06-22T02:13:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:13:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_source_instance_id_invalid",
      "transaction_source_mirror_id_invalid",
      "row_event_source_instance_id_invalid:evt-source-optional-key-file-1",
      "row_event_source_mirror_id_invalid:evt-source-optional-key-file-1",
      "lineage_upstream_source_instance_id_invalid:1",
      "lineage_upstream_mirror_id_invalid:1"
    ]);
  });

  it("blocks duplicate source primary keys inside one transaction", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-source-primary-key-duplicate",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:13:00.000Z",
      createdAt: "2026-06-22T02:12:00.000Z",
      createdBy: "operator",
      fileCount: 2
    });
    const rowEvents = ["file-1", "file-2"].map((rowId) =>
      projectResourceFileRowEvent({
        eventId: `evt-source-primary-key-duplicate-${rowId}`,
        rowId,
        dataset: transaction.dataset,
        operation: "upsert",
        transactionId: transaction.transactionId,
        sourcePrimaryKey: "source-record-1",
        payload: { fileId: rowId, fileName: `${rowId}.csv` },
        committedAt: transaction.committedAt,
        diagnostics: [],
        source: {
          sourceId: "source-table-1",
          sourceSystem: "project_resource_files",
          runId: transaction.transactionId
        }
      })
    );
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
    assert.deepEqual(plan.blockers, ["row_event_source_primary_key_duplicate:source-record-1"]);
  });
});
