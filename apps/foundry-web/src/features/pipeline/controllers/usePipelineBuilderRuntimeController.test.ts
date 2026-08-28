import { describe, expect, it } from "vitest";
import {
  pipelineMainWorkspaceHydrationEnabled,
  pipelineRemoteMembershipFilterActive
} from "./pipelineRuntimePolicy";

describe("pipeline persisted input graph scope", () => {
  it("does not re-filter a graph already scoped by persisted Data Connection bindings", () => {
    expect(pipelineRemoteMembershipFilterActive({
      activeProjectId: "project-one",
      sourceHandoffActive: false,
      persistedInputGraphActive: true
    })).toBe(false);
  });

  it("keeps membership filtering for an unscoped resource registry graph", () => {
    expect(pipelineRemoteMembershipFilterActive({
      activeProjectId: "project-one",
      sourceHandoffActive: false,
      persistedInputGraphActive: false
    })).toBe(true);
  });

  it("does not interleave the main workspace with a historical branch snapshot", () => {
    expect(pipelineMainWorkspaceHydrationEnabled(false, "history/revision-validation")).toBe(false);
    expect(pipelineMainWorkspaceHydrationEnabled(false, "main")).toBe(true);
    expect(pipelineMainWorkspaceHydrationEnabled(true, "main")).toBe(false);
  });
});
