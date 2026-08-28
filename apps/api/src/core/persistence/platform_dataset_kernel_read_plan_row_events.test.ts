import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelGovernedRowEventsViaPlan
} from "./platform_dataset_kernel_read_plan_row_events.js";
import {
  publishPlatformDatasetKernelProjection
} from "./platform_dataset_kernel_projection_writer.js";
import type {
  PlatformPersistenceRecordQuery
} from "./platform_persistence_primitives.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel read plan row events", () => {
  it("pins row-event reads to the transaction proven by the read plan", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-plan-current",
      generatedAt: "2026-06-24T05:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "row-plan-doc",
      id: "row-plan-doc",
      kind: "resource",
      title: "Row plan document",
      context: "Storage kernel",
      text: "Row plan document Storage kernel"
    }], {
      generatedAt: "2026-06-24T05:00:01.000Z"
    });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "read-plan-row-events-test"
    });

    const currentRowEvent = writeProjection.rowEvents[0];
    assert.ok(currentRowEvent);
    await persistence.upsertRecord({
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
      recordId: "global-search-row-plan-stale-row-event",
      payload: {
        ...currentRowEvent,
        recordId: "global-search-row-plan-stale-row-event",
        eventId: "global-search:global-search-row-plan-stale:row-plan-doc",
        rowId: "global-search-row-plan-stale-row",
        transactionId: "global-search-row-plan-stale"
      },
      createdAt: "2026-06-24T05:00:02.000Z",
      updatedAt: "2026-06-24T05:00:02.000Z"
    });

    const recordQueries: PlatformPersistenceRecordQuery[] = [];
    const instrumentedPersistence = {
      ...persistence,
      listRecords: async <T>(query: PlatformPersistenceRecordQuery) => {
        if (query.recordType === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event) {
          recordQueries.push(query);
        }
        return persistence.listRecords<T>(query);
      }
    };

    const read = await listPlatformDatasetKernelGovernedRowEventsViaPlan(
      instrumentedPersistence,
      { datasetId: "global-search" },
      { namespace: "foundry" }
    );

    assert.equal(read.result.read.status, "ready");
    assert.deepEqual(
      read.rowEvents.map((event) => event.transactionId),
      ["global-search-row-plan-current"]
    );
    assert.deepEqual(read.page, {
      limit: 100,
      returned: 1,
      hasMore: false
    });
    assert.ok(recordQueries.length >= 1);
    assert.ok(recordQueries.every((query) =>
      query.payloadTextFilters?.some((filter) =>
        filter.path.length === 1 &&
        filter.path[0] === "transactionId" &&
        filter.equals === "global-search-row-plan-current"
      )
    ));
  });

  it("returns one bounded cursor page instead of accumulating the governed transaction", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-row-plan-paged",
      generatedAt: "2026-06-24T06:00:00.000Z",
      documentCount: 3
    }, Array.from({ length: 3 }, (_, index) => ({
      documentId: `row-plan-paged-doc-${index + 1}`,
      id: `row-plan-paged-doc-${index + 1}`,
      kind: `resource-${index + 1}`,
      title: `Row plan paged document ${index + 1}`,
      context: "Storage kernel",
      text: `Row plan paged document ${index + 1} Storage kernel`
    })), {
      generatedAt: "2026-06-24T06:00:01.000Z"
    });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "read-plan-row-events-page-test"
    });

    const recordQueries: PlatformPersistenceRecordQuery[] = [];
    const instrumentedPersistence = {
      ...persistence,
      listRecords: async <T>(query: PlatformPersistenceRecordQuery) => {
        if (query.recordType === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event) {
          recordQueries.push(query);
        }
        return persistence.listRecords<T>(query);
      }
    };

    const read = await listPlatformDatasetKernelGovernedRowEventsViaPlan(
      instrumentedPersistence,
      { datasetId: "global-search" },
      { namespace: "foundry", limit: 2 }
    );

    assert.equal(read.result.read.status, "ready");
    assert.deepEqual(
      read.rowEvents.map((event) => event.transactionId),
      [
        "global-search-row-plan-paged",
        "global-search-row-plan-paged"
      ]
    );
    assert.equal(read.page.limit, 2);
    assert.equal(read.page.returned, 2);
    assert.equal(read.page.hasMore, true);
    assert.equal(typeof read.page.nextCursor, "string");
    assert.ok(recordQueries.some((query) => query.limit === 2 && !query.cursor));
    assert.ok(recordQueries.some((query) => typeof query.cursor === "string"));

    const next = await listPlatformDatasetKernelGovernedRowEventsViaPlan(
      instrumentedPersistence,
      { datasetId: "global-search" },
      { namespace: "foundry", limit: 2, cursor: read.page.nextCursor }
    );
    assert.equal(next.rowEvents.length, 1);
    assert.equal(next.rowEvents[0]?.transactionId, "global-search-row-plan-paged");
    assert.deepEqual(next.page, {
      limit: 2,
      returned: 1,
      hasMore: false
    });
  });

  it("rejects row-event pages above the hard memory ceiling", async () => {
    const persistence = createMemoryPlatformPersistence();
    await assert.rejects(
      () => listPlatformDatasetKernelGovernedRowEventsViaPlan(
        persistence,
        { datasetId: "global-search" },
        { namespace: "foundry", limit: 501 }
      ),
      /row-event page limit must be <= 500/
    );
  });
});
