import type {DataConnectionRegistryResponse, DataConnectionSourcePreviewRequest, DataConnectionSourcePreviewResponse, DataConnectionSyncSnapshotCursor} from "#shared/data-connection";
import type {DataConnectionProjectScope} from "../scope/project_scope.js";
import type {DataConnectionSyncRunStore} from "../storage/sync_run_store.js";
import {syncPreviewFromSyncArtifacts} from "./sync_artifact_snapshots.js";

const SYNC_PREVIEW_SNAPSHOT_PAGE_SIZE = 100;

export async function syncPreviewFromSnapshotPages(options: {
  syncRunStore: DataConnectionSyncRunStore;
  registry: DataConnectionRegistryResponse;
  syncId: string;
  request: DataConnectionSourcePreviewRequest;
  filters: DataConnectionProjectScope;
  branchName: string;
}): Promise<DataConnectionSourcePreviewResponse | null> {
  let cursor: DataConnectionSyncSnapshotCursor | undefined;
  const seenSnapshotCursors = new Set<string>();

  do {
    const page = await options.syncRunStore.listSnapshotsPage({
      ...options.filters,
      branchName: options.branchName,
      syncId: options.syncId,
      limit: SYNC_PREVIEW_SNAPSHOT_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    const preview = syncPreviewFromSyncArtifacts(
      options.registry,
      options.syncId,
      page.snapshots,
      options.request
    );
    if (preview) return preview;
    if (!page.nextCursor) return null;

    const cursorKey = `${page.nextCursor.finishedAt}:${page.nextCursor.snapshotId}`;
    if (seenSnapshotCursors.has(cursorKey)) {
      throw new Error(`Data Connection sync ${options.syncId} preview snapshot pagination cursor did not advance.`);
    }
    seenSnapshotCursors.add(cursorKey);
    cursor = page.nextCursor;
  } while (cursor);

  return null;
}

