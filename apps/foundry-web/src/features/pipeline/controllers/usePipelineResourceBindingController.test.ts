import { describe, expect, it } from "vitest";
import type { FileExplorerRecord } from "../../../shared/types";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import {
  nextRetainedPipelineBinding,
  pipelineResourceBindingControllerModel,
  resolveSelectedPipelineBinding
} from "./usePipelineResourceBindingController";
import type { PipelineResourceBinding } from "../workspace/pipelineResourceBinding";

const labels = {
  projectName: "Pipeline",
  projectSegment: "Projects"
};

const projectContext = {
  id: "project-1",
  name: "Demo Project",
  portfolio: "Manufacturing"
} as FileExplorerRecord;

const binding: PipelineResourceBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceName: "Quality Pipeline",
  resourceType: DATA_PIPELINE_RESOURCE_TYPE
};

describe("pipeline resource binding controller model", () => {
  it("gives an explicit route binding precedence over a stale restored selection", () => {
    const routeBinding = { ...binding, resourceId: "pipeline-route", resourceName: "Route Pipeline" };
    const staleSelection = {
      type: "projectCreatedResource" as const,
      id: "pipeline-stale",
      payload: { ...binding, resourceId: "pipeline-stale", resourceName: "Stale Pipeline" }
    };

    expect(resolveSelectedPipelineBinding(routeBinding, staleSelection, "project-1")).toBe(routeBinding);
  });

  it("retains the current pipeline resource binding while selection clears inside the same project", () => {
    expect(nextRetainedPipelineBinding(binding, null, "project-1")).toBe(binding);
    expect(nextRetainedPipelineBinding(binding, null, "other-project")).toBeNull();
    expect(nextRetainedPipelineBinding(null, null, "project-1")).toBeNull();
  });

  it("derives active scope, layout key, and project path segments from the selected binding", () => {
    const model = pipelineResourceBindingControllerModel({
      labels,
      projectContext,
      retainedPipelineBinding: null,
      selectedPipelineBinding: binding
    });

    expect(model.activeProjectId).toBe("project-1");
    expect(model.activeResourceId).toBe("pipeline-1");
    expect(model.layoutStorageKey).toBe("platform-pipeline-builder-layout-v1:resource:project-1:pipeline-1");
    expect(model.pipelinePathPrefix).toBe("/Manufacturing/Demo Project/Quality Pipeline");
    expect(model.projectPathSegments).toEqual(["Demo Project"]);
  });

  it("falls back to project scope labels when no pipeline resource is active", () => {
    const model = pipelineResourceBindingControllerModel({
      labels,
      projectContext: null,
      retainedPipelineBinding: null,
      selectedPipelineBinding: null
    });

    expect(model.activeProjectId).toBeNull();
    expect(model.activeResourceId).toBeNull();
    expect(model.layoutStorageKey).toBe("platform-pipeline-builder-layout-v1");
    expect(model.projectPathSegments).toEqual(["Pipeline"]);
  });
});
