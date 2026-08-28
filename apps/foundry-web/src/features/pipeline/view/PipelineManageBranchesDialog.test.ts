import { describe, expect, it } from "vitest";
import {
  moveFallback,
  pipelineDefaultFallbackConfiguration
} from "./PipelineManageBranchesDialog";

describe("PipelineManageBranchesDialog fallback configuration", () => {
  it("uses main as the official default fallback for a non-main branch", () => {
    expect(pipelineDefaultFallbackConfiguration(
      "feature/arrivals",
      ["main", "feature/arrivals"]
    )).toEqual({
      branchName: "feature/arrivals",
      fallbackBranchNames: ["main"]
    });
    expect(pipelineDefaultFallbackConfiguration("main", ["main"])).toEqual({
      branchName: "main",
      fallbackBranchNames: []
    });
  });

  it("preserves the explicit fallback lookup order when reordered", () => {
    expect(moveFallback(
      ["feature/reference", "release/stable", "main"],
      2,
      1
    )).toEqual(["feature/reference", "main", "release/stable"]);
  });
});
