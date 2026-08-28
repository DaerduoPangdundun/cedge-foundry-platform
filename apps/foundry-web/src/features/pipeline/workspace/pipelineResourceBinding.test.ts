import { describe, expect, it } from "vitest";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import type { Selection } from "../../../shared/types";
import {
  pipelineBindingFromUrl,
  pipelineBindingFromSelection,
  pipelineBindingFromUnknown,
  pipelineLayoutStorageKey,
  pipelineUrlWithResourceBinding
} from "./pipelineResourceBinding";

describe("pipelineResourceBinding", () => {
  it("extracts data-pipeline bindings from Files project resource selections", () => {
    const selection: Selection = {
      type: "projectNewResource",
      id: "pipeline-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "pipeline-resource-1",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE,
        resourceName: "Orders pipeline",
        resource: {
          projectId: "project-1",
          resourceId: "pipeline-resource-1",
          resourceType: DATA_PIPELINE_RESOURCE_TYPE,
          name: "Orders pipeline"
        }
      }
    };

    expect(pipelineBindingFromSelection(selection, "project-1")).toEqual({
      projectId: "project-1",
      resourceId: "pipeline-resource-1",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      resourceName: "Orders pipeline"
    });
  });

  it("rejects non-pipeline resources and cross-project selections", () => {
    expect(pipelineBindingFromUnknown({
      projectId: "project-1",
      resourceId: "logic-1",
      resourceType: "runtime-logic"
    })).toBeNull();

    expect(pipelineBindingFromSelection({
      type: "projectNewResource",
      id: "pipeline-resource-1",
      payload: {
        projectId: "other-project",
        resourceId: "pipeline-resource-1",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE
      }
    }, "project-1")).toBeNull();
  });

  it("scopes persisted layout by project resource when available", () => {
    expect(pipelineLayoutStorageKey(null, null)).toBe("platform-pipeline-builder-layout-v1");
    expect(pipelineLayoutStorageKey("project 1", null)).toBe("platform-pipeline-builder-layout-v1:project:project-1");
    expect(pipelineLayoutStorageKey("project 1", "pipeline/resource 1")).toBe(
      "platform-pipeline-builder-layout-v1:resource:project-1:pipeline-resource-1"
    );
  });

  it("round-trips pipeline resource binding through route query params", () => {
    const href = pipelineUrlWithResourceBinding("/foundry/?section=pipeline&sourceId=source-old&sourceTab=exploreSource&syncId=sync-old", {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      resourceName: "Orders pipeline"
    });

    expect(href).toBe("/foundry/?section=pipeline&projectId=project-1&resourceId=pipeline-1&resourceType=data-pipeline&resourceName=Orders+pipeline");
    expect(pipelineBindingFromUrl(href, "project-1")).toEqual({
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      resourceName: "Orders pipeline"
    });
    expect(pipelineBindingFromUrl(href, "other-project")).toBeNull();
  });
});
