import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresPlatformDatasetKernelProjectionHeadPersistence } from "../domains/platform_persistence_postgres_dataset_kernel.js";

describe("Postgres Dataset Kernel projection heads", () => {
  it("reads one dataset head directly for online projection proof", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (!sql.includes("and dataset_id = $4")) return { rows: [], rowCount: 0 };
        return { rows: [{
          transaction_seq: "84",
          ledger_transaction_id: "ledger-84",
          dataset: { datasetId: "object-index" },
          dataset_id: "object-index",
          provider: "object_index",
          dataset_transaction_id: "snapshot-84",
          row_event_count: "370973",
          projection_status: "ready",
          created_at: "2026-07-23T00:00:00.000Z",
          created_by: "object-index-worker"
        }], rowCount: 1 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformDatasetKernelProjectionHeadPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const head = await persistence.getLatest({
      namespace: "foundry-platform",
      organizationId: "platform",
      spaceId: "platform-default",
      datasetId: "object-index"
    });

    const read = queries.find((query) => query.sql.includes("and dataset_id = $4"));
    assert.deepEqual(read?.params, ["platform", "platform-default", "foundry-platform", "object-index"]);
    assert.match(read?.sql ?? "", /from platform_dataset_kernel_projection_heads/);
    assert.doesNotMatch(read?.sql ?? "", /payload #>>/);
    assert.doesNotMatch(read?.sql ?? "", /from platform_transactions/);
    assert.doesNotMatch(read?.sql ?? "", /platform_dataset_kernel_primitives/);
    assert.equal(head?.datasetTransactionId, "snapshot-84");
    assert.equal(head?.rowEventCount, 370_973);
  });

  it("selects one lightweight latest head per dataset with a keyset cursor", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (!sql.includes("from platform_dataset_kernel_projection_heads")) return { rows: [], rowCount: 0 };
        return {
          rows: [{
            transaction_seq: "42",
            ledger_transaction_id: "ledger-42",
            dataset: { datasetId: "dataset-42", projectId: "project-1" },
            dataset_id: "dataset-42",
            provider: "global_search",
            dataset_transaction_id: "transaction-42",
            row_event_count: "7",
            projection_status: "ready",
            created_at: "2026-07-15T12:00:00.000Z",
            created_by: "tester"
          }],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformDatasetKernelProjectionHeadPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const page = await persistence.listLatestPage({
      namespace: "foundry",
      organizationId: "platform",
      spaceId: "platform-default",
      cursorDatasetId: "dataset-41",
      limit: 1
    });

    const read = queries.find((query) => query.sql.includes("from platform_dataset_kernel_projection_heads"));
    assert.match(read?.sql ?? "", /and dataset_id > \$4/);
    assert.match(read?.sql ?? "", /order by dataset_id asc/);
    assert.doesNotMatch(read?.sql ?? "", /distinct on/);
    assert.doesNotMatch(read?.sql ?? "", /from platform_transactions/);
    assert.doesNotMatch(read?.sql ?? "", /,\s*from\b/i);
    assert.doesNotMatch(read?.sql ?? "", /select\s+payload[,\s]/);
    assert.deepEqual(read?.params, ["platform", "platform-default", "foundry", "dataset-41", 1]);
    assert.equal(page.items[0]?.datasetTransactionId, "transaction-42");
    assert.equal(page.items[0]?.transactionSeq, 42);
    assert.equal(page.nextCursor, "dataset-42");
  });

  it("reads runtime inventory metadata without returning primitive payload bodies", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_record_summary")) {
          return {
            rows: [{
              record_type: "platform_storage_kernel.primitive.row_event",
              records: "370973"
            }],
            rowCount: 1
          };
        }
        if (sql.includes("from platform_dataset_kernel_primitives")) {
          return {
            rows: [{
              record_id: "active-view-1",
              dataset_id: "dataset-1",
              view_id: "object-index:active-view",
              transaction_id: "transaction-1",
              row_count: "370973",
              updated_at: "2026-07-23T00:00:00.000Z"
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformDatasetKernelProjectionHeadPersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const query = {
      namespace: "foundry-platform",
      organizationId: "platform",
      spaceId: "platform-default",
      limit: 20
    };
    const [counts, activeViews] = await Promise.all([
      persistence.readPrimitiveCounts(query),
      persistence.listActiveViewInventory(query)
    ]);

    assert.equal(counts.row_event, 370_973);
    assert.equal(counts.active_view, 0);
    assert.equal(activeViews[0]?.viewId, "object-index:active-view");
    assert.equal(activeViews[0]?.rowCount, 370_973);
    const activeViewSql = queries.find((item) => item.sql.includes("from platform_dataset_kernel_primitives"))?.sql ?? "";
    assert.match(activeViewSql, /payload ->> 'viewId'/);
    assert.doesNotMatch(activeViewSql, /select\s+[\s\S]*\bpayload\s*,/i);
    assert.match(queries.find((item) => item.sql.includes("from platform_record_summary"))?.sql ?? "", /record_type = any/);
  });
});
