import assert from "node:assert/strict";
import test from "node:test";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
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

function event(payload: Record<string, unknown>): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "event-new",
    rowId: "row-new",
    mirrorId: "source-mirror:project-1:dataset:orders-output:orders-source:orders-sync",
    runId: "run-new",
    projectId: "project-1",
    resourceId: "orders-output",
    resourceType: "dataset",
    sourceId: "orders-source",
    sourcePrimaryKey: "orders:orders-sync:new",
    operation: "upsert",
    targetDatasetId: "orders_output",
    targetObjectTypeId: "orders_output",
    contentDigest: "content-new",
    payload,
    committedAt: "2026-08-01T00:02:00.000Z",
    ingestedAt: "2026-08-01T00:02:01.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "Orders" }
  };
}

test("incremental materialization returns only eligible mirror row events", async () => {
  const preview = await buildPipelinePreview(
    dataConnectionService(),
    { nodeKind: "output", target: "orders_output", syncId: "orders-sync", syncReadMode: "incremental", limit: 20 },
    scope,
    undefined,
    {
      mirrorDataset: mirrorDatasetPersistence([mirroredRow()]),
      incrementalEventsBySyncId: new Map([["orders-sync", [event({ "Order ID": "order-new", Amount: 125 })]]]),
      namespace: "test",
      purpose: "materialization"
    }
  );
  assert.equal(preview.rowCount, 1);
  assert.deepEqual(preview.rows[0]?.slice(0, 2), ["order-new", "125"]);
  assert.ok(preview.provenance.diagnostics.includes("Materialized 1 incremental mirror row events."));
});

test("an empty incremental window keeps the active schema but materializes zero rows", async () => {
  const preview = await buildPipelinePreview(
    dataConnectionService(),
    { nodeKind: "output", target: "orders_output", syncId: "orders-sync", syncReadMode: "incremental", limit: 20 },
    scope,
    undefined,
    {
      mirrorDataset: mirrorDatasetPersistence([mirroredRow()]),
      incrementalEventsBySyncId: new Map([["orders-sync", []]]),
      namespace: "test",
      purpose: "materialization"
    }
  );
  assert.equal(preview.ok, true);
  assert.equal(preview.rowCount, 0);
  assert.equal(preview.rows.length, 0);
  assert.ok(preview.columns.length > 0);
});
