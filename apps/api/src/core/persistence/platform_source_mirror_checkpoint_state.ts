import type { DataConnectionSourceMirrorCheckpointRecord } from "#shared/data-connection";

export function mergeSourceMirrorCheckpointFromRun(
  current: DataConnectionSourceMirrorCheckpointRecord,
  projected: DataConnectionSourceMirrorCheckpointRecord
): DataConnectionSourceMirrorCheckpointRecord {
  const paused = current.status === "paused";
  const leased = current.status === "running" && Boolean(current.leaseOwner);
  if (!paused && !leased) return { ...projected, createdAt: current.createdAt };

  // Publication can commit before the worker observes a pause. Keep the receipt
  // and cursor while leaving execution ownership and control to the checkpoint worker.
  const completed = projected.status === "ready";
  const cursor = (completed ? projected.checkpoint : undefined) ?? current.checkpoint;
  return {
    ...current,
    ...projected,
    createdAt: current.createdAt,
    status: current.status,
    checkpoint: cursor,
    watermark: (completed ? projected.watermark : undefined) ?? current.watermark,
    replayFromCheckpoint: completed ? cursor ?? current.replayFromCheckpoint : current.replayFromCheckpoint,
    replayReason: current.replayReason,
    consecutiveFailures: current.consecutiveFailures,
    leaseOwner: current.leaseOwner,
    leaseExpiresAt: current.leaseExpiresAt,
    leaseToken: current.leaseToken,
    nextRunAt: current.nextRunAt,
    diagnostics: paused ? current.diagnostics : projected.diagnostics
  };
}
