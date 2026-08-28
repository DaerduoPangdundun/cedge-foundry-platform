import assert from "node:assert/strict";
import test from "node:test";
import { buildPipelinePreview } from "./preview.js";
import { dataConnectionService, mirroredRow, mirrorDatasetPersistence } from "../core/service_test_support.js";

const scope = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline" as const
};

test("percentage input sampling deterministically downsamples previews", async () => {
  const preview = await buildPipelinePreview(dataConnectionService(), {
    nodeKind: "sync",
    syncId: "orders-sync",
    samplingStrategy: "percentage:50"
  }, scope);

  assert.equal(preview.ok, true);
  assert.equal(preview.rowCount, 2);
  assert.deepEqual(preview.rows, [["order-1", "17.25"], ["order-2", "44.50"]]);
  assert.ok(preview.provenance.diagnostics.includes("Sampling strategy: percentage:50."));
});

test("invalid percentage strategies fail closed to the normal preview limit", async () => {
  const preview = await buildPipelinePreview(dataConnectionService(), {
    nodeKind: "sync",
    syncId: "orders-sync",
    samplingStrategy: "percentage:0"
  }, scope);

  assert.equal(preview.ok, true);
  assert.equal(preview.rowCount, 3);
  assert.ok(preview.provenance.diagnostics.some((item) => item.includes("Invalid percentage sampling strategy")));
});

test("materialization ignores preview sampling and keeps the full governed mirror", async () => {
  const preview = await buildPipelinePreview(dataConnectionService(), {
    nodeKind: "sync",
    syncId: "orders-sync",
    samplingStrategy: "percentage:10"
  }, scope, undefined, {
    namespace: "test",
    purpose: "materialization",
    mirrorDataset: mirrorDatasetPersistence([
      mirroredRow(),
      mirroredRow({
        rowId: "mirrored-row-order-102",
        sourcePrimaryKey: "orders:orders-sync:order-102",
        payload: { "Order ID": "order-102", Amount: 125.25 }
      })
    ])
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.rowCount, 2);
  assert.equal(preview.rows.length, 2);
});
