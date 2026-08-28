import type { DataConnectionRegistryResponse } from "../../../shared/types";

export function pipelineSourceHandoffWorkspaceName(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  fallback: string
): string {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  return source ? `${source.name} Pipeline` : fallback;
}

export function pipelineSourceSyncsForHandoff(
  registry: DataConnectionRegistryResponse,
  sourceId: string
): DataConnectionRegistryResponse["syncs"] {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  if (!source) return [];
  const declaredSyncIds = new Set(source.syncIds ?? []);
  return declaredSyncIds.size
    ? registry.syncs.filter((sync) => declaredSyncIds.has(sync.id))
    : registry.syncs.filter((sync) => sync.sourceId === source.id);
}
