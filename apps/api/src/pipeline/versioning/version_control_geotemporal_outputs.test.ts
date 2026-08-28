import { expect, test } from "vitest";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { pipelineVersionControlScopedWorkspace } from "./version_control.js";

test("branch snapshots preserve geotemporal sync contracts", () => {
  const resource = {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline",
    name: "Positions pipeline"
  } as PlatformProjectResourceRecord;
  const workspace = pipelineVersionControlScopedWorkspace(resource, {
    version: 1,
    projectBinding: { projectId: "forged", resourceId: "forged", resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    geotemporalSeriesSyncOutputs: [{
      syncId: "vessel-positions",
      title: "Vessel positions",
      sourceOutputId: "positions",
      seriesIdColumnKey: "series",
      timestampColumnKey: "observed_at",
      positionColumnKey: "position"
    }]
  });
  expect(workspace.projectBinding.projectId).toBe("project-1");
  expect(workspace.geotemporalSeriesSyncOutputs?.[0]?.positionColumnKey).toBe("position");
});
