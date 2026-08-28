import type { PipelineBranchRecord } from "#shared/pipeline";
import type { PipelineDeploymentBranchContext } from "../controllers/usePipelineDeploymentController";

export function pipelineDeploymentBranchContextForResource({
  activeBranchName,
  activeResourceId,
  branches
}: {
  activeBranchName: string;
  activeResourceId: string | null | undefined;
  branches: PipelineBranchRecord[];
}): PipelineDeploymentBranchContext | null | undefined {
  if (!activeResourceId) return undefined;
  const activeBranch = branches.find((branch) =>
    branch.name === activeBranchName && branch.status === "active");
  if (!activeBranch) return null;
  return {
    branchName: activeBranch.name,
    expectedBranchHeadRevisionId: activeBranch.headRevisionId
  };
}
