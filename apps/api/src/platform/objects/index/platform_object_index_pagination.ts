import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import { decodePlatformObjectIndexCursor, type PlatformObjectIndexObjectListOptions } from "./platform_object_index_persistence.js";

export function objectIndexPageRequest(options: Pick<PlatformObjectIndexObjectListOptions, "cursor" | "expectedSnapshotId">) {
  const cursor = decodePlatformObjectIndexCursor(options.cursor);
  if (options.cursor && !cursor?.snapshotId) {
    throw new PlatformPersistenceConflictError("Object Index cursor has expired. Run the query again from the first page.");
  }
  if (cursor) assertObjectIndexPageSnapshot(options.expectedSnapshotId, cursor.snapshotId);
  return { cursor, expectedSnapshotId: cursor?.snapshotId ?? options.expectedSnapshotId };
}

export function assertObjectIndexPageSnapshot(expectedSnapshotId: string | undefined, actualSnapshotId: string | undefined): void {
  if (expectedSnapshotId !== undefined && expectedSnapshotId !== actualSnapshotId) {
    throw new PlatformPersistenceConflictError("Object Index snapshot changed. Run the query again from the first page.");
  }
}
