import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelActiveViewFromProjectResourceFiles,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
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
function projectResourceSchemaGovernance(
  schemaDigest: string,
  evidence: string[],
  overrides: Partial<Parameters<typeof platformDatasetKernelSchemaGovernance>[0]> = {}
) {
  return platformDatasetKernelSchemaGovernance({
    schemaDigest,
    schemaVersion: "project-resource-files.v1",
    fieldFingerprint: "csv:text/csv",
    reviewState: "schema_tracked",
    changeStatus: "unchanged",
    evidence,
    ...overrides
  });
}


describe("platform dataset kernel transaction projection schema governance", () => {
  it("blocks malformed schema-governance relation objects", () => {
    const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
      projectId: "demo",
      resourceId: "parts",
      transactionId: "tx-schema-relation-shape",
      transactionType: "SNAPSHOT",
      status: "committed",
      committedAt: "2026-06-22T02:34:00.000Z",
      createdAt: "2026-06-22T02:33:00.000Z",
      createdBy: "operator",
      fileCount: 1
    });
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-relation-shape-file-1",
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
      generatedAt: "2026-06-22T02:35:00.000Z",
      projectId: "demo",
      resourceId: "parts",
      transactionId: transaction.transactionId,
      transactionCommittedAt: transaction.committedAt
    });

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:35:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: "not-schema-governance" as never
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["schema_governance_invalid"]);
  });

  it("blocks malformed governed schema-governance attachments without mismatch noise", () => {
    const schemaGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-governed-relation-shape",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-governed-relation-shape",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:35:00.000Z",
        createdAt: "2026-06-22T02:34:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: "not-transaction-governance" as never
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-governed-relation-shape-file-1",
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
        },
        schemaGovernance: "not-row-governance" as never
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:36:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: schemaGovernance.schemaDigest
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:36:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_invalid",
      "schema_governance_row_event_invalid:evt-schema-governed-relation-shape-file-1"
    ]);
  });

  it("blocks schema governance without valid primitive identity", () => {
    const planGovernance = {
      ...platformDatasetKernelSchemaGovernance({
        schemaDigest: "schema-primitive-identity",
        schemaVersion: "project-resource-files.v1",
        fieldFingerprint: "csv:text/csv",
        reviewState: "schema_tracked",
        changeStatus: "unchanged",
        evidence: ["schema:plan"]
      }),
      tableId: "platform_storage_kernel.primitive.row_event" as never,
      recordId: ""
    };
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-primitive-identity",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:36:00.000Z",
        createdAt: "2026-06-22T02:35:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-primitive-identity", ["schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-primitive-identity-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-primitive-identity", ["schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:37:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-primitive-identity"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:37:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "schema_governance_record_id_missing"
    ]);
  });

  it("blocks governed primitives whose schema governance has invalid primitive identity", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-governed-primitive-identity",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-governed-primitive-identity",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:38:00.000Z",
        createdAt: "2026-06-22T02:37:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: {
        ...projectResourceSchemaGovernance("schema-governed-primitive-identity", ["schema:transaction"]),
        tableId: "platform_storage_kernel.primitive.row_event" as never,
        recordId: ""
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-governed-primitive-identity-file-1",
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
        },
        schemaGovernance: {
          ...projectResourceSchemaGovernance("schema-governed-primitive-identity", ["schema:row-event"]),
          tableId: "platform_storage_kernel.primitive.active_view" as never,
          recordId: ""
        }
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:39:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-governed-primitive-identity"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:39:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "schema_governance_transaction_record_id_missing",
      "schema_governance_row_event_table_id_invalid:evt-schema-governed-primitive-identity-file-1:platform_storage_kernel.primitive.active_view",
      "schema_governance_row_event_record_id_missing:evt-schema-governed-primitive-identity-file-1"
    ]);
  });

  it("blocks schema governance without stable schema columns", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-column-domain",
      schemaVersion: " ",
      fieldFingerprint: "",
      reviewState: " ",
      changeStatus: "drifted" as never,
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-column-domain",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:38:00.000Z",
        createdAt: "2026-06-22T02:37:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-column-domain", ["schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-column-domain-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-column-domain", ["schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:39:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-column-domain"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:39:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_schema_version_missing",
      "schema_governance_field_fingerprint_missing",
      "schema_governance_review_state_missing",
      "schema_governance_change_status_invalid:drifted"
    ]);
  });

  it("blocks schema governance with blank or duplicate evidence", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-evidence-identity",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan", " ", "schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-evidence-identity",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:40:00.000Z",
        createdAt: "2026-06-22T02:39:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-evidence-identity", ["schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-evidence-identity-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-evidence-identity", ["schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:41:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-evidence-identity"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:41:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_evidence_blank:1",
      "schema_governance_evidence_duplicate:2"
    ]);
  });

  it("blocks schema governance with malformed evidence collections", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-malformed-evidence",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: "schema:plan" as never
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-malformed-evidence",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:41:00.000Z",
        createdAt: "2026-06-22T02:40:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: {
        ...projectResourceSchemaGovernance("schema-malformed-evidence", ["schema:transaction"]),
        evidence: ["schema:transaction", 7] as never
      }
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-malformed-evidence-file-1",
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
        },
        schemaGovernance: {
          ...projectResourceSchemaGovernance("schema-malformed-evidence", ["schema:row-event"]),
          evidence: ["schema:row-event", {}] as never
        }
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:42:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-malformed-evidence"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:42:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_evidence_missing",
      "schema_governance_transaction_evidence_blank:1",
      "schema_governance_row_event_evidence_blank:evt-schema-malformed-evidence-file-1:1"
    ]);
  });

  it("blocks governed schema governance with blank or duplicate evidence", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-governed-evidence",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-governed-evidence",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:42:00.000Z",
        createdAt: "2026-06-22T02:41:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-governed-evidence", ["schema:transaction", " ", "schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-governed-evidence-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-governed-evidence", ["schema:row-event", "", "schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:43:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-governed-evidence"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:43:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_evidence_blank:1",
      "schema_governance_transaction_evidence_duplicate:2",
      "schema_governance_row_event_evidence_blank:evt-schema-governed-evidence-file-1:1",
      "schema_governance_row_event_evidence_duplicate:evt-schema-governed-evidence-file-1:2"
    ]);
  });

  it("blocks governed primitives whose schema governance columns drift", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-governed-column-drift",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-governed-column-drift",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:44:00.000Z",
        createdAt: "2026-06-22T02:43:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-governed-column-drift", ["schema:transaction"], {
        schemaVersion: "project-resource-files.v0",
        fieldFingerprint: "csv:legacy",
        reviewState: "schema_pending",
        changeStatus: "changed"
      })
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-governed-column-drift-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-governed-column-drift", ["schema:row-event"], {
          schemaVersion: "project-resource-files.v2",
          fieldFingerprint: "csv:fileId",
          reviewState: "schema_rejected",
          changeStatus: "first_seen"
        })
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:45:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-governed-column-drift"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:45:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_schema_version_mismatch",
      "schema_governance_transaction_field_fingerprint_mismatch",
      "schema_governance_transaction_review_state_mismatch",
      "schema_governance_transaction_change_status_mismatch",
      "schema_governance_row_event_schema_version_mismatch:evt-schema-governed-column-drift-file-1",
      "schema_governance_row_event_field_fingerprint_mismatch:evt-schema-governed-column-drift-file-1",
      "schema_governance_row_event_review_state_mismatch:evt-schema-governed-column-drift-file-1",
      "schema_governance_row_event_change_status_mismatch:evt-schema-governed-column-drift-file-1"
    ]);
  });

  it("blocks projection plans that do not close the schema-governance loop", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-plan",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:30:00.000Z",
        createdAt: "2026-06-22T02:29:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-transaction", ["schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-row-event", ["schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:31:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-active-view"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:31:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_mismatch",
      "schema_governance_active_view_mismatch",
      "schema_governance_row_event_mismatch:evt-schema-file-1"
    ]);
  });

  it("blocks projection plans whose schema governance has no evidence", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-evidence",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: []
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-evidence",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:35:00.000Z",
        createdAt: "2026-06-22T02:34:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-evidence", ["schema:transaction"])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-evidence-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-evidence", ["schema:row-event"])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:36:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-evidence"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:36:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["schema_governance_evidence_missing"]);
  });

  it("blocks projection plans whose governed primitives have no schema evidence", () => {
    const planGovernance = platformDatasetKernelSchemaGovernance({
      schemaDigest: "schema-primitive-evidence",
      schemaVersion: "project-resource-files.v1",
      fieldFingerprint: "csv:text/csv",
      reviewState: "schema_tracked",
      changeStatus: "unchanged",
      evidence: ["schema:plan"]
    });
    const transaction = {
      ...platformDatasetKernelTransactionFromProjectResourceFile({
        projectId: "demo",
        resourceId: "parts",
        transactionId: "tx-schema-primitive-evidence",
        transactionType: "SNAPSHOT",
        status: "committed",
        committedAt: "2026-06-22T02:37:00.000Z",
        createdAt: "2026-06-22T02:36:00.000Z",
        createdBy: "operator",
        fileCount: 1
      }),
      schemaGovernance: projectResourceSchemaGovernance("schema-primitive-evidence", [])
    };
    const rowEvents = [
      projectResourceFileRowEvent({
        eventId: "evt-schema-primitive-evidence-file-1",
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
        },
        schemaGovernance: projectResourceSchemaGovernance("schema-primitive-evidence", [])
      })
    ];
    const activeView = {
      ...platformDatasetKernelActiveViewFromProjectResourceFiles([], {
        generatedAt: "2026-06-22T02:38:00.000Z",
        projectId: "demo",
        resourceId: "parts",
        transactionId: transaction.transactionId,
        transactionCommittedAt: transaction.committedAt
      }),
      schemaDigest: "schema-primitive-evidence"
    };

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-22T02:38:00.000Z",
      transaction,
      rowEvents,
      activeView,
      schemaGovernance: planGovernance
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "schema_governance_transaction_evidence_missing",
      "schema_governance_row_event_evidence_missing:evt-schema-primitive-evidence-file-1"
    ]);
  });
});
