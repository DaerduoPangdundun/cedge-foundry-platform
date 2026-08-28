import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { pipelineDeploymentCheckpoints, pipelineDeploymentJobGroups } from "./deployment.js";

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project",
      resourceId: "pipeline",
      resourceType: "data-pipeline"
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    buildSettings: {
      mode: "batch",
      computeProfile: "medium",
      profileManagement: "fixed",
      nativeAcceleration: false,
      jobGroups: [{
        id: "shared",
        name: "Shared outputs",
        outputIds: ["output-a", "output-b"],
        computeProfile: "large"
      }]
    }
  };
}

test("deployment resolves configured groups and keeps unassigned outputs independent", () => {
  assert.deepEqual(pipelineDeploymentJobGroups(workspace(), ["output-a", "output-b", "output-c"]), [{
    id: "shared",
    name: "Shared outputs",
    outputIds: ["output-a", "output-b"],
    computeProfile: "large"
  }, {
    id: "output-c:default",
    name: "output-c",
    outputIds: ["output-c"],
    computeProfile: "medium"
  }]);
});

test("deployment rejects outputs assigned to multiple groups", () => {
  const invalid = workspace();
  invalid.buildSettings?.jobGroups?.push({
    id: "duplicate",
    name: "Duplicate",
    outputIds: ["output-a"]
  });
  assert.throws(
    () => pipelineDeploymentJobGroups(invalid, ["output-a"]),
    /belongs to more than one job group/
  );
});

test("checkpoints resolve every downstream output in the same job group", () => {
  const state = workspace();
  state.localTransforms = [{
    id: "checkpoint",
    sourceNodeId: "source",
    label: "Shared checkpoint",
    createdAt: "2026-07-30T00:00:00.000Z",
    steps: [],
    checkpoint: { strategy: "shortTermDisk" },
    preview: {
      kind: "tabular",
      fileName: "checkpoint.csv",
      sizeBytes: 1,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: "Shared checkpoint"
    }
  }, {
    id: "downstream",
    sourceNodeId: "checkpoint",
    label: "Downstream",
    createdAt: "2026-07-30T00:00:00.000Z",
    steps: [],
    preview: {
      kind: "tabular",
      fileName: "downstream.csv",
      sizeBytes: 1,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: "Downstream"
    }
  }];
  state.localOutputs = [{
    id: "output-a",
    sourceNodeId: "checkpoint",
    targetName: "Output A",
    createdAt: "2026-07-30T00:00:00.000Z",
    preview: state.localTransforms[0]!.preview
  }, {
    id: "output-b",
    sourceNodeId: "downstream",
    targetName: "Output B",
    createdAt: "2026-07-30T00:00:00.000Z",
    preview: state.localTransforms[1]!.preview
  }];

  const groups = pipelineDeploymentJobGroups(state, ["output-a", "output-b"]);
  assert.deepEqual(pipelineDeploymentCheckpoints(state, groups), [{
    transformId: "checkpoint",
    strategy: "shortTermDisk",
    jobGroupIds: ["shared"],
    outputIds: ["output-a", "output-b"]
  }]);
});

test("checkpoints are materialized independently when downstream outputs use separate jobs", () => {
  const state = workspace();
  state.buildSettings!.jobGroups = [];
  state.localTransforms = [{
    id: "checkpoint",
    sourceNodeId: "source",
    label: "Shared checkpoint",
    createdAt: "2026-07-30T00:00:00.000Z",
    steps: [],
    checkpoint: { strategy: "memory" },
    preview: {
      kind: "tabular",
      fileName: "checkpoint.csv",
      sizeBytes: 1,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: "Shared checkpoint"
    }
  }];
  state.localOutputs = ["output-a", "output-b"].map((id) => ({
    id,
    sourceNodeId: "checkpoint",
    targetName: id,
    createdAt: "2026-07-30T00:00:00.000Z",
    preview: state.localTransforms[0]!.preview
  }));

  const groups = pipelineDeploymentJobGroups(state, ["output-a", "output-b"]);
  assert.deepEqual(pipelineDeploymentCheckpoints(state, groups)[0]?.jobGroupIds, [
    "output-a:default",
    "output-b:default"
  ]);
});
