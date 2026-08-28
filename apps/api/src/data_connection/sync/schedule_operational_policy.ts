import type {
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncScheduleStatus
} from "#shared/data-connection";
import { nextDataConnectionCadenceRunAt } from "./cadence.js";

const MAX_SYNC_SCHEDULE_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

export class DataConnectionSyncScheduleError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function normalizeOperationalPolicy(
  value: DataConnectionSyncScheduleOperationalPolicy | undefined,
  intervalMs: number,
  transactionType: DataConnectionSyncScheduleRecord["transactionType"]
): DataConnectionSyncScheduleOperationalPolicy | undefined {
  if (!value) return undefined;
  if (typeof value !== "object") {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule operationalPolicy must be an object.", 400);
  }
  const ingestionSemantics = value.ingestionSemantics;
  if (!["snapshot_polling", "incremental_polling", "change_data_capture"].includes(ingestionSemantics)) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule ingestionSemantics is invalid.", 400);
  }
  if (ingestionSemantics === "snapshot_polling" && transactionType && transactionType !== "snapshot") {
    throw new DataConnectionSyncScheduleError(
      "Data Connection snapshot_polling operational policy requires transactionType snapshot.",
      400
    );
  }
  if (
    (ingestionSemantics === "incremental_polling" || ingestionSemantics === "change_data_capture")
    && transactionType !== "append"
    && transactionType !== "update"
  ) {
    throw new DataConnectionSyncScheduleError(
      `Data Connection ${ingestionSemantics} operational policy requires transactionType append or update.`,
      400
    );
  }
  const eventTime = value.eventTime;
  if (!eventTime || typeof eventTime !== "object" || !["processing_time", "source_event_time"].includes(eventTime.mode)) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule eventTime policy is invalid.", 400);
  }
  const normalizedEventTime: DataConnectionSyncScheduleOperationalPolicy["eventTime"] = eventTime.mode === "processing_time"
    ? { mode: "processing_time" }
    : {
        mode: "source_event_time",
        field: cleanRequiredString(eventTime.field, "operationalPolicy.eventTime.field"),
        maxLatenessSeconds: boundedPolicyInteger(
          eventTime.maxLatenessSeconds,
          "operationalPolicy.eventTime.maxLatenessSeconds",
          0,
          90 * 24 * 60 * 60
        )
      };
  const freshness = value.freshnessObjective;
  if (!freshness || freshness.kind !== "internal_slo" || typeof freshness.upstreamSlaVerified !== "boolean") {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule freshnessObjective is invalid.", 400);
  }
  const maxDataAgeSeconds = boundedPolicyInteger(
    freshness.maxDataAgeSeconds,
    "operationalPolicy.freshnessObjective.maxDataAgeSeconds",
    60,
    365 * 24 * 60 * 60
  );
  if (intervalMs > maxDataAgeSeconds * 1000) {
    throw new DataConnectionSyncScheduleError(
      "Data Connection sync schedule interval cannot exceed its internal freshness objective.",
      400
    );
  }
  const upstreamSlaEvidence = cleanString(freshness.upstreamSlaEvidence);
  if (freshness.upstreamSlaVerified && !upstreamSlaEvidence) {
    throw new DataConnectionSyncScheduleError(
      "A verified upstream SLA requires operationalPolicy.freshnessObjective.upstreamSlaEvidence.",
      400
    );
  }
  const executionBudget = value.executionBudget;
  if (!executionBudget || typeof executionBudget !== "object") {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule executionBudget is required.", 400);
  }
  const failurePolicy = value.failurePolicy;
  if (!failurePolicy || typeof failurePolicy !== "object") {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule failurePolicy is required.", 400);
  }
  const initialBackoffMs = boundedPolicyInteger(
    failurePolicy.initialBackoffMs,
    "operationalPolicy.failurePolicy.initialBackoffMs",
    1_000,
    MAX_SYNC_SCHEDULE_INTERVAL_MS
  );
  const maxBackoffMs = boundedPolicyInteger(
    failurePolicy.maxBackoffMs,
    "operationalPolicy.failurePolicy.maxBackoffMs",
    initialBackoffMs,
    MAX_SYNC_SCHEDULE_INTERVAL_MS
  );
  const normalizedRetention = value.retention === undefined
    ? undefined
    : normalizeRetentionDeclaration(value.retention);
  return {
    ingestionSemantics,
    eventTime: normalizedEventTime,
    freshnessObjective: {
      kind: "internal_slo",
      maxDataAgeSeconds,
      upstreamSlaVerified: freshness.upstreamSlaVerified,
      ...(upstreamSlaEvidence ? { upstreamSlaEvidence } : {})
    },
    executionBudget: {
      maxConnectorCalls: boundedPolicyInteger(
        executionBudget.maxConnectorCalls,
        "operationalPolicy.executionBudget.maxConnectorCalls",
        1,
        100_000
      ),
      maxWallClockMs: boundedPolicyInteger(
        executionBudget.maxWallClockMs,
        "operationalPolicy.executionBudget.maxWallClockMs",
        1_000,
        24 * 60 * 60 * 1000
      )
    },
    failurePolicy: {
      maxConsecutiveFailures: boundedPolicyInteger(
        failurePolicy.maxConsecutiveFailures,
        "operationalPolicy.failurePolicy.maxConsecutiveFailures",
        1,
        100
      ),
      initialBackoffMs,
      maxBackoffMs
    },
    ...(normalizedRetention ? { retention: normalizedRetention } : {})
  };
}

function normalizeRetentionDeclaration(value: NonNullable<DataConnectionSyncScheduleOperationalPolicy["retention"]>) {
  if (!value || typeof value !== "object") {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule operationalPolicy.retention must be an object.", 400);
  }
  const policyId = cleanRequiredString(value.policyId, "operationalPolicy.retention.policyId");
  const generationRetentionDays = boundedPolicyInteger(
    value.generationRetentionDays,
    "operationalPolicy.retention.generationRetentionDays",
    1,
    3_650
  );
  const governanceRetentionDays = boundedPolicyInteger(
    value.governanceRetentionDays,
    "operationalPolicy.retention.governanceRetentionDays",
    1,
    3_650
  );
  if (value.mode !== "declared") {
    throw new DataConnectionSyncScheduleError(
      "Data Connection sync schedule operationalPolicy.retention.mode must be declared.",
      400
    );
  }
  if (value.activeGenerationProtection !== true || value.archiveRequired !== true) {
    throw new DataConnectionSyncScheduleError(
      "Data Connection retention declarations must protect the active generation and require archive-before-delete.",
      400
    );
  }
  return {
    mode: "declared" as const,
    policyId,
    generationRetentionDays,
    governanceRetentionDays,
    activeGenerationProtection: true as const,
    archiveRequired: true as const
  };
}

function boundedPolicyInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new DataConnectionSyncScheduleError(
      `Data Connection sync schedule ${field} must be an integer between ${minimum} and ${maximum}.`,
      400
    );
  }
  return parsed;
}

export interface OperationalScheduleOutcome {
  status: DataConnectionSyncScheduleStatus;
  nextRunAt: string;
  blockerKind?: DataConnectionSyncScheduleRecord["blockerKind"];
  consecutiveFailures?: number;
  lastFailureAt?: string;
  circuitDiagnostic?: string;
}

export function successfulOperationalOutcome(
  schedule: DataConnectionSyncScheduleRecord,
  now: Date,
  cadenceOffsetMs: number
): OperationalScheduleOutcome {
  const nextRunAt = nextDataConnectionCadenceRunAt(
    schedule.nextRunAt,
    now.toISOString(),
    schedule.intervalMs
  );
  return {
    status: "active",
    nextRunAt: cadenceOffsetMs > 0
      ? new Date(Date.parse(nextRunAt) + cadenceOffsetMs).toISOString()
      : nextRunAt
  };
}

export function dataConnectionScheduleCadenceOffsets(
  schedules: Array<Pick<DataConnectionSyncScheduleRecord, "scheduleId" | "intervalMs" | "nextRunAt">>
): Map<string, number> {
  const groups = new Map<string, Array<Pick<DataConnectionSyncScheduleRecord, "scheduleId" | "intervalMs" | "nextRunAt">>>();
  for (const schedule of schedules) {
    const key = `${schedule.intervalMs}\u0000${schedule.nextRunAt}`;
    const group = groups.get(key) ?? [];
    group.push(schedule);
    groups.set(key, group);
  }
  const offsets = new Map<string, number>();
  for (const group of groups.values()) {
    const sorted = [...group].sort((left, right) => left.scheduleId.localeCompare(right.scheduleId));
    if (sorted.length === 1) {
      offsets.set(sorted[0]!.scheduleId, 0);
      continue;
    }
    const intervalMs = sorted[0]!.intervalMs;
    const spacingMs = Math.max(1, Math.min(30_000, Math.floor(intervalMs / (sorted.length + 1))));
    sorted.forEach((schedule, index) => offsets.set(schedule.scheduleId, index * spacingMs));
  }
  return offsets;
}

export function failedOperationalOutcome(
  schedule: DataConnectionSyncScheduleRecord,
  now: Date,
  _diagnostics: string[]
): OperationalScheduleOutcome {
  const policy = schedule.operationalPolicy;
  if (!policy) {
    return {
      status: "active",
      nextRunAt: nextScheduledRunAt(now, schedule.intervalMs)
    };
  }
  const consecutiveFailures = (schedule.consecutiveFailures ?? 0) + 1;
  const exponent = Math.min(consecutiveFailures - 1, 30);
  const backoffMs = Math.min(
    policy.failurePolicy.initialBackoffMs * (2 ** exponent),
    policy.failurePolicy.maxBackoffMs
  );
  const circuitOpen = consecutiveFailures >= policy.failurePolicy.maxConsecutiveFailures;
  return {
    status: circuitOpen ? "blocked" : "active",
    ...(circuitOpen ? { blockerKind: "operational_policy" as const } : {}),
    nextRunAt: nextScheduledRunAt(now, backoffMs),
    consecutiveFailures,
    lastFailureAt: now.toISOString(),
    ...(circuitOpen
      ? {
          circuitDiagnostic: `Operational policy circuit opened after ${consecutiveFailures} consecutive failures; operator review is required before reactivation.`
        }
      : {})
  };
}

export function withoutOperationalFailureState(
  schedule: DataConnectionSyncScheduleRecord
): DataConnectionSyncScheduleRecord {
  const {
    consecutiveFailures: _consecutiveFailures,
    lastFailureAt: _lastFailureAt,
    blockerKind,
    ...rest
  } = schedule;
  return {
    ...rest,
    ...(blockerKind === "kernel_read" ? { blockerKind } : {})
  };
}

function nextScheduledRunAt(now: Date, intervalMs: number): string {
  return new Date(now.getTime() + intervalMs).toISOString();
}

function cleanRequiredString(value: unknown, field: string): string {
  const trimmed = cleanString(value);
  if (!trimmed) throw new DataConnectionSyncScheduleError(`Data Connection sync schedule ${field} is required.`, 400);
  return trimmed;
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
