import assert from "node:assert/strict";
import test from "node:test";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { buildPipelinePreview } from "../preview/preview.js";
import { executePipelineDeployment } from "./deployment.js";
import {
  dataConnectionService,
  mirroredRow,
  mirrorDatasetPersistence
} from "../core/service_test_support.js";

const scope = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline" as const
};

function incrementalEvent(): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "event-order-new",
    rowId: "mirrored-row-order-new",
    mirrorId: "source-mirror:project-1:dataset:orders-output:orders-source:orders-sync",
    runId: "run-orders-new",
    projectId: "project-1",
    resourceId: "orders-output",
    resourceType: "dataset",
    sourceId: "orders-source",
    sourcePrimaryKey: "orders:orders-sync:order-new",
    operation: "upsert",
    targetDatasetId: "orders_output",
    contentDigest: "content-orders-new",
    payload: {
      "Order ID": "order-new",
      Amount: 125.25
    },
    committedAt: "2026-08-01T00:02:00.000Z",
    ingestedAt: "2026-08-01T00:02:01.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "Orders" }
  };
}

function run(): DataConnectionSyncRunRecord {
  return {
    runId: "run-orders-new",
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline",
    syncId: "orders-sync",
    syncName: "Orders sync",
    sourceId: "orders-source",
    sourceName: "Orders",
    status: "completed",
    mode: "manual",
    transactionType: "append",
    target: "orders_output",
    dryRun: false,
    rows: 1,
    startedAt: "2026-08-01T00:01:00.000Z",
    finishedAt: "2026-08-01T00:02:00.000Z",
    detail: "completed",
    blockers: [],
    toolNames: []
  };
}

function workspace(preview: PipelineWorkspaceState["localOutputs"][number]): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: scope,
    layout: {
      syncReadModes: { "orders-sync": "incremental" },
      pipelineStarted: true,
      localDeploymentStatus: "dirty"
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [preview],
    deployment: { status: "succeeded", deployedAt: "2026-07-31T00:00:00.000Z" }
  };
}

async function deploymentFixture() {
  const event = incrementalEvent();
  const base = dataConnectionService();
  const dataConnection = {
    ...base,
    listRuns: async () => ({
    ok: true as const,
    kind: "data_connection_sync_runs" as const,
    generatedAt: "2026-08-01T00:03:00.000Z",
    root: "",
    items: [run()],
    page: { limit: 200, nextCursor: null }
})
  };
  const mirrorDataset = {
    ...mirrorDatasetPersistence([mirroredRow()]),
    listRowEvents: async () => [event]
  };
  const preview = await buildPipelinePreview(
    dataConnection,
    { nodeKind: "sync", syncId: "orders-sync", limit: 50 },
    scope,
    undefined,
    { mirrorDataset, namespace: "test", purpose: "preview" }
  );
  assert.equal(preview.ok, true);
  const output = {
    id: "local-output:orders",
    sourceNodeId: "sync:orders-sync",
    targetName: "Orders",
    createdAt: "2026-07-31T00:00:00.000Z",
    preview: {
      kind: "tabular" as const,
      fileName: "orders.json",
      sizeBytes: 1,
      columns: preview.columns,
      rows: preview.rows,
      rowCount: preview.rowCount,
      datasetName: preview.datasetName
    }
  };
  return { dataConnection, mirrorDataset, output };
}

test("direct sync local outputs materialize only governed incremental events", async () => {
  const fixture = await deploymentFixture();
  const execution = await executePipelineDeployment(
    workspace(fixture.output),
    { mode: "selectedOutputs", outputCount: 1, outputIds: [fixture.output.id], syncCount: 0, syncIds: [] },
    scope,
    { dataConnection: fixture.dataConnection, mirrorDataset: fixture.mirrorDataset, namespace: "test" }
  );
  const artifact = execution.artifacts.find((candidate) => candidate.targetId === fixture.output.id);
  assert.ok(artifact);
  assert.deepEqual(artifact.rows[0]?.slice(0, 2), ["order-new", "125.25"]);
  assert.equal(artifact.rowCount, 1);
  assert.equal(artifact.defaultWriteModeEvidence?.appendEligible, true);
  assert.equal(artifact.defaultWriteModeEvidence?.deltaMaterialized, true);
  assert.ok(artifact.provenance.diagnostics.some((diagnostic) => diagnostic.includes("incremental mode")));
});

test("transformed local output schemas fail closed to snapshot materialization", async () => {
  const fixture = await deploymentFixture();
  const transformed = {
    ...fixture.output,
    id: "local-output:orders-transformed",
    targetName: "Orders transformed",
    preview: {
      ...fixture.output.preview,
      columns: [fixture.output.preview.columns[0]!],
      rows: [[fixture.output.preview.rows[0]?.[0] ?? "order-101"]],
      rowCount: 1
    }
  };
  const execution = await executePipelineDeployment(
    workspace(transformed),
    { mode: "selectedOutputs", outputCount: 1, outputIds: [transformed.id], syncCount: 0, syncIds: [] },
    scope,
    { dataConnection: fixture.dataConnection, mirrorDataset: fixture.mirrorDataset, namespace: "test" }
  );
  const artifact = execution.artifacts.find((candidate) => candidate.targetId === transformed.id);
  assert.ok(artifact);
  assert.deepEqual(artifact.rows, [["order-101"]]);
  assert.equal(artifact.defaultWriteModeEvidence?.appendEligible, true);
  assert.equal(artifact.defaultWriteModeEvidence?.deltaMaterialized, false);
  assert.ok(artifact.provenance.diagnostics.some((diagnostic) => diagnostic.includes("schema differs")));
});
