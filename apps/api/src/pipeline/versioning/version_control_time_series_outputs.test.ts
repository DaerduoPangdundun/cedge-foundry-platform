import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { pipelineVersionControlScopedWorkspace } from "./version_control.js";

const resource = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline",
  name: "Measurements pipeline"
} as PlatformProjectResourceRecord;

test("branch workspace snapshots preserve Pipeline time series sync outputs", () => {
  const workspace = pipelineVersionControlScopedWorkspace(resource, {
    version: 1,
    projectBinding: { projectId: "forged", resourceId: "forged", resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    timeSeriesSyncOutputs: [{
      syncId: "engine-temperature-sync",
      title: "Engine temperature",
      sourceOutputId: "measurements",
      seriesIdColumnKey: "series",
      timestampColumnKey: "observed_at",
      valueColumnKey: "reading"
    }]
  });

  assert.equal(workspace.projectBinding.projectId, "project-1");
  assert.equal(workspace.timeSeriesSyncOutputs?.[0]?.syncId, "engine-temperature-sync");
  assert.equal(workspace.timeSeriesSyncOutputs?.[0]?.sourceOutputId, "measurements");
});
