import type {
  PipelineBatchComputeProfile,
  PipelineBuildSettings,
  PipelineJobGroupDefinition
} from "#shared/pipeline";

export function pipelineJobGroups(settings: PipelineBuildSettings): PipelineJobGroupDefinition[] {
  return settings.jobGroups ?? [];
}

export function pipelineJobGroupForOutput(
  settings: PipelineBuildSettings,
  outputId: string
): PipelineJobGroupDefinition | null {
  return pipelineJobGroups(settings).find((group) => group.outputIds.includes(outputId)) ?? null;
}

export function pipelineBuildSettingsWithOutputJobGroup(
  settings: PipelineBuildSettings,
  outputId: string,
  jobGroupId: string | null
): PipelineBuildSettings {
  const jobGroups = pipelineJobGroups(settings)
    .map((group) => ({
      ...group,
      outputIds: group.outputIds.filter((candidate) => candidate !== outputId)
    }))
    .map((group) => group.id === jobGroupId
      ? { ...group, outputIds: [...group.outputIds, outputId] }
      : group)
    .filter((group) => group.outputIds.length || group.id === jobGroupId);
  return { ...settings, jobGroups };
}

export function pipelineBuildSettingsWithCreatedJobGroup(
  settings: PipelineBuildSettings,
  input: {
    id: string;
    name: string;
    outputId: string;
    computeProfile?: PipelineBatchComputeProfile;
  }
): PipelineBuildSettings {
  const withoutOutput = pipelineBuildSettingsWithOutputJobGroup(settings, input.outputId, null);
  const group: PipelineJobGroupDefinition = {
    id: input.id,
    name: input.name.trim(),
    outputIds: [input.outputId],
    ...(input.computeProfile ? { computeProfile: input.computeProfile } : {})
  };
  return {
    ...withoutOutput,
    jobGroups: [...pipelineJobGroups(withoutOutput), group]
  };
}

export function pipelineBuildSettingsWithUpdatedJobGroup(
  settings: PipelineBuildSettings,
  jobGroupId: string,
  update: Pick<PipelineJobGroupDefinition, "name" | "computeProfile">
): PipelineBuildSettings {
  return {
    ...settings,
    jobGroups: pipelineJobGroups(settings).map((group) => group.id === jobGroupId
      ? {
          ...group,
          name: update.name.trim(),
          ...(update.computeProfile ? { computeProfile: update.computeProfile } : {})
        }
      : group)
  };
}

export function pipelineBuildSettingsWithoutJobGroup(
  settings: PipelineBuildSettings,
  jobGroupId: string
): PipelineBuildSettings {
  return {
    ...settings,
    jobGroups: pipelineJobGroups(settings).filter((group) => group.id !== jobGroupId)
  };
}
