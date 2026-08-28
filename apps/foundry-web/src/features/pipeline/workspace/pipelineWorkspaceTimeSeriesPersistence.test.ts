import { describe, expect, it } from "vitest";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { pipelineWorkspaceCacheFromRemote, pipelineWorkspaceFromInput } from "./pipelineWorkspacePersistence";

const sync = {
  syncId: "engine-temperature-sync",
  title: "Engine temperature",
  sourceOutputId: "measurements",
  seriesIdColumnKey: "series",
  timestampColumnKey: "observed_at",
  valueColumnKey: "reading"
};

describe("Pipeline time series sync workspace persistence", () => {
  it("preserves sync contracts during remote hydration and save serialization", () => {
    const workspace: PipelineWorkspaceState = {
      version: 1,
      projectBinding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      timeSeriesSyncOutputs: [sync]
    };
    expect(pipelineWorkspaceCacheFromRemote(workspace).timeSeriesSyncOutputs).toEqual([sync]);
    expect(pipelineWorkspaceFromInput({
      projectId: "project-1",
      resourceId: "pipeline-1",
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      timeSeriesSyncOutputs: [sync],
      deploymentStatus: "idle"
    })?.timeSeriesSyncOutputs).toEqual([sync]);
  });
});
