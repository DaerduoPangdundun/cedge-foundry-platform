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

function lineageFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-lineage-source-system",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T02:00:00.000Z",
    createdAt: "2026-06-23T01:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-lineage-source-system-file-1",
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
    generatedAt: "2026-06-23T02:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection lineage source identity", () => {
  it("blocks projection plans that do not close the lineage downstream loop", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["project-resource-file:file-1"]
        }),
        downstream: []
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["lineage_downstream_missing"]);
  });

  it("blocks projection plans with incomplete lineage evidence", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [],
          evidence: []
        }),
        upstream: [],
        evidence: []
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_missing",
      "lineage_evidence_missing"
    ]);
  });

  it("blocks projection plans whose lineage misses the transaction source", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [rowEvents[0].source],
        evidence: ["file-1"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["lineage_upstream_transaction_source_missing"]);
  });

  it("keeps row-event sources normalized on row lineage instead of duplicating them in projection lineage", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, {
            provider: "project_resource_files",
            sourceId: "other-file",
            sourceSystem: "project_resource_files",
            runId: transaction.transactionId
          }],
          evidence: ["project-resource-file:other-file"]
        })
      }
    });

    assert.equal(plan.status, "ready");
    assert.deepEqual(plan.blockers, []);
  });

  it("blocks malformed lineage relation objects", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: "not-lineage" as never
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["lineage_invalid"]);
  });

  it("blocks lineage contracts without valid primitive identity", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:primitive-identity"]
        }),
        tableId: "platform_storage_kernel.primitive.row_event" as never,
        recordId: ""
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "lineage_record_id_missing"
    ]);
  });

  it("blocks governed primitives whose lineage has invalid primitive identity", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();
    const transactionLineage = {
      ...platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source],
        evidence: ["lineage:transaction"]
      }),
      tableId: "platform_storage_kernel.primitive.row_event" as never,
      recordId: ""
    };
    const rowEventLineage = {
      ...platformDatasetKernelLineageFromDataset({
        dataset: rowEvents[0].dataset,
        upstream: [rowEvents[0].source],
        evidence: ["lineage:row-event"]
      }),
      tableId: "platform_storage_kernel.primitive.active_view" as never,
      recordId: ""
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction: {
        ...transaction,
        lineage: transactionLineage
      },
      rowEvents: [{
        ...rowEvents[0],
        lineage: rowEventLineage
      }],
      activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "lineage_transaction_record_id_missing",
      "lineage_row_event_table_id_invalid:evt-lineage-source-system-file-1:platform_storage_kernel.primitive.active_view",
      "lineage_row_event_record_id_missing:evt-lineage-source-system-file-1"
    ]);
  });

  it("blocks governed lineage attachments without relation shape", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction: {
        ...transaction,
        lineage: "not-transaction-lineage" as never
      },
      rowEvents: [{
        ...rowEvents[0],
        lineage: "not-row-lineage" as never
      }],
      activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_invalid",
      "lineage_row_event_invalid:evt-lineage-source-system-file-1"
    ]);
  });

  it("blocks lineage refs without stable source and dataset identity", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:ref-identity"]
        }),
        upstream: [
          transaction.source,
          {
            provider: "project_resource_files",
            sourceId: "",
            sourceSystem: "",
            runId: ""
          },
          rowEvents[0].source
        ],
        downstream: [
          transaction.dataset,
          { ...transaction.dataset, datasetId: "" }
        ]
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_source_id_missing:1",
      "lineage_upstream_source_system_missing:1",
      "lineage_upstream_run_id_missing:1",
      "lineage_downstream_dataset_id_missing:1"
    ]);
  });

  it("blocks lineage downstream refs with blank optional composite-key segments", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:optional-dataset-keys"]
        }),
        downstream: [
          transaction.dataset,
          {
            datasetId: "lineage-dataset",
            projectId: " ",
            resourceId: "",
            resourceType: " ",
            objectTypeId: ""
          }
        ]
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_downstream_project_id_invalid:1",
      "lineage_downstream_resource_id_invalid:1",
      "lineage_downstream_resource_type_invalid:1",
      "lineage_downstream_object_type_id_invalid:1"
    ]);
  });

  it("blocks lineage refs without array-shaped ref collections", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:ref-shape"]
        }),
        upstream: "not-upstream-refs" as never,
        downstream: "not-downstream-refs" as never
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_invalid",
      "lineage_downstream_invalid"
    ]);
  });

  it("blocks duplicate lineage refs inside one contract", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:duplicate-ref"]
        }),
        upstream: [transaction.source, rowEvents[0].source, rowEvents[0].source],
        downstream: [transaction.dataset, transaction.dataset]
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_duplicate:2",
      "lineage_downstream_duplicate:1"
    ]);
  });

  it("blocks lineage contracts with blank or duplicate evidence", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, rowEvents[0].source],
          evidence: ["lineage:evidence", "lineage:other"]
        }),
        evidence: ["lineage:evidence", "", "lineage:evidence"]
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_evidence_blank:1",
      "lineage_evidence_duplicate:2"
    ]);
  });

  it("blocks lineage contracts with malformed evidence collections", () => {
    const fixture = lineageFixture();
    const transaction = {
      ...fixture.transaction,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: fixture.transaction.dataset,
          upstream: [fixture.transaction.source],
          evidence: ["lineage:transaction"]
        }),
        evidence: ["lineage:transaction", 7] as never
      }
    };
    const rowEvents = fixture.rowEvents.map((event) => ({
      ...event,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: event.dataset,
          upstream: [event.source],
          evidence: ["lineage:row-event"]
        }),
        evidence: ["lineage:row-event", {}] as never
      }
    }));
    const lineage = {
      ...platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      }),
      evidence: "lineage:plan" as never
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView: fixture.activeView,
      lineage
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_evidence_blank:1",
      "lineage_row_event_evidence_blank:evt-lineage-source-system-file-1:1",
      "lineage_evidence_missing"
    ]);
  });

  it("blocks governed lineage with blank or duplicate evidence", () => {
    const fixture = lineageFixture();
    const transaction = {
      ...fixture.transaction,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: fixture.transaction.dataset,
        upstream: [fixture.transaction.source],
        evidence: ["lineage:transaction", "lineage:other"]
      })
    };
    transaction.lineage.evidence = ["lineage:transaction", " ", "lineage:transaction"];
    const rowEvents = fixture.rowEvents.map((event) => ({
      ...event,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: event.dataset,
        upstream: [event.source],
        evidence: ["lineage:row-event", "lineage:other"]
      })
    }));
    rowEvents[0].lineage.evidence = ["lineage:row-event", "", "lineage:row-event"];

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView: fixture.activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_evidence_blank:1",
      "lineage_transaction_evidence_duplicate:2",
      "lineage_row_event_evidence_blank:evt-lineage-source-system-file-1:1",
      "lineage_row_event_evidence_duplicate:evt-lineage-source-system-file-1:2"
    ]);
  });

  it("blocks governed lineage refs that do not form stable source and dataset keys", () => {
    const fixture = lineageFixture();
    const transaction = {
      ...fixture.transaction,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: fixture.transaction.dataset,
          upstream: [fixture.transaction.source],
          evidence: ["lineage:transaction"]
        }),
        upstream: [
          {
            provider: "project_resource_files" as const,
            sourceId: fixture.transaction.source.sourceId,
            runId: fixture.transaction.transactionId
          },
          {
            provider: "project_resource_files" as const,
            sourceId: fixture.transaction.source.sourceId,
            runId: fixture.transaction.transactionId
          }
        ],
        downstream: [{ ...fixture.transaction.dataset, datasetId: "" }]
      }
    };
    const rowEvents = fixture.rowEvents.map((event) => ({
      ...event,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: event.dataset,
          upstream: [event.source],
          evidence: ["lineage:row-event"]
        }),
        upstream: [
          {
            provider: "project_resource_files" as const,
            sourceId: event.source.sourceId,
            runId: fixture.transaction.transactionId
          },
          {
            provider: "project_resource_files" as const,
            sourceId: event.source.sourceId,
            runId: fixture.transaction.transactionId
          }
        ],
        downstream: [{ ...event.dataset, datasetId: "" }]
      }
    }));

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView: fixture.activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_upstream_source_system_missing:0",
      "lineage_transaction_upstream_source_system_missing:1",
      "lineage_transaction_downstream_dataset_id_missing:0",
      "lineage_transaction_upstream_duplicate:1",
      "lineage_transaction_downstream_missing",
      "lineage_transaction_upstream_source_missing",
      "lineage_row_event_upstream_source_system_missing:evt-lineage-source-system-file-1:0",
      "lineage_row_event_upstream_source_system_missing:evt-lineage-source-system-file-1:1",
      "lineage_row_event_downstream_dataset_id_missing:evt-lineage-source-system-file-1:0",
      "lineage_row_event_upstream_duplicate:evt-lineage-source-system-file-1:1",
      "lineage_row_event_downstream_missing:evt-lineage-source-system-file-1",
      "lineage_row_event_upstream_source_missing:evt-lineage-source-system-file-1"
    ]);
  });

  it("blocks governed lineage refs without array-shaped ref collections", () => {
    const fixture = lineageFixture();
    const transaction = {
      ...fixture.transaction,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: fixture.transaction.dataset,
          upstream: [fixture.transaction.source],
          evidence: ["lineage:transaction"]
        }),
        upstream: "not-transaction-upstream" as never,
        downstream: "not-transaction-downstream" as never
      }
    };
    const rowEvents = fixture.rowEvents.map((event) => ({
      ...event,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: event.dataset,
          upstream: [event.source],
          evidence: ["lineage:row-event"]
        }),
        upstream: "not-row-upstream" as never,
        downstream: "not-row-downstream" as never
      }
    }));

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView: fixture.activeView,
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: transaction.dataset,
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:plan"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_transaction_upstream_invalid",
      "lineage_transaction_downstream_invalid",
      "lineage_row_event_upstream_invalid:evt-lineage-source-system-file-1",
      "lineage_row_event_downstream_invalid:evt-lineage-source-system-file-1"
    ]);
  });

  it("blocks transaction lineage upstream without the source system", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [{
            provider: "project_resource_files",
            sourceId: transaction.source.sourceId,
            runId: transaction.transactionId
          }, rowEvents[0].source],
          evidence: ["lineage:source-system"]
        })
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_source_system_missing:0",
      "lineage_upstream_transaction_source_missing"
    ]);
  });

  it("blocks row-event lineage upstream without the source system", () => {
    const { transaction, rowEvents, activeView } = lineageFixture();

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T02:01:00.000Z",
      transaction,
      rowEvents,
      activeView,
      lineage: {
        ...platformDatasetKernelLineageFromDataset({
          dataset: transaction.dataset,
          upstream: [transaction.source, {
            provider: "project_resource_files",
            sourceId: rowEvents[0].source.sourceId,
            runId: transaction.transactionId
          }],
          evidence: ["lineage:source-system"]
        })
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "lineage_upstream_source_system_missing:1"
    ]);
  });
});
