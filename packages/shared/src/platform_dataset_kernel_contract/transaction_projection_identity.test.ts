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

function identityFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-identity",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T03:00:00.000Z",
    createdAt: "2026-06-23T02:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-identity-file-1",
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
    generatedAt: "2026-06-23T03:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection identity", () => {
  it("blocks projection plans without a provider identity", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: " " as never,
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["projection_provider_missing"]);
  });

  it("blocks projection plans with an unknown provider", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "unregistered_provider" as never,
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["projection_provider_invalid:unregistered_provider"]);
  });

  it("blocks transactions without valid primitive identity", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction: {
        ...transaction,
        kernelVersion: "legacy" as typeof transaction.kernelVersion,
        tableId: "platform_storage_kernel.primitive.row_event" as typeof transaction.tableId,
        recordId: ""
      },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_kernel_version_invalid:legacy",
      "transaction_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "transaction_record_id_missing"
    ]);
  });

  it("blocks transactions without primary identity fields", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction: {
        ...transaction,
        transactionId: "",
        dataset: { ...transaction.dataset, datasetId: "" },
        source: { ...transaction.source, sourceId: "" }
      },
      rowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_id_missing",
      "transaction_dataset_id_missing",
      "transaction_source_id_missing",
      "active_view_dataset_mismatch",
      "row_event_dataset_mismatch:evt-identity-file-1",
      "lineage_upstream_source_id_missing:1",
      "lineage_downstream_dataset_id_missing:1"
    ]);
  });

  it("blocks row events without valid primitive identity", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        kernelVersion: "legacy" as never,
        tableId: "platform_storage_kernel.primitive.dataset_transaction" as never,
        recordId: ""
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_kernel_version_invalid:evt-identity-file-1:legacy",
      "row_event_table_id_invalid:evt-identity-file-1:platform_storage_kernel.primitive.dataset_transaction",
      "row_event_record_id_missing:evt-identity-file-1"
    ]);
  });

  it("blocks row events without primary identity fields", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        eventId: "",
        rowId: "",
        sourcePrimaryKey: "source-file-1",
        source: { ...rowEvents[0].source, sourceId: "" },
        dataset: { ...rowEvents[0].dataset, datasetId: "" }
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_id_missing",
      "row_event_row_id_missing:<missing-event-id>",
      "row_event_source_id_missing:<missing-event-id>",
      "row_event_dataset_id_missing:<missing-event-id>",
      "row_event_dataset_mismatch:<missing-event-id>"
    ]);
  });

  it("blocks row events with blank primary identity strings", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        eventId: " ",
        rowId: " ",
        transactionId: " ",
        sourcePrimaryKey: " ",
        contentDigest: " ",
        source: { ...rowEvents[0].source, sourceId: " " },
        dataset: { ...rowEvents[0].dataset, datasetId: " " }
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_id_missing",
      "row_event_row_id_missing:<missing-event-id>",
      "row_event_source_id_missing:<missing-event-id>",
      "row_event_source_primary_key_missing:<missing-event-id>",
      "row_event_dataset_id_missing:<missing-event-id>",
      "row_event_dataset_mismatch:<missing-event-id>",
      "row_event_transaction_id_missing:<missing-event-id>",
      "row_event_content_digest_missing:<missing-event-id>"
    ]);
  });

  it("blocks active views without valid primitive identity", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents,
      activeView: {
        ...activeView,
        tableId: "platform_storage_kernel.primitive.row_event" as typeof activeView.tableId,
        recordId: ""
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "active_view_table_id_invalid:platform_storage_kernel.primitive.row_event",
      "active_view_record_id_missing"
    ]);
  });

  it("blocks active views without a dataset identity", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction,
      rowEvents,
      activeView: {
        ...activeView,
        dataset: { ...activeView.dataset, datasetId: "" }
      }
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "active_view_dataset_mismatch",
      "active_view_dataset_id_missing"
    ]);
  });

  it("blocks dataset refs with blank optional composite-key segments", () => {
    const { transaction, rowEvents, activeView } = identityFixture();
    const dataset = {
      ...transaction.dataset,
      projectId: " ",
      resourceId: "",
      resourceType: " ",
      objectTypeId: ""
    };
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T03:01:00.000Z",
      transaction: {
        ...transaction,
        dataset
      },
      rowEvents: [{
        ...rowEvents[0],
        dataset
      }],
      activeView: {
        ...activeView,
        dataset
      },
      lineage: platformDatasetKernelLineageFromDataset({
        dataset: { datasetId: transaction.dataset.datasetId },
        upstream: [transaction.source, rowEvents[0].source],
        evidence: ["lineage:optional-dataset-keys"]
      })
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "transaction_dataset_project_id_invalid",
      "transaction_dataset_resource_id_invalid",
      "transaction_dataset_resource_type_invalid",
      "transaction_dataset_object_type_id_invalid",
      "active_view_dataset_project_id_invalid",
      "active_view_dataset_resource_id_invalid",
      "active_view_dataset_resource_type_invalid",
      "active_view_dataset_object_type_id_invalid",
      "row_event_dataset_project_id_invalid:evt-identity-file-1",
      "row_event_dataset_resource_id_invalid:evt-identity-file-1",
      "row_event_dataset_resource_type_invalid:evt-identity-file-1",
      "row_event_dataset_object_type_id_invalid:evt-identity-file-1"
    ]);
  });
});
