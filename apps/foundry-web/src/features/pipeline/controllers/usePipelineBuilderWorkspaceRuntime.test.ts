import { describe, expect, it } from "vitest";
import type {
  PipelineWorkspaceResponse,
  PipelineWorkspaceState
} from "#shared/pipeline";
import { pipelineCreatedResourceBindingAfterPersist } from "./usePipelineBuilderWorkspaceRuntime";

function workspace(resourceId = "pipeline-created"): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-one",
      resourceId,
      resourceType: "data-pipeline"
    },
    layout: { pipelineStarted: true },
    dataConnectionInputs: [{
      sourceId: "source-one",
      syncIds: ["sync-one"]
    }],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
}

function response(resourceId = "pipeline-created"): PipelineWorkspaceResponse {
  const savedWorkspace = workspace(resourceId);
  return {
    ok: true,
    kind: "pipeline_workspace",
    generatedAt: "2026-07-24T00:00:00.000Z",
    persisted: true,
    projectBinding: savedWorkspace.projectBinding,
    workspace: savedWorkspace,
    resource: {
      projectId: "project-one",
      resourceId,
      resourceType: "data-pipeline",
      name: "Source One Pipeline",
      status: "draft",
      updatedAt: "2026-07-24T00:00:00.000Z"
    }
  };
}

describe("pipeline first-save resource binding", () => {
  it("moves the URL binding only after the created workspace has been durably persisted", () => {
    expect(pipelineCreatedResourceBindingAfterPersist({
      resource: {
        resourceId: "pipeline-created",
        name: "Source One Pipeline"
      },
      response: response(),
      workspace: workspace()
    })).toEqual({
      projectId: "project-one",
      resourceId: "pipeline-created",
      resourceType: "data-pipeline",
      resourceName: "Source One Pipeline"
    });
  });

  it("refuses to bind a different or not-yet-persisted pipeline resource", () => {
    expect(pipelineCreatedResourceBindingAfterPersist({
      resource: {
        resourceId: "pipeline-created",
        name: "Source One Pipeline"
      },
      response: response("pipeline-other"),
      workspace: workspace()
    })).toBeNull();
    expect(pipelineCreatedResourceBindingAfterPersist({
      resource: null,
      response: response(),
      workspace: workspace()
    })).toBeNull();
  });
});
