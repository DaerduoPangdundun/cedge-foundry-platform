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

function payloadFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-payload",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T07:00:00.000Z",
    createdAt: "2026-06-23T06:59:00.000Z",
    createdBy: "operator",
    fileCount: 1
  });
  const rowEvents = [
    projectResourceFileRowEvent({
      eventId: "evt-payload-file-1",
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

describe("platform dataset kernel transaction projection row payloads", () => {
  it("blocks row events without a record payload", () => {
    const { transaction, rowEvents, activeView } = payloadFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction,
      rowEvents: [{ ...rowEvents[0], payload: [] as never }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_payload_invalid:evt-payload-file-1"]);
  });

  it("blocks row events with blank optional search text", () => {
    const { transaction, rowEvents, activeView } = payloadFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        searchText: " "
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_search_text_invalid:evt-payload-file-1"]);
  });

  it("blocks row events with malformed diagnostics", () => {
    const { transaction, rowEvents, activeView } = payloadFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T07:01:00.000Z",
      transaction,
      rowEvents: [{
        ...rowEvents[0],
        diagnostics: ["valid", " ", 7] as never
      }],
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, [
      "row_event_diagnostic_invalid:evt-payload-file-1:1",
      "row_event_diagnostic_invalid:evt-payload-file-1:2"
    ]);
  });
});
