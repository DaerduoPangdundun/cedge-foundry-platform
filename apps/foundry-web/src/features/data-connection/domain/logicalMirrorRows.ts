import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";

function logicalMirrorRowKey(row: DataConnectionMirroredDatasetRowRecord): string {
  const target = row.targetObjectTypeId ?? row.targetDatasetId ?? row.mirrorId;
  return `${row.sourceId}\u0000${target}\u0000${row.sourcePrimaryKey || row.rowId}`;
}

export function currentCheckpointSchemaReviews(
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionMirrorSchemaReviewRecord[] {
  const currentByIdentity = new Map<string, DataConnectionSourceMirrorCheckpointRecord>();
  for (const checkpoint of currentReadyMirrorCheckpoints(checkpoints)) {
    currentByIdentity.set(mirrorPublicationIdentity(checkpoint), checkpoint);
  }
  return reviews.filter((review) => {
    const checkpoint = currentByIdentity.get(mirrorPublicationIdentity(review));
    return Boolean(checkpoint && review.runId === checkpoint.lastSuccessfulRunId);
  });
}

function mirrorPublicationIdentity(value: {
  mirrorId: string;
  sourceId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
}): string {
  return [
    value.mirrorId,
    value.sourceId,
    value.projectId ?? "",
    value.resourceId ?? "",
    value.resourceType ?? "",
    value.targetDatasetId ?? "",
    value.targetObjectTypeId ?? ""
  ].join("\u0000");
}

function mirrorRowVersion(row: DataConnectionMirroredDatasetRowRecord): string {
  return `${row.updatedAt}\u0000${row.latestEventId}\u0000${row.rowId}`;
}

export function logicalActiveMirroredRows(
  rows: DataConnectionMirroredDatasetRowRecord[]
): DataConnectionMirroredDatasetRowRecord[] {
  const logicalRows = new Map<string, DataConnectionMirroredDatasetRowRecord>();
  for (const row of rows) {
    if (!row.active) continue;
    const key = logicalMirrorRowKey(row);
    const current = logicalRows.get(key);
    if (!current || mirrorRowVersion(row).localeCompare(mirrorRowVersion(current)) > 0) {
      logicalRows.set(key, row);
    }
  }
  return Array.from(logicalRows.values());
}

export function currentCheckpointMirroredRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionMirroredDatasetRowRecord[] {
  const currentCheckpoints = currentReadyMirrorCheckpoints(checkpoints);
  const latestByTarget = new Map<string, DataConnectionSourceMirrorCheckpointRecord>();
  for (const checkpoint of currentCheckpoints) {
    const target = checkpoint.targetObjectTypeId ?? checkpoint.targetDatasetId;
    if (target) latestByTarget.set(`${checkpoint.sourceId}\u0000${target}`, checkpoint);
  }
  return logicalActiveMirroredRows(rows.filter((row) => {
    const target = row.targetObjectTypeId ?? row.targetDatasetId;
    if (!target) return false;
    const checkpoint = latestByTarget.get(`${row.sourceId}\u0000${target}`);
    if (!checkpoint || row.lastRunId !== checkpoint.lastSuccessfulRunId) return false;
    if (row.mirrorId !== checkpoint.mirrorId) return false;
    return Boolean(
      row.resourceId
      && row.resourceType
      && row.resourceId === checkpoint.resourceId
      && row.resourceType === checkpoint.resourceType
    );
  }));
}

export function currentReadyMirrorCheckpoints(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionSourceMirrorCheckpointRecord[] {
  const latestByTarget = new Map<string, DataConnectionSourceMirrorCheckpointRecord>();
  for (const checkpoint of checkpoints) {
    if (checkpoint.status !== "ready" || !checkpoint.lastSuccessfulRunId) continue;
    const target = checkpoint.targetObjectTypeId ?? checkpoint.targetDatasetId;
    if (!target) continue;
    const key = `${checkpoint.sourceId}\u0000${target}`;
    const current = latestByTarget.get(key);
    if (!current || checkpointVersion(checkpoint).localeCompare(checkpointVersion(current)) > 0) {
      latestByTarget.set(key, checkpoint);
    }
  }
  return Array.from(latestByTarget.values());
}

function checkpointVersion(checkpoint: DataConnectionSourceMirrorCheckpointRecord): string {
  return `${checkpoint.updatedAt}\u0000${checkpoint.lastSuccessfulRunAt ?? ""}\u0000${checkpoint.checkpointId}`;
}
