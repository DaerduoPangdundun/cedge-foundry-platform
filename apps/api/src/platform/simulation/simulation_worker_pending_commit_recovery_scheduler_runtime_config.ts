export const DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS = 60_000;
export const MIN_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS = 1_000;
export const MAX_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS = 3_600_000;

export interface SimulationWorkerPendingRecoveryRuntimeTimerRawConfig {
  enabled?: boolean | number | string | null;
  intervalMs?: number | string | null;
}

export type SimulationWorkerPendingRecoveryRuntimeTimerConfigSource = "default" | "input";

export interface SimulationWorkerPendingRecoveryRuntimeTimerConfigSources {
  enabled: SimulationWorkerPendingRecoveryRuntimeTimerConfigSource;
  intervalMs: SimulationWorkerPendingRecoveryRuntimeTimerConfigSource;
}

export interface SimulationWorkerPendingRecoveryRuntimeTimerConfig {
  enabled: boolean;
  intervalMs: number;
  sources: SimulationWorkerPendingRecoveryRuntimeTimerConfigSources;
  warnings: string[];
}

export function parseSimulationWorkerPendingRecoveryRuntimeTimerConfig(
  raw: SimulationWorkerPendingRecoveryRuntimeTimerRawConfig = {}
): SimulationWorkerPendingRecoveryRuntimeTimerConfig {
  const warnings: string[] = [];
  const parsedEnabled = parseEnabled(raw.enabled, warnings);
  const parsedInterval = parseInterval(raw.intervalMs, warnings);
  return {
    enabled: parsedEnabled.value,
    intervalMs: parsedInterval.value,
    sources: {
      enabled: parsedEnabled.source,
      intervalMs: parsedInterval.source
    },
    warnings: [...warnings]
  };
}

function parseEnabled(
  value: SimulationWorkerPendingRecoveryRuntimeTimerRawConfig["enabled"],
  warnings: string[]
): {
  source: SimulationWorkerPendingRecoveryRuntimeTimerConfigSource;
  value: boolean;
} {
  if (value === undefined || value === null || value === "") {
    return { source: "default", value: false };
  }
  if (typeof value === "boolean") {
    return { source: "input", value };
  }
  if (typeof value === "number") {
    if (value === 1) return { source: "input", value: true };
    if (value === 0) return { source: "input", value: false };
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "enabled", "on", "true", "yes"].includes(normalized)) {
      return { source: "input", value: true };
    }
    if (["0", "disabled", "false", "no", "off"].includes(normalized)) {
      return { source: "input", value: false };
    }
  }
  warnings.push("enabled must be a boolean or a recognized boolean string; defaulted to disabled");
  return { source: "default", value: false };
}

function parseInterval(
  value: SimulationWorkerPendingRecoveryRuntimeTimerRawConfig["intervalMs"],
  warnings: string[]
): {
  source: SimulationWorkerPendingRecoveryRuntimeTimerConfigSource;
  value: number;
} {
  if (value === undefined || value === null || value === "") {
    return {
      source: "default",
      value: DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS
    };
  }
  const parsed = typeof value === "number" ? value : Number(value.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    warnings.push("intervalMs must be a positive finite number; defaulted to safe interval");
    return {
      source: "default",
      value: DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS
    };
  }
  const integer = Math.floor(parsed);
  if (integer < MIN_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS) {
    warnings.push("intervalMs is below the minimum safe interval; clamped to minimum");
    return {
      source: "input",
      value: MIN_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS
    };
  }
  if (integer > MAX_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS) {
    warnings.push("intervalMs is above the maximum safe interval; clamped to maximum");
    return {
      source: "input",
      value: MAX_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS
    };
  }
  return { source: "input", value: integer };
}
