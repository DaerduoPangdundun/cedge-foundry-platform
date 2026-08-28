import { describe, expect, it } from "vitest";
import {
  pipelineWorkspaceHydrationBaseline,
  pipelineWorkspaceHydrationCanApply
} from "./pipelineWorkspaceHydrationGuard";

describe("pipelineWorkspaceHydrationGuard", () => {
  it("keeps the first edit baseline across repeated loads of the same resource", () => {
    const initial = pipelineWorkspaceHydrationBaseline(null, "project-1:pipeline-1", 2);
    const repeated = pipelineWorkspaceHydrationBaseline(initial, "project-1:pipeline-1", 3);

    expect(repeated).toBe(initial);
    expect(pipelineWorkspaceHydrationCanApply(repeated, 3)).toBe(false);
  });

  it("starts a new baseline only when the bound resource changes", () => {
    const initial = pipelineWorkspaceHydrationBaseline(null, "project-1:pipeline-1", 2);
    const nextResource = pipelineWorkspaceHydrationBaseline(initial, "project-1:pipeline-2", 5);

    expect(nextResource).toEqual({
      bindingKey: "project-1:pipeline-2",
      editRevision: 5
    });
    expect(pipelineWorkspaceHydrationCanApply(nextResource, 5)).toBe(true);
  });
});
