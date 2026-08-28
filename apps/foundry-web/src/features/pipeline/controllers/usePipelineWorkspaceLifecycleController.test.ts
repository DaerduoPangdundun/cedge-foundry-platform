import { describe, expect, it } from "vitest";
import { pipelineWorkspaceSnapshotForScope } from "./usePipelineWorkspaceLifecycleController";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";

const view: PipelineWorkspaceViewState = {
  activeNodeId: "node-1",
  buildSettings: {
    mode: "batch",
    computeProfile: "medium",
    profileManagement: "fixed",
    nativeAcceleration: false
  },
  dataConnectionInputs: [],
  deployment: null,
  joinTransforms: [],
  unionTransforms: [],
  localDeploymentStatus: "dirty",
  localOutputs: [],
  localTransforms: [],
  localUploads: [],
  nodePositions: {},
  nodeViewStates: {},
  outputFolderSelected: false,
  outputsCollapsed: false,
  outputsPanelMode: "outputs",
  pipelineCoachVisible: true,
  pipelineStarted: true,
  pipelineStartMode: "uploadLocal",
  previewCollapsed: false,
  previewTab: "selection",
  samplingStrategies: {},
  syncReadModes: {},
  viewport: { x: 1, y: 2, zoom: 0.75 }
};

describe("pipeline workspace lifecycle controller model", () => {
  it("creates a project-resource scoped workspace snapshot through the view-model boundary", () => {
    const snapshot = pipelineWorkspaceSnapshotForScope({
      activeProjectId: "project-1",
      activeResourceId: "pipeline-1",
      deploymentStatus: "succeeded",
      pipelineNameLabel: "Quality Pipeline",
      view
    });

    expect(snapshot?.projectBinding.projectId).toBe("project-1");
    expect(snapshot?.projectBinding.resourceId).toBe("pipeline-1");
    expect(snapshot?.projectBinding.resourceName).toBe("Quality Pipeline");
    expect(snapshot?.deployment?.status).toBe("succeeded");
    expect(snapshot?.layout.localDeploymentStatus).toBe("succeeded");
    expect(snapshot?.layout.viewport).toEqual(view.viewport);
  });
});
