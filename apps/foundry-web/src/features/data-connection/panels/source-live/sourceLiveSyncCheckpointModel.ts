import type {
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSync
} from "#shared/data-connection";

export interface SourceLiveSyncCheckpointSummary {
  checkpointCount: number;
  cursor?: string;
  latest?: DataConnectionSourceMirrorCheckpointRecord;
  mirrorIds: string[];
  modes: string[];
  nextRunAt?: string;
  rowsMirrored?: number;
  resources: Array<{ resourceId: string; resourceType: string }>;
  statuses: string[];
  targetDatasets: string[];
  targetObjectTypeIds: string[];
}

export function sourceLiveSyncCheckpointSummary(
  sync: DataConnectionSync,
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): SourceLiveSyncCheckpointSummary | null {
  const matching = checkpoints
    .filter((checkpoint) => checkpoint.sourceId === (sync.connectorSourceId ?? sync.sourceId))
    .filter((checkpoint) => checkpointMatchesSync(sync, checkpoint));
  if (!matching.length) return null;

  const latest = latestCheckpointRecord(matching);
  if (!latest) return null;
  const current = currentCheckpointGeneration(matching, latest);
  return {
    checkpointCount: current.length,
    cursor: latest.checkpoint ?? latest.replayFromCheckpoint,
    latest,
    mirrorIds: unique(current.map((checkpoint) => checkpoint.mirrorId)),
    modes: latest.mode ? [latest.mode] : [],
    nextRunAt: earliestDefinedTimestamp(current.map((checkpoint) => checkpoint.nextRunAt)),
    rowsMirrored: sumDefined(current.map((checkpoint) => checkpoint.rowsMirrored)),
    resources: uniqueResources(current),
    statuses: latest.status ? [latest.status] : [],
    targetDatasets: unique(current.map((checkpoint) => checkpoint.targetDatasetId)),
    targetObjectTypeIds: unique(current.map((checkpoint) => checkpoint.targetObjectTypeId))
  };
}

function currentCheckpointGeneration(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  latest: DataConnectionSourceMirrorCheckpointRecord
): DataConnectionSourceMirrorCheckpointRecord[] {
  // A single connector run can materialize multiple target datasets. Each
  // artifact gets its own run id, while the persisted successful timestamp is
  // shared across the generation. Prefer that shared boundary so the UI does
  // not display only whichever artifact happens to sort last (for example,
  // 1 Users row instead of all 306 Principal rows).
  if (latest.lastSuccessfulRunAt) {
    const sameSuccessfulGeneration = checkpoints.filter((checkpoint) =>
      checkpoint.lastSuccessfulRunAt === latest.lastSuccessfulRunAt
    );
    if (sameSuccessfulGeneration.length) return sameSuccessfulGeneration;
  }
  if (latest.lastSuccessfulRunId) {
    return checkpoints.filter((checkpoint) => checkpoint.lastSuccessfulRunId === latest.lastSuccessfulRunId);
  }
  if (latest.resourceId && latest.resourceType) {
    return checkpoints.filter((checkpoint) =>
      checkpoint.resourceId === latest.resourceId && checkpoint.resourceType === latest.resourceType
    );
  }
  return checkpoints.filter((checkpoint) => checkpoint.mirrorId === latest.mirrorId);
}

function uniqueResources(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): Array<{ resourceId: string; resourceType: string }> {
  const resources = new Map<string, { resourceId: string; resourceType: string }>();
  for (const checkpoint of checkpoints) {
    const resourceId = checkpoint.resourceId?.trim();
    const resourceType = checkpoint.resourceType?.trim();
    if (!resourceId || !resourceType) continue;
    resources.set(`${resourceType}:${resourceId}`, { resourceId, resourceType });
  }
  return Array.from(resources.values());
}

function checkpointMatchesSync(
  sync: DataConnectionSync,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  const syncIds = [sync.id, sync.connectorSyncId ?? ""].map((value) => value.trim()).filter(Boolean);
  const refs = new Set([
    ...syncIds,
    sync.target,
    ...(sync.objectRefs ?? [])
  ].map((value) => value.trim()).filter(Boolean));
  return Boolean(
    (checkpoint.targetObjectTypeId && refs.has(checkpoint.targetObjectTypeId))
    || (checkpoint.targetDatasetId && refs.has(checkpoint.targetDatasetId))
    || (checkpoint.mirrorId && refs.has(checkpoint.mirrorId))
    || syncIds.some((syncId) => checkpoint.checkpointId === syncId || checkpoint.checkpointId.endsWith(`:${syncId}`))
  );
}

function latestCheckpointRecord(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionSourceMirrorCheckpointRecord | undefined {
  return [...checkpoints].sort((left, right) =>
    (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
    || (right.lastSuccessfulRunAt ?? "").localeCompare(left.lastSuccessfulRunAt ?? "")
    || right.checkpointId.localeCompare(left.checkpointId)
  )[0];
}

function earliestDefinedTimestamp(values: Array<string | undefined>): string | undefined {
  return values
    .filter((value): value is string => Boolean(value))
    .sort()[0];
}

function sumDefined(values: Array<number | undefined>): number | undefined {
  const defined = values.filter((value): value is number => typeof value === "number");
  if (!defined.length) return undefined;
  return defined.reduce((total, value) => total + value, 0);
}

function unique(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value))));
}
