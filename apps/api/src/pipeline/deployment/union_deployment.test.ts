import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { executePipelineDeployment } from "./deployment.js";
import { dataConnectionService } from "../core/service_test_support.js";

const scope = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline" as const
};

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: scope,
    layout: {
      pipelineStarted: true,
      localDeploymentStatus: "dirty"
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [{
      id: "union-orders",
      label: "Orders union",
      inputNodeIds: ["sync:orders-sync", "output:orders_output"],
      x: 72,
      y: 50
    }],
    localOutputs: []
  };
}

test("Union transforms materialize as executable deployment artifacts", async () => {
  const execution = await executePipelineDeployment(
    workspace(),
    {
      mode: "selectedOutputs",
      outputCount: 0,
      outputIds: [],
      syncCount: 0,
      syncIds: [],
      unionCount: 1,
      unionIds: ["union-orders"]
    },
    scope,
    { dataConnection: dataConnectionService(), namespace: "test" }
  );

  assert.equal(execution.scope.unionCount, 1);
  assert.deepEqual(execution.scope.unionIds, ["union-orders"]);
  assert.equal(execution.artifacts.length, 1);
  const artifact = execution.artifacts[0]!;
  assert.equal(artifact.targetId, "union-orders");
  assert.equal(artifact.nodeKind, "union");
  assert.equal(artifact.rowCount, 6);
  assert.deepEqual(artifact.rows.slice(0, 2), [["order-1", "17.25"], ["order-2", "44.50"]]);
  assert.equal(artifact.provenance.provider, "derived_union_preview");
  assert.deepEqual(artifact.provenance.syncIds, ["orders-sync"]);
});
