import type { PipelineBuildSettings, PipelineDeploymentRecord, PipelineDeploymentScope } from "#shared/pipeline";

const PIPELINE_BATCH_COMPUTE_PROFILES = new Set([
  "extra_small",
  "small",
  "medium",
  "large",
  "extra_large"
]);

export function isPipelineWorkspaceRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function deploymentFromUnknown(value: unknown): PipelineDeploymentRecord | undefined {
  if (!isPipelineWorkspaceRecord(value)) return undefined;
  const status = typeof value.status === "string" && ["idle", "running", "succeeded", "dirty"].includes(value.status)
    ? value.status as PipelineDeploymentRecord["status"]
    : undefined;
  if (!status) return undefined;
  const scope = deploymentScopeFromUnknown(value.scope);
  const artifacts = Array.isArray(value.artifacts)
    ? value.artifacts as PipelineDeploymentRecord["artifacts"]
    : undefined;
  return {
    status,
    ...(typeof value.branchName === "string" && value.branchName.trim()
      ? { branchName: value.branchName.trim() }
      : {}),
    ...(typeof value.dataBranchName === "string" && value.dataBranchName.trim()
      ? { dataBranchName: value.dataBranchName.trim() }
      : {}),
    ...(Array.isArray(value.fallbackDataBranchNames)
      ? {
          fallbackDataBranchNames: [...new Set(
            value.fallbackDataBranchNames
              .filter((branchName): branchName is string => typeof branchName === "string")
              .map((branchName) => branchName.trim())
              .filter(Boolean)
          )]
        }
      : {}),
    ...(Array.isArray(value.fallbackBranchNames)
      ? {
          fallbackBranchNames: [...new Set(
            value.fallbackBranchNames
              .filter((branchName): branchName is string => typeof branchName === "string")
              .map((branchName) => branchName.trim())
              .filter(Boolean)
          )]
        }
      : {}),
    ...(typeof value.deployedAt === "string" ? { deployedAt: value.deployedAt } : {}),
    ...(typeof value.startedAt === "string" ? { startedAt: value.startedAt } : {}),
    ...(typeof value.durationMs === "number" && Number.isFinite(value.durationMs)
      ? { durationMs: Math.max(0, value.durationMs) }
      : {}),
    ...(typeof value.deployedBy === "string" ? { deployedBy: value.deployedBy } : {}),
    ...(scope ? { scope } : {}),
    ...(typeof value.executionId === "string" ? { executionId: value.executionId } : {}),
    ...(artifacts ? { artifacts } : {}),
    ...(Array.isArray(value.ontologyLinkPublications)
      ? { ontologyLinkPublications: value.ontologyLinkPublications as PipelineDeploymentRecord["ontologyLinkPublications"] }
      : {}),
    ...(Array.isArray(value.timeSeriesSyncPublications)
      ? { timeSeriesSyncPublications: value.timeSeriesSyncPublications as PipelineDeploymentRecord["timeSeriesSyncPublications"] }
      : {}),
    ...(Array.isArray(value.geotemporalSeriesSyncPublications)
      ? { geotemporalSeriesSyncPublications: value.geotemporalSeriesSyncPublications as PipelineDeploymentRecord["geotemporalSeriesSyncPublications"] }
      : {}),
    ...(Array.isArray(value.mediaSetPublications)
      ? { mediaSetPublications: value.mediaSetPublications as PipelineDeploymentRecord["mediaSetPublications"] }
      : {}),
    ...(Array.isArray(value.virtualTablePublications)
      ? { virtualTablePublications: value.virtualTablePublications as PipelineDeploymentRecord["virtualTablePublications"] }
      : {}),
    ...(isPipelineWorkspaceRecord(value.buildSettings)
      ? { buildSettings: buildSettingsFromUnknown(value.buildSettings) }
      : {})
  };
}

export function buildSettingsFromUnknown(value: unknown): PipelineBuildSettings {
  const candidate = isPipelineWorkspaceRecord(value) ? value : {};
  const defaultComputeProfile = typeof candidate.computeProfile === "string"
    && PIPELINE_BATCH_COMPUTE_PROFILES.has(candidate.computeProfile)
    ? candidate.computeProfile as PipelineBuildSettings["computeProfile"]
    : "medium";
  const jobGroups = Array.isArray(candidate.jobGroups)
    ? candidate.jobGroups.flatMap((group) => {
        if (!isPipelineWorkspaceRecord(group) || typeof group.id !== "string" || !group.id.trim()
          || typeof group.name !== "string" || !group.name.trim()) {
          return [];
        }
        const outputIds = stringArrayFromUnknown(group.outputIds)
          .map((outputId) => outputId.trim())
          .filter(Boolean);
        const computeProfile = typeof group.computeProfile === "string"
          && PIPELINE_BATCH_COMPUTE_PROFILES.has(group.computeProfile)
          ? group.computeProfile as PipelineBuildSettings["computeProfile"]
          : defaultComputeProfile;
        return [{
          id: group.id.trim(),
          name: group.name.trim(),
          outputIds: [...new Set(outputIds)],
          computeProfile
        }];
      })
    : [];
  return {
    mode: "batch",
    computeProfile: defaultComputeProfile,
    profileManagement: candidate.profileManagement === "managed" ? "managed" : "fixed",
    nativeAcceleration: candidate.nativeAcceleration === true,
    ...(jobGroups.length ? { jobGroups } : {})
  };
}

function stringArrayFromUnknown(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function deploymentScopeFromUnknown(value: unknown): PipelineDeploymentScope | undefined {
  if (!isPipelineWorkspaceRecord(value)) return undefined;
  if (value.mode !== "allOutputs" && value.mode !== "selectedOutputs") return undefined;
  const joinIds = stringArrayFromUnknown(value.joinIds);
  const unionIds = stringArrayFromUnknown(value.unionIds);
  const outputIds = stringArrayFromUnknown(value.outputIds);
  const syncIds = stringArrayFromUnknown(value.syncIds);
  const jobGroups = Array.isArray(value.jobGroups)
    ? value.jobGroups.flatMap((group) => {
        if (!isPipelineWorkspaceRecord(group) || typeof group.id !== "string" || !group.id.trim()
          || typeof group.name !== "string" || !group.name.trim()) {
          return [];
        }
        const computeProfile = typeof group.computeProfile === "string"
          && PIPELINE_BATCH_COMPUTE_PROFILES.has(group.computeProfile)
          ? group.computeProfile as PipelineBuildSettings["computeProfile"]
          : "medium";
        return [{
          id: group.id.trim(),
          name: group.name.trim(),
          outputIds: [...new Set(stringArrayFromUnknown(group.outputIds)
            .map((outputId) => outputId.trim())
            .filter(Boolean))],
          computeProfile
        }];
      })
    : [];
  return {
    mode: value.mode,
    ...(jobGroups.length ? { jobGroups } : {}),
    joinCount: joinIds.length,
    joinIds,
    ...(unionIds.length ? { unionCount: unionIds.length, unionIds } : {}),
    outputCount: outputIds.length,
    outputIds,
    syncCount: syncIds.length,
    syncIds
  };
}
