import type { DataConnectionMirroredDatasetRowRecord, DataConnectionSync } from "#shared/data-connection";
import type {
  DataConnectionMirrorDatasetPersistence,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowFilters,
  DataConnectionMirroredDatasetRowPageReader
} from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { pipelineConnectorSyncMaterializationSourceIds } from "../sync/connector_sync_aliases.js";
import { IncompletePipelineSnapshotError } from "./materialization_snapshot.js";

interface PipelineMirrorScan {
  candidates: DataConnectionSync[];
  persistence: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  filters: DataConnectionMirroredDatasetRowFilters;
  scanLimit: number;
  materialization: boolean;
}

export async function readPipelineMirrorCandidates(options: PipelineMirrorScan) {
  const { persistence, namespace, filters, materialization } = options;
  if (materialization && persistence.withRowsSnapshot) {
    return persistence.withRowsSnapshot(namespace, filters, (read) => readCandidates(options, read, true));
  }
  return readCandidates(options, (page) => persistence.listRowsPage(namespace, page), false);
}

async function readCandidates(
  options: PipelineMirrorScan,
  read: DataConnectionMirroredDatasetRowPageReader,
  pinned: boolean
): Promise<Array<{ sync: DataConnectionSync; rows: DataConnectionMirroredDatasetRowRecord[] }>> {
  const results: Array<{ sync: DataConnectionSync; rows: DataConnectionMirroredDatasetRowRecord[] }> = [];
  const bySource = new Map<string, typeof results>();
  for (const candidate of options.candidates) {
    const result = { sync: candidate, rows: [] as DataConnectionMirroredDatasetRowRecord[] };
    results.push(result);
    for (const sourceId of pipelineConnectorSyncMaterializationSourceIds(candidate)) {
      const matches = bySource.get(sourceId) ?? [];
      matches.push(result);
      bySource.set(sourceId, matches);
    }
  }
  for (const [sourceId, candidates] of bySource) {
    const sourceRows = await readSourceRows(options, read, sourceId, pinned);
    for (const row of sourceRows) {
      for (const candidate of candidates) {
        if (mirrorRowMatchesSync(row, candidate.sync)) candidate.rows.push(row);
      }
    }
  }
  return results;
}

async function readSourceRows(
  options: PipelineMirrorScan,
  read: DataConnectionMirroredDatasetRowPageReader,
  sourceId: string,
  pinned: boolean
): Promise<DataConnectionMirroredDatasetRowRecord[]> {
  const rows: DataConnectionMirroredDatasetRowRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
  do {
    const page = await read({
      activeOnly: true,
      limit: options.scanLimit,
      cursor,
      filters: { ...options.filters, sourceId }
    });
    rows.push(...page.rows);
    if (!options.materialization || !page.nextCursor) break;
    if (!pinned) {
      throw new IncompletePipelineSnapshotError(`Pipeline mirror source ${sourceId} requires a consistent snapshot for materialization across pages.`);
    }
    const cursorKey = JSON.stringify([page.nextCursor.updatedAt, page.nextCursor.rowId, page.nextCursor.mirrorId]);
    if (!page.rows.length || seenCursors.has(cursorKey)) {
      throw new Error("Pipeline mirror materialization cursor did not advance.");
    }
    seenCursors.add(cursorKey);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

export function mirrorRowMatchesSync(row: DataConnectionMirroredDatasetRowRecord, sync: DataConnectionSync): boolean {
  if (!pipelineConnectorSyncMaterializationSourceIds(sync).includes(row.sourceId)) return false;
  if (row.mirrorId.includes(sync.id)) return true;
  if (row.sourcePrimaryKey.includes(sync.id)) return true;
  const refs = new Set((sync.objectRefs ?? []).filter((ref) => ref && ref !== sync.sourceId));
  return Boolean(
    (row.targetObjectTypeId && refs.has(row.targetObjectTypeId))
    || (row.targetDatasetId && refs.has(row.targetDatasetId))
    || row.targetDatasetId === sync.target
    || row.targetObjectTypeId === sync.target
  );
}
