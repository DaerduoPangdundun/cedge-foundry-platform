import { describe, expect, it } from "vitest";
import { pipelineWorkspaceRemoteReentryKey } from "./pipelineWorkspaceReentryModel";

describe("pipelineWorkspaceRemoteReentryKey", () => {
  it("ignores graph-node selection changes inside the current workspace", () => {
    expect(pipelineWorkspaceRemoteReentryKey("pipeline-one", {
      type: "pipelineGraphNode",
      id: "output-one",
      payload: {}
    })).toBe("route");
  });

  it("changes only when selection points at the pipeline resource itself", () => {
    expect(pipelineWorkspaceRemoteReentryKey("pipeline-one", {
      type: "projectCreatedResource",
      id: "pipeline-one",
      payload: {}
    })).toBe("projectCreatedResource:pipeline-one");
  });
});
