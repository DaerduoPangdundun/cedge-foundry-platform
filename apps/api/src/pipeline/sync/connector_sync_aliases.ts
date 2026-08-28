import type { DataConnectionSync } from "#shared/data-connection";

export function pipelineConnectorSyncAliases(
  left: DataConnectionSync,
  right: DataConnectionSync
): boolean {
  const leftConnectorSyncId = left.connectorSyncId?.trim();
  const rightConnectorSyncId = right.connectorSyncId?.trim();
  if (!leftConnectorSyncId || leftConnectorSyncId !== rightConnectorSyncId) return false;
  if (left.sourceId === right.sourceId) return true;
  return left.connectorSourceId === right.sourceId || right.connectorSourceId === left.sourceId;
}

export function pipelineConnectorSyncAliasCandidates(
  sync: DataConnectionSync,
  candidates: DataConnectionSync[]
): DataConnectionSync[] {
  return candidates.filter((candidate) =>
    candidate.id !== sync.id && pipelineConnectorSyncAliases(sync, candidate)
  );
}

export function pipelineConnectorSyncMaterializationSourceIds(sync: DataConnectionSync): string[] {
  return [...new Set([sync.sourceId, sync.connectorSourceId]
    .map((sourceId) => sourceId?.trim())
    .filter((sourceId): sourceId is string => Boolean(sourceId)))];
}

export interface PipelineConnectorSyncMirrorCandidate<Row extends { updatedAt: string }> {
  sync: DataConnectionSync;
  rows: Row[];
}

function latestRowTimestamp<Row extends { updatedAt: string }>(rows: Row[]): number {
  return rows.reduce((latest, row) => {
    const timestamp = Date.parse(row.updatedAt);
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
  }, Number.NEGATIVE_INFINITY);
}

/**
 * Selects one materialized member from a connector-sync alias group.
 * Row recency is authoritative because registry contracts can outlive the
 * mirror checkpoint that supplied the currently active rows.
 */
export function preferredPipelineConnectorSyncMirrorCandidate<Row extends { updatedAt: string }>(
  candidates: Array<PipelineConnectorSyncMirrorCandidate<Row>>
): PipelineConnectorSyncMirrorCandidate<Row> | undefined {
  return candidates
    .filter((candidate) => candidate.rows.length > 0)
    .sort((left, right) =>
      latestRowTimestamp(right.rows) - latestRowTimestamp(left.rows)
      || right.rows.length - left.rows.length
      || (Date.parse(right.sync.lastRunAt ?? "") || 0) - (Date.parse(left.sync.lastRunAt ?? "") || 0)
      || left.sync.id.localeCompare(right.sync.id)
    )[0];
}
