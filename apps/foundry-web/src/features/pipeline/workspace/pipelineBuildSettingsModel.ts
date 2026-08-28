import type {
  PipelineBatchComputeProfile,
  PipelineBuildSettings,
  PipelineJobGroupDefinition
} from "#shared/pipeline";

export const pipelineBatchComputeProfiles: PipelineBatchComputeProfile[] = [
  "extra_small",
  "small",
  "medium",
  "large",
  "extra_large"
];

export const defaultPipelineBuildSettings: PipelineBuildSettings = {
  mode: "batch",
  computeProfile: "medium",
  profileManagement: "fixed",
  nativeAcceleration: false
};

export function normalizePipelineBuildSettings(value: unknown): PipelineBuildSettings {
  if (!value || typeof value !== "object") return defaultPipelineBuildSettings;
  const candidate = value as Partial<PipelineBuildSettings>;
  const jobGroups = normalizePipelineJobGroups(candidate.jobGroups);
  return {
    mode: "batch",
    computeProfile: pipelineBatchComputeProfiles.includes(candidate.computeProfile as PipelineBatchComputeProfile)
      ? candidate.computeProfile as PipelineBatchComputeProfile
      : defaultPipelineBuildSettings.computeProfile,
    profileManagement: candidate.profileManagement === "managed" ? "managed" : "fixed",
    nativeAcceleration: candidate.nativeAcceleration === true,
    ...(jobGroups.length ? { jobGroups } : {})
  };
}

function normalizePipelineJobGroups(value: unknown): PipelineJobGroupDefinition[] {
  if (!Array.isArray(value)) return [];
  const assignedOutputIds = new Set<string>();
  const groupIds = new Set<string>();
  const groups: PipelineJobGroupDefinition[] = [];
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object") continue;
    const record = candidate as Partial<PipelineJobGroupDefinition>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!id || !name || groupIds.has(id)) continue;
    const outputIds = Array.isArray(record.outputIds)
      ? record.outputIds.filter((outputId): outputId is string =>
          typeof outputId === "string" && Boolean(outputId.trim()) && !assignedOutputIds.has(outputId)
        )
      : [];
    if (!outputIds.length) continue;
    outputIds.forEach((outputId) => assignedOutputIds.add(outputId));
    groupIds.add(id);
    groups.push({
      id,
      name,
      outputIds,
      ...(pipelineBatchComputeProfiles.includes(record.computeProfile as PipelineBatchComputeProfile)
        ? { computeProfile: record.computeProfile as PipelineBatchComputeProfile }
        : {})
    });
  }
  return groups;
}
