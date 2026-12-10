export interface PlanSimulationWorkerPendingRecoverySchedulerTickInput {
  enabled: boolean;
  inProgress?: boolean;
  intervalMs: number;
  lastCompletedAt?: string;
  lastStartedAt?: string;
  now: string;
}

export type SimulationWorkerPendingRecoverySchedulerTickDecision =
  | {
      kind: "disabled";
    }
  | {
      kind: "already_running";
      startedAt?: string;
    }
  | {
      kind: "run_once";
      reason: "interval_due" | "manual_interval" | "never_run";
    }
  | {
      kind: "wait";
      nextRunAt: string;
      remainingMs: number;
    };

export function planSimulationWorkerPendingRecoverySchedulerTick(
  input: PlanSimulationWorkerPendingRecoverySchedulerTickInput
): SimulationWorkerPendingRecoverySchedulerTickDecision {
  if (!input.enabled) {
    return { kind: "disabled" };
  }
  if (input.inProgress) {
    return {
      ...(input.lastStartedAt ? { startedAt: input.lastStartedAt } : {}),
      kind: "already_running"
    };
  }

  const intervalMs = normalizeIntervalMs(input.intervalMs);
  const lastCompletedAtMs = optionalTimestampMs(input.lastCompletedAt, "lastCompletedAt");
  if (lastCompletedAtMs === undefined) {
    return {
      kind: "run_once",
      reason: "never_run"
    };
  }
  if (intervalMs === 0) {
    return {
      kind: "run_once",
      reason: "manual_interval"
    };
  }

  const nowMs = requiredTimestampMs(input.now, "now");
  const nextRunAtMs = lastCompletedAtMs + intervalMs;
  if (nextRunAtMs <= nowMs) {
    return {
      kind: "run_once",
      reason: "interval_due"
    };
  }
  return {
    kind: "wait",
    nextRunAt: new Date(nextRunAtMs).toISOString(),
    remainingMs: nextRunAtMs - nowMs
  };
}

function normalizeIntervalMs(intervalMs: number): number {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return 0;
  return Math.floor(intervalMs);
}

function optionalTimestampMs(value: string | undefined, field: string): number | undefined {
  if (value === undefined) return undefined;
  return requiredTimestampMs(value, field);
}

function requiredTimestampMs(value: string, field: string): number {
  const timestampMs = Date.parse(value);
  if (!Number.isFinite(timestampMs)) {
    throw new Error(`simulation pending recovery scheduler ${field} must be a valid timestamp`);
  }
  return timestampMs;
}
