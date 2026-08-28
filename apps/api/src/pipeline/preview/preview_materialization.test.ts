import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { buildPipelinePreview } from "./preview.js";
import {
  dataConnectionService,
  mirroredRow,
  mirrorDatasetPersistence
} from "../core/service_test_support.js";

const scope = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

describe("pipeline mirror materialization", () => {
  it("pages through every active mirror row while keeping interactive preview sampled", async () => {
    const rows = Array.from({ length: 1_005 }, (_, index) => mirroredRow({
      rowId: `row-${String(index).padStart(4, "0")}`,
      sourcePrimaryKey: `orders:orders-sync:${index}`,
      payload: { "Order ID": `order-${index}`, Amount: index }
    }));
    const mirrorDataset = mirrorDatasetPersistence(rows);

    const preview = await buildPipelinePreview(
      dataConnectionService(),
      { nodeKind: "output", target: "orders_output", limit: 20 },
      scope,
      undefined,
      { mirrorDataset, namespace: "test" }
    );
    const materialized = await buildPipelinePreview(
      dataConnectionService(),
      { nodeKind: "output", target: "orders_output", limit: 20 },
      scope,
      undefined,
      { mirrorDataset, namespace: "test", purpose: "materialization" }
    );

    assert.equal(preview.rows.length, 20);
    assert.equal(materialized.rowCount, 1_005);
    assert.equal(materialized.rows.length, 1_005);
    assert.deepEqual(materialized.rows.at(-1)?.slice(0, 2), ["order-1004", "1004"]);
  });

  it("fails closed when persistence repeats a materialization cursor", async () => {
    const row = mirroredRow();
    const repeatedCursor = { updatedAt: row.updatedAt, rowId: row.rowId };
    const mirrorDataset: DataConnectionMirrorDatasetPersistence = {
      listRows: async () => [row],
      listRowsPage: async () => ({
        rows: [row],
        limit: 1_000,
        nextCursor: repeatedCursor
      }),
      listRowEvents: async () => []
    };

    await assert.rejects(
      buildPipelinePreview(
        dataConnectionService(),
        { nodeKind: "output", target: "orders_output", limit: 20 },
        scope,
        undefined,
        { mirrorDataset, namespace: "test", purpose: "materialization" }
      ),
      /cursor did not advance/
    );
  });
});
