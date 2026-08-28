import { describe, expect, it } from "vitest";
import { pipelineWorkspaceCacheFromRemote } from "../workspace/pipelineWorkspacePersistence";
import {
  pipelineWorkspaceDefaultViewState,
  pipelineWorkspaceSnapshotFromViewState,
  pipelineWorkspaceViewStateFromCache
} from "../workspace/pipelineWorkspaceViewModel";

describe("pipeline dataset output workspace persistence", () => {
  it("round-trips output contracts through the remote workspace snapshot", () => {
    const defaults = { viewport: { x: 0, y: 0, zoom: 1 } };
    const view = pipelineWorkspaceDefaultViewState(defaults);
    view.datasetOutputSettings = {
      "output-1": {
        schema: {
          mode: "configured",
          columns: [{
            key: "part_number",
            type: "String",
            sourceColumnKey: "part_number",
            required: true
          }]
        },
        expectations: [{
          id: "non-null:part_number",
          kind: "columnNonNull",
          columnKey: "part_number"
        }],
        writeMode: { mode: "default" },
        writeFormat: "csv"
      }
    };

    const snapshot = pipelineWorkspaceSnapshotFromViewState({
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceName: "Parts pipeline",
      view
    });
    expect(snapshot?.datasetOutputSettings).toEqual(view.datasetOutputSettings);

    const restored = pipelineWorkspaceViewStateFromCache(
      pipelineWorkspaceCacheFromRemote(snapshot!),
      defaults
    );
    expect(restored.datasetOutputSettings).toEqual(view.datasetOutputSettings);
  });
});
