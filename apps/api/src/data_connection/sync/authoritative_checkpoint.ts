import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRequest
} from "#shared/data-connection";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";

/**
 * Replaces caller-provided cursors with a checkpoint already persisted by the
 * governed mirror transaction. External callers must never be able to advance
 * a source cursor by asserting that an arbitrary position was committed.
 */
export async function dataConnectionSyncRequestWithAuthoritativeCheckpoint(
  request: DataConnectionSyncRunRequest,
  registry: Pick<DataConnectionRegistryResponse, "syncs">,
  store: Pick<DataConnectionSourceMirrorStore, "resolveCheckpointCursor">
): Promise<DataConnectionSyncRunRequest> {
  const { checkpointBefore: _checkpointBefore, sourceCursor: _sourceCursor, ...withoutCallerCursor } = request;
  if (request.transactionType === "snapshot") return withoutCallerCursor;

  const sourceIds = Array.from(new Set(request.syncIds
    .map((syncId) => registry.syncs.find((sync) => sync.id === syncId)?.sourceId)
    .filter((sourceId): sourceId is string => Boolean(sourceId))));
  if (sourceIds.length !== 1) return withoutCallerCursor;

  const objectRefs = Array.from(new Set((request.objectRefs ?? [])
    .map((objectRef) => objectRef.trim())
    .filter(Boolean)));
  const resolution = await store.resolveCheckpointCursor({
    ...(request.organizationId ? { organizationId: request.organizationId } : {}),
    ...(request.spaceId ? { spaceId: request.spaceId } : {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceId: sourceIds[0]!,
    ...(objectRefs.length ? { targetObjectTypeIds: objectRefs } : {})
  });
  if (resolution.ambiguous) return withoutCallerCursor;
  const cursor = normalizedCursor(resolution.cursor);
  return cursor
    ? { ...withoutCallerCursor, sourceCursor: cursor, checkpointBefore: cursor }
    : withoutCallerCursor;
}

function normalizedCursor(value: string | undefined): string | undefined {
  const cursor = value?.trim();
  return cursor || undefined;
}
