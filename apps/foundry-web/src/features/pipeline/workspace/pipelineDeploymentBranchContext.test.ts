import { describe, expect, it } from "vitest";
import type { PipelineBranchRecord } from "#shared/pipeline";
import { pipelineDeploymentBranchContextForResource } from "./pipelineDeploymentBranchContext";

const main = {
  name: "main",
  status: "active",
  headRevisionId: "revision-one"
} as PipelineBranchRecord;

describe("pipelineDeploymentBranchContextForResource", () => {
  it("lets a project-scoped draft create its resource during first deployment", () => {
    expect(pipelineDeploymentBranchContextForResource({
      activeBranchName: "main",
      activeResourceId: null,
      branches: []
    })).toBeUndefined();
  });

  it("keeps branch head locking for an existing pipeline resource", () => {
    expect(pipelineDeploymentBranchContextForResource({
      activeBranchName: "main",
      activeResourceId: "pipeline-one",
      branches: [main]
    })).toEqual({
      branchName: "main",
      expectedBranchHeadRevisionId: "revision-one"
    });
  });

  it("fails closed when an existing pipeline has no active branch", () => {
    expect(pipelineDeploymentBranchContextForResource({
      activeBranchName: "main",
      activeResourceId: "pipeline-one",
      branches: []
    })).toBeNull();
  });
});
