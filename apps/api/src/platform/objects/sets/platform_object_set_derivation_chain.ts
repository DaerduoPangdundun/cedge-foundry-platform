import { PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH, type PlatformSavedObjectSetRecord } from "#shared/objects";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";

export type SavedObjectSetChainNode = Pick<PlatformSavedObjectSetRecord, "objectSetId" | "objectTypeId" | "query" | "projectId" | "derivation">;

export function collectSavedObjectSetSourceChain(
  objectSetId: string,
  getSaved: (id: string) => PlatformSavedObjectSetRecord | undefined
): PlatformSavedObjectSetRecord[] {
  const sources: PlatformSavedObjectSetRecord[] = [];
  const seen = new Set<string>();
  let next: string | undefined = objectSetId;
  while (next && sources.length <= PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH && !seen.has(next)) {
    const source = getSaved(next);
    if (!source) break;
    sources.push(source);
    seen.add(next);
    next = source.derivation?.sourceObjectSetId;
  }
  return sources;
}

export function assertSavedObjectSetDerivationChain(
  target: SavedObjectSetChainNode,
  sources: readonly PlatformSavedObjectSetRecord[]
): void {
  if (sources.length > PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH) {
    throw new PlatformPersistenceConflictError(`Saved ObjectSet derivations support up to ${PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH} links.`);
  }
  const seen = new Set<string>();
  let expectedId: string | undefined = target.objectSetId;
  let projectId: string | undefined;
  for (const objectSet of [target, ...sources]) {
    if (seen.has(objectSet.objectSetId)) throw new PlatformPersistenceConflictError("Saved ObjectSet derivation would create a cycle.");
    if (objectSet.objectSetId !== expectedId || !objectSet.objectTypeId
      || (objectSet.derivation && objectSet.derivation.targetObjectTypeId !== objectSet.objectTypeId)) {
      throw new PlatformPersistenceConflictError("Saved ObjectSet derivation has an unavailable or mismatched source.");
    }
    const currentProjectId = objectSet.projectId ?? objectSet.query.projectId;
    if (projectId && currentProjectId && projectId !== currentProjectId) {
      throw new PlatformPersistenceConflictError("Saved ObjectSet derivation sources must belong to one project.");
    }
    projectId ??= currentProjectId;
    seen.add(objectSet.objectSetId);
    expectedId = objectSet.derivation?.sourceObjectSetId;
  }
  if (expectedId && seen.has(expectedId)) throw new PlatformPersistenceConflictError("Saved ObjectSet derivation would create a cycle.");
  if (expectedId) throw new PlatformPersistenceConflictError("Saved ObjectSet derivation has an unavailable source.");
}
