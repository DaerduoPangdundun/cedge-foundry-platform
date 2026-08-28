import type { SimulationWorkerFleetSamplerOutcome } from "./simulation_worker_fleet_sampler.js";
import type { SimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";
import {
  simulationWorkerFleetSamplerHealth,
  type SimulationWorkerFleetSamplerHealth
} from "./simulation_worker_fleet_sampler_health.js";

export interface SimulationWorkerFleetSamplerTimerHandle { cancel(): void }
export interface SimulationWorkerFleetSamplerTimerDriver {
  schedule(intervalMs: number, task: () => void): SimulationWorkerFleetSamplerTimerHandle;
}

export interface SimulationWorkerFleetSamplerRuntimeStatus {
  enabled: boolean;
  inFlight: boolean;
  intervalMs: number;
  maxBackoffMs: number;
  cyclesCompleted: number;
  cyclesDeferred: number;
  cyclesFailed: number;
  cyclesSkipped: number;
  consecutiveFailures: number;
  lastFailedProjectCount?: number;
  lastSampledProjectCount?: number;
  lastCompletedAt?: string;
  lastError?: string;
  lastStartedAt?: string;
  nextEligibleAt?: string;
  startedAt?: string;
  stoppedAt?: string;
}

export interface SimulationWorkerFleetSamplerRuntime {
  health(): Promise<SimulationWorkerFleetSamplerHealth>;
  start(): SimulationWorkerFleetSamplerRuntimeStatus;
  status(): SimulationWorkerFleetSamplerRuntimeStatus;
  stop(): Promise<SimulationWorkerFleetSamplerRuntimeStatus>;
  trigger(): Promise<void>;
}

export function createSimulationWorkerFleetSamplerRuntime(input: {
  coordinator: SimulationWorkerFleetSamplerCoordinator;
  enabled: boolean;
  intervalMs: number;
  maxBackoffMs?: number;
  now: () => string;
  run: (now: string) => Promise<SimulationWorkerFleetSamplerOutcome>;
  timer: SimulationWorkerFleetSamplerTimerDriver;
}): SimulationWorkerFleetSamplerRuntime {
  const maxBackoffMs = input.maxBackoffMs ?? Math.min(input.intervalMs * 8, 3_600_000);
  if (!Number.isInteger(maxBackoffMs) || maxBackoffMs < input.intervalMs || maxBackoffMs > 3_600_000) {
    throw new Error("fleet sampler maxBackoffMs must cover one interval and remain at most 3600000");
  }
  let timerHandle: SimulationWorkerFleetSamplerTimerHandle | undefined;
  let current: Promise<void> | undefined;
  let cyclesCompleted = 0;
  let cyclesDeferred = 0;
  let cyclesFailed = 0;
  let cyclesSkipped = 0;
  let consecutiveFailures = 0;
  let lastFailedProjectCount: number | undefined;
  let lastSampledProjectCount: number | undefined;
  let inFlight = false;
  let lastCompletedAt: string | undefined;
  let lastError: string | undefined;
  let lastStartedAt: string | undefined;
  let nextEligibleAt: string | undefined;
  let startedAt: string | undefined;
  let stoppedAt: string | undefined;

  function status(): SimulationWorkerFleetSamplerRuntimeStatus {
    return clean({ enabled: input.enabled, inFlight, intervalMs: input.intervalMs, maxBackoffMs,
      cyclesCompleted, cyclesDeferred, cyclesFailed, cyclesSkipped, consecutiveFailures,
      lastCompletedAt, lastError, lastFailedProjectCount, lastSampledProjectCount,
      lastStartedAt, nextEligibleAt, startedAt, stoppedAt });
  }

  async function trigger(): Promise<void> {
    if (!input.enabled || stoppedAt) return;
    const triggerAt = input.now();
    if (nextEligibleAt && Date.parse(triggerAt) < Date.parse(nextEligibleAt)) {
      cyclesDeferred += 1;
      return;
    }
    if (inFlight) {
      await current;
      return;
    }
    inFlight = true;
    lastStartedAt = triggerAt;
    lastError = undefined;
    current = input.run(lastStartedAt)
      .then((outcome) => {
        if (outcome.kind === "skipped") cyclesSkipped += 1;
        else {
          cyclesCompleted += 1;
          lastFailedProjectCount = outcome.projects.filter((project) => project.status === "failed").length;
          lastSampledProjectCount = outcome.projects.filter((project) => project.status === "recorded").length;
          if (lastFailedProjectCount > 0) {
            registerFailure(`${lastFailedProjectCount} fleet sampler project(s) failed`, lastStartedAt!);
          } else {
            resetBackoff();
          }
        }
      })
      .catch((error: unknown) => {
        cyclesFailed += 1;
        registerFailure(errorMessage(error), lastStartedAt!);
      })
      .finally(() => {
        lastCompletedAt = input.now();
        inFlight = false;
        current = undefined;
      });
    await current;
  }

  return {
    async health() {
      return simulationWorkerFleetSamplerHealth({
        intervalMs: input.intervalMs,
        now: input.now(),
        state: await input.coordinator.read()
      });
    },
    start() {
      if (startedAt && !stoppedAt) return status();
      startedAt = input.now();
      stoppedAt = undefined;
      if (input.enabled) {
        timerHandle = input.timer.schedule(input.intervalMs, () => { void trigger(); });
        void trigger();
      }
      return status();
    },
    status,
    async stop() {
      if (!stoppedAt) {
        stoppedAt = input.now();
        timerHandle?.cancel();
      }
      await current;
      return status();
    },
    trigger
  };

  function registerFailure(message: string, failedAt: string): void {
    consecutiveFailures += 1;
    lastError = message.slice(0, 500);
    const delayMs = Math.min(input.intervalMs * (2 ** Math.min(consecutiveFailures - 1, 20)), maxBackoffMs);
    nextEligibleAt = new Date(Date.parse(failedAt) + delayMs).toISOString();
  }

  function resetBackoff(): void {
    consecutiveFailures = 0;
    lastError = undefined;
    nextEligibleAt = undefined;
  }
}

export function createNodeSimulationWorkerFleetSamplerTimerDriver(): SimulationWorkerFleetSamplerTimerDriver {
  return {
    schedule(intervalMs, task) {
      const handle = globalThis.setInterval(task, intervalMs);
      return { cancel: () => globalThis.clearInterval(handle) };
    }
  };
}

function clean(value: SimulationWorkerFleetSamplerRuntimeStatus): SimulationWorkerFleetSamplerRuntimeStatus {
  return {
    enabled: value.enabled,
    inFlight: value.inFlight,
    intervalMs: value.intervalMs,
    maxBackoffMs: value.maxBackoffMs,
    cyclesCompleted: value.cyclesCompleted, cyclesDeferred: value.cyclesDeferred,
    cyclesFailed: value.cyclesFailed, cyclesSkipped: value.cyclesSkipped,
    consecutiveFailures: value.consecutiveFailures,
    ...(value.lastCompletedAt ? { lastCompletedAt: value.lastCompletedAt } : {}),
    ...(value.lastError ? { lastError: value.lastError } : {}),
    ...(value.lastFailedProjectCount !== undefined ? { lastFailedProjectCount: value.lastFailedProjectCount } : {}),
    ...(value.lastSampledProjectCount !== undefined ? { lastSampledProjectCount: value.lastSampledProjectCount } : {}),
    ...(value.lastStartedAt ? { lastStartedAt: value.lastStartedAt } : {}),
    ...(value.nextEligibleAt ? { nextEligibleAt: value.nextEligibleAt } : {}),
    ...(value.startedAt ? { startedAt: value.startedAt } : {}),
    ...(value.stoppedAt ? { stoppedAt: value.stoppedAt } : {})
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
