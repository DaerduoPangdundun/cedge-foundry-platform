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

function rowEventsFixture() {
  const transaction = platformDatasetKernelTransactionFromProjectResourceFile({
    projectId: "demo",
    resourceId: "parts",
    transactionId: "tx-row-events",
    transactionType: "SNAPSHOT",
    status: "committed",
    committedAt: "2026-06-23T08:00:00.000Z",
    createdAt: "2026-06-23T07:59:00.000Z",
    createdBy: "operator",
    fileCount: 2
  });
  const rowEvents = ["file-1", "file-2"].map((rowId) =>
    projectResourceFileRowEvent({
      eventId: `evt-row-events-${rowId}`,
      rowId,
      dataset: transaction.dataset,
      operation: "upsert",
      transactionId: transaction.transactionId,
      payload: { fileId: rowId, fileName: `${rowId}.csv` },
      committedAt: transaction.committedAt,
      diagnostics: [],
      source: { sourceId: rowId, sourceSystem: "project_resource_files", runId: transaction.transactionId }
    })
  );
  const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
    generatedAt: "2026-06-23T08:01:00.000Z",
    projectId: "demo",
    resourceId: "parts",
    transactionId: transaction.transactionId,
    transactionCommittedAt: transaction.committedAt
  });

  return { transaction, rowEvents, activeView };
}

describe("platform dataset kernel transaction projection row events", () => {
  it("blocks row events without a content digest", () => {
    const { transaction, rowEvents, activeView } = rowEventsFixture();
    const invalidRowEvents = rowEvents.map((rowEvent) => ({ ...rowEvent }));
    delete invalidRowEvents[0].contentDigest;

    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T08:01:00.000Z",
      transaction,
      rowEvents: invalidRowEvents,
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_content_digest_missing:evt-row-events-file-1"]);
  });

  it("blocks duplicate row event ids inside one transaction", () => {
    const { transaction, rowEvents, activeView } = rowEventsFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T08:01:00.000Z",
      transaction,
      rowEvents: rowEvents.map((rowEvent) => ({ ...rowEvent, eventId: "evt-duplicate-row-event" })),
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_duplicate:evt-duplicate-row-event"]);
  });

  it("blocks duplicate row ids inside one transaction", () => {
    const { transaction, rowEvents, activeView } = rowEventsFixture();
    const plan = platformDatasetKernelTransactionProjectionPlan({
      provider: "project_resource_files",
      generatedAt: "2026-06-23T08:01:00.000Z",
      transaction,
      rowEvents: rowEvents.map((rowEvent) => ({ ...rowEvent, rowId: "file-1" })),
      activeView
    });

    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["row_event_row_duplicate:file-1"]);
  });
});
