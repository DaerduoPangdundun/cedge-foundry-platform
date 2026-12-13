import type { DataConnectionSourceMirrorGovernanceSummary, DataConnectionSourceMirrorHealthSummary } from "#shared/data-connection";
import { iso } from "../platform_persistence_postgres_model.js";

export function sourceMirrorHealthSummaryFromRow(row: Record<string, unknown>): DataConnectionSourceMirrorHealthSummary {
  return {
    totalMirrors: postgresInt(row.total_mirrors),
    healthyMirrors: postgresInt(row.healthy_mirrors),
    runningMirrors: postgresInt(row.running_mirrors),
    laggingMirrors: postgresInt(row.lagging_mirrors),
    failedMirrors: postgresInt(row.failed_mirrors),
    pausedMirrors: postgresInt(row.paused_mirrors),
    staleMirrors: postgresInt(row.stale_mirrors),
    ...(row.max_lag_seconds !== null && row.max_lag_seconds !== undefined
      ? { maxLagSeconds: postgresInt(row.max_lag_seconds) }
      : {}),
    ...timestampField("latestSuccessfulRunAt", row.latest_successful_run_at),
    checkpoints: {
      total: postgresInt(row.checkpoint_total),
      ready: postgresInt(row.checkpoint_ready),
      running: postgresInt(row.checkpoint_running),
      replayRequired: postgresInt(row.checkpoint_replay_required),
      blocked: postgresInt(row.checkpoint_blocked),
      paused: postgresInt(row.checkpoint_paused),
      due: postgresInt(row.checkpoint_due),
      retryDue: postgresInt(row.checkpoint_retry_due),
      retryWaiting: postgresInt(row.checkpoint_retry_waiting),
      circuitOpen: postgresInt(row.checkpoint_circuit_open),
      activeLeases: postgresInt(row.checkpoint_active_leases),
      expiredLeases: postgresInt(row.checkpoint_expired_leases),
      maxConsecutiveFailures: postgresInt(row.checkpoint_max_consecutive_failures),
      ...timestampField("latestSuccessfulRunAt", row.checkpoint_latest_successful_run_at)
    },
    schemaReviews: {
      pending: postgresInt(row.pending_schema_reviews),
      changed: postgresInt(row.changed_schema_reviews),
      ...timestampField("latestPendingRequestedAt", row.latest_pending_schema_review_at)
    },
    syncSchedules: {
      total: postgresInt(row.sync_schedule_total),
      active: postgresInt(row.sync_schedule_active),
      paused: postgresInt(row.sync_schedule_paused),
      blocked: postgresInt(row.sync_schedule_blocked),
      due: postgresInt(row.sync_schedule_due),
      maxConsecutiveFailures: postgresInt(row.sync_schedule_max_consecutive_failures),
      ...timestampField("latestRunAt", row.sync_schedule_latest_run_at),
      ...timestampField("latestFailureAt", row.sync_schedule_latest_failure_at)
    }
  };
}

export function sourceMirrorGovernanceSummaryFromRow(row: Record<string, unknown>): DataConnectionSourceMirrorGovernanceSummary {
  return {
    mirrors: sourceMirrorHealthSummaryFromRow(row),
    schemaReviews: {
      total: postgresInt(row.total_schema_reviews),
      pending: postgresInt(row.pending_schema_reviews),
      approved: postgresInt(row.approved_schema_reviews),
      rejected: postgresInt(row.rejected_schema_reviews),
      superseded: postgresInt(row.superseded_schema_reviews),
      changed: postgresInt(row.changed_schema_reviews),
      ...timestampField("latestPendingRequestedAt", row.latest_pending_schema_review_at),
      ...timestampField("latestDecidedAt", row.latest_decided_schema_review_at)
    },
    schemaSnapshots: {
      total: postgresInt(row.total_schema_snapshots),
      changed: postgresInt(row.changed_schema_snapshots),
      unchanged: postgresInt(row.unchanged_schema_snapshots),
      firstSeen: postgresInt(row.first_seen_schema_snapshots),
      artifactCount: postgresInt(row.schema_snapshot_artifact_count),
      fieldCount: postgresInt(row.schema_snapshot_field_count),
      ...timestampField("latestRecordedAt", row.latest_schema_snapshot_recorded_at)
    }
  };
}

export function postgresSummaryInteger(value: unknown, label: string): number {
  const parsed = typeof value === "bigint" ? Number(value) : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`PostgreSQL ${label} is outside the supported non-negative safe-integer range`);
  }
  return parsed;
}

function postgresInt(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number.parseInt(value, 10) || 0;
  return 0;
}

export function timestampField<K extends string>(key: K, value: unknown): Partial<Record<K, string>> {
  if (!(value instanceof Date) && typeof value !== "string") return {};
  return { [key]: iso(value) } as Record<K, string>;
}

export function normalizedSourceMirrorStaleAfterSeconds(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 24 * 60 * 60;
  return Math.max(60, Math.min(Math.floor(value), 90 * 24 * 60 * 60));
}
