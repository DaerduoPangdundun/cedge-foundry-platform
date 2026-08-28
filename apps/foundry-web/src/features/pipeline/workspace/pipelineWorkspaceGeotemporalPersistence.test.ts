import { describe, expect, it } from "vitest";
import type { PipelineGeotemporalSeriesSyncOutputDefinition, PipelineWorkspaceState } from "#shared/pipeline";
import { pipelineWorkspaceCacheFromRemote, pipelineWorkspaceFromInput } from "./pipelineWorkspacePersistence";

const sync: PipelineGeotemporalSeriesSyncOutputDefinition = {
  syncId: "vessel-positions",
  title: "Vessel positions",
  sourceOutputId: "positions",
  seriesIdColumnKey: "series",
  timestampColumnKey: "observed_at",
  positionColumnKey: "position",
  altitudeColumnKey: "altitude",
  livePropertyColumnKeys: ["speed"],
  ttlSeconds: 3600
};

describe("Pipeline geotemporal workspace persistence", () => {
  it("preserves the full contract during remote hydration and save serialization", () => {
    const workspace: PipelineWorkspaceState = {
      version: 1,
      projectBinding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      geotemporalSeriesSyncOutputs: [sync]
    };
    expect(pipelineWorkspaceCacheFromRemote(workspace).geotemporalSeriesSyncOutputs).toEqual([sync]);
    expect(pipelineWorkspaceFromInput({
      projectId: "project-1",
      resourceId: "pipeline-1",
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
      geotemporalSeriesSyncOutputs: [sync],
      deploymentStatus: "idle"
    })?.geotemporalSeriesSyncOutputs).toEqual([sync]);
  });
});
