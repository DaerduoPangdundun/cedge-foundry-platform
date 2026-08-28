import type { PipelineDeploymentArtifact, PipelineWorkspaceState } from "#shared/pipeline";

export function pipelineWorkspaceAfterDatasetClaims(
  workspace: PipelineWorkspaceState,
  artifacts: PipelineDeploymentArtifact[]
): PipelineWorkspaceState {
  const claimedByOutputId = new Map(artifacts.flatMap((artifact) => {
    const target = artifact.datasetTarget;
    return target?.status === "claimed" && target.claimedAt
      ? [[artifact.targetId, target] as const]
      : [];
  }));
  if (!claimedByOutputId.size || !workspace.datasetOutputSettings) return workspace;
  let changed = false;
  const datasetOutputSettings = Object.fromEntries(Object.entries(workspace.datasetOutputSettings).map(([outputId, settings]) => {
    const claimed = claimedByOutputId.get(outputId);
    if (!claimed || settings.overwriteDataset?.claimId !== claimed.claimId) return [outputId, settings];
    if (settings.overwriteDataset.status !== "claimed"
      || settings.overwriteDataset.claimedAt !== claimed.claimedAt) changed = true;
    return [outputId, {
      ...settings,
      overwriteDataset: {
        ...settings.overwriteDataset,
        status: "claimed" as const,
        claimedAt: claimed.claimedAt
      }
    }];
  }));
  return changed ? { ...workspace, datasetOutputSettings } : workspace;
}
