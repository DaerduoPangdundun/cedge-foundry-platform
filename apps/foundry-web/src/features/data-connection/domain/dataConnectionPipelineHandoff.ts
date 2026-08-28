import type { DataConnectionRegistryResponse } from "../../../shared/types";

export interface DataConnectionPipelineHandoff {
  sourceId: string;
  syncId?: string;
}

export function resolveDataConnectionPipelineHandoff(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  projectId: string | null,
  syncId?: string | null
): DataConnectionPipelineHandoff {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  if (!source || !projectId) return compactHandoff(sourceId, syncId);
  if (isProjectConfiguredSource(source, projectId)) return compactHandoff(sourceId, syncId);

  const configuredSources = registry.sources.filter((candidate) =>
    candidate.kind === source.kind && isProjectConfiguredSource(candidate, projectId)
  );
  const selectedSource = configuredSourceForSync(registry, configuredSources, syncId)
    ?? (configuredSources.length === 1 ? configuredSources[0] : undefined);
  if (!selectedSource) return compactHandoff(sourceId, syncId);

  const selectedSync = syncId
    ? registry.syncs.find((candidate) =>
        candidate.sourceId === selectedSource.id
        && (candidate.id === syncId || candidate.connectorSyncId === syncId)
      )
    : undefined;
  return compactHandoff(selectedSource.id, selectedSync?.id);
}

function isProjectConfiguredSource(
  source: DataConnectionRegistryResponse["sources"][number],
  projectId: string
): boolean {
  return source.projectBindings?.some((binding) =>
    binding.projectId === projectId
    && binding.origin === "configured_source"
    && binding.configurationOwner === "project"
  ) ?? false;
}

function configuredSourceForSync(
  registry: DataConnectionRegistryResponse,
  sources: DataConnectionRegistryResponse["sources"],
  syncId?: string | null
) {
  if (!syncId) return undefined;
  const sourceIds = new Set(sources.map((source) => source.id));
  const matchingSourceIds = new Set(registry.syncs
    .filter((sync) =>
      sourceIds.has(sync.sourceId)
      && (sync.id === syncId || sync.connectorSyncId === syncId)
    )
    .map((sync) => sync.sourceId));
  return matchingSourceIds.size === 1
    ? sources.find((source) => matchingSourceIds.has(source.id))
    : undefined;
}

function compactHandoff(sourceId: string, syncId?: string | null): DataConnectionPipelineHandoff {
  return {
    sourceId,
    ...(syncId ? { syncId } : {})
  };
}
