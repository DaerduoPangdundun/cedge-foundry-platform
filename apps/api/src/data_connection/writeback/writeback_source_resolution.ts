import type {
  DataConnectionRegistryResponse,
  DataConnectionWriteBackProposalRecord,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";

export type DataConnectionWriteBackSourceLookup = Pick<
  DataConnectionWriteBackRequest,
  "sourceTypeId" | "objectRef" | "projectId" | "resourceId" | "resourceType"
> & Partial<Pick<DataConnectionWriteBackProposalRecord, "sourceId">>;

export function registryHasWriteBackSource(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackSourceLookup
): boolean {
  return registry.sources.some((source) =>
    source.kind === request.sourceTypeId &&
    (source.objectRefs?.includes(request.objectRef) || source.id === request.objectRef)
  ) || registry.sources.some((source) => source.kind === request.sourceTypeId);
}

export function writeBackSourceId(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionWriteBackSourceLookup
): string | undefined {
  if (request.sourceId && registry.sources.some((source) => source.id === request.sourceId)) return request.sourceId;
  const candidates = registry.sources.filter((source) => source.kind === request.sourceTypeId);
  const bound = candidates.find((source) =>
    source.id === request.resourceId || source.projectBindings?.some((binding) =>
      binding.resourceId === request.resourceId &&
      (!request.projectId || binding.projectId === request.projectId) &&
      (!request.resourceType || binding.resourceType === request.resourceType)
    )
  );
  if (bound) return bound.id;
  const objectScoped = candidates.find((source) =>
    source.objectRefs?.includes(request.objectRef) || source.id === request.objectRef
  );
  if (objectScoped) return objectScoped.id;
  return candidates.length === 1 ? candidates[0]?.id : undefined;
}
