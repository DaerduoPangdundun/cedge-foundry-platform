import { randomUUID } from "node:crypto";
import {
  SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION,
  type SimulationWorkerFleetSamplerLease,
  type SimulationWorkerFleetSamplerPublicState,
  type SimulationWorkerFleetSamplerState
} from "#shared/simulation";

export {
  SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION,
  type SimulationWorkerFleetSamplerLease,
  type SimulationWorkerFleetSamplerPublicState,
  type SimulationWorkerFleetSamplerState
} from "#shared/simulation";

export interface SimulationWorkerFleetSamplerCoordinator {
  acquire(input: {
    intervalMs: number;
    leaseMs: number;
    now: string;
    ownerId: string;
  }): Promise<
    | { acquired: true; state: SimulationWorkerFleetSamplerLease }
    | { acquired: false; reason: "lease_held" | "backoff"; state?: SimulationWorkerFleetSamplerPublicState }
  >;
  complete(input: {
    completedAt: string;
    failedProjectCount: number;
    leaseToken: string;
    sampledProjectCount: number;
  }): Promise<SimulationWorkerFleetSamplerPublicState | undefined>;
  fail(input: {
    error: string;
    failedAt: string;
    leaseToken: string;
  }): Promise<SimulationWorkerFleetSamplerPublicState | undefined>;
  read(): Promise<SimulationWorkerFleetSamplerPublicState | undefined>;
}

export function createMemorySimulationWorkerFleetSamplerCoordinator(): SimulationWorkerFleetSamplerCoordinator {
  let state: SimulationWorkerFleetSamplerLease | undefined;
  return {
    async acquire(input) {
      validateAcquire(input);
      if (state?.inProgress && Date.parse(state.leaseExpiresAt) > Date.parse(input.now)) {
        return { acquired: false, reason: "lease_held", state: simulationWorkerFleetSamplerPublicState(state) };
      }
      if (state?.nextEligibleAt && Date.parse(state.nextEligibleAt) > Date.parse(input.now)) {
        return { acquired: false, reason: "backoff", state: simulationWorkerFleetSamplerPublicState(state) };
      }
      state = leaseState(input, state);
      return { acquired: true, state: clone(state) };
    },
    async complete(input) {
      if (!state?.inProgress || state.leaseToken !== input.leaseToken) return undefined;
      state = completedState(state, input);
      return simulationWorkerFleetSamplerPublicState(state);
    },
    async fail(input) {
      if (!state?.inProgress || state.leaseToken !== input.leaseToken) return undefined;
      state = failedState(state, input);
      return simulationWorkerFleetSamplerPublicState(state);
    },
    async read() {
      return state ? simulationWorkerFleetSamplerPublicState(state) : undefined;
    }
  };
}

export function simulationWorkerFleetSamplerPublicState(
  state: SimulationWorkerFleetSamplerState
): SimulationWorkerFleetSamplerPublicState {
  const { ownerId: _ownerId, ...safe } = clone(state) as SimulationWorkerFleetSamplerState & { leaseToken?: string };
  delete safe.leaseToken;
  return safe;
}

export function completedState(
  state: SimulationWorkerFleetSamplerLease,
  input: { completedAt: string; failedProjectCount: number; sampledProjectCount: number }
): SimulationWorkerFleetSamplerLease {
  const consecutiveFailures = input.failedProjectCount > 0 ? (state.consecutiveFailures ?? 0) + 1 : 0;
  return {
        ...state,
        consecutiveFailures,
        inProgress: false,
        lastCompletedAt: input.completedAt,
        lastError: undefined,
        lastFailedProjectCount: input.failedProjectCount,
        lastSampledProjectCount: input.sampledProjectCount,
        nextEligibleAt: consecutiveFailures > 0
          ? retryAt(input.completedAt, state.intervalMs, consecutiveFailures)
          : undefined,
        updatedAt: input.completedAt
      };
}

export function failedState(
  state: SimulationWorkerFleetSamplerLease,
  input: { error: string; failedAt: string }
): SimulationWorkerFleetSamplerLease {
  const consecutiveFailures = (state.consecutiveFailures ?? 0) + 1;
  return {
        ...state,
        consecutiveFailures,
        inProgress: false,
        lastError: input.error.slice(0, 500),
        nextEligibleAt: retryAt(input.failedAt, state.intervalMs, consecutiveFailures),
        updatedAt: input.failedAt
      };
}

export function leaseState(input: {
  intervalMs: number;
  leaseMs: number;
  now: string;
  ownerId: string;
  leaseToken?: string;
}, previous?: SimulationWorkerFleetSamplerLease): SimulationWorkerFleetSamplerLease {
  validateAcquire(input);
  return {
    ...(previous ? clone(previous) : {}),
    schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION,
    ownerId: input.ownerId.trim(),
    leaseToken: input.leaseToken ?? randomUUID(),
    leaseAcquiredAt: input.now,
    leaseExpiresAt: new Date(Date.parse(input.now) + input.leaseMs).toISOString(),
    intervalMs: input.intervalMs,
    inProgress: true,
    updatedAt: input.now
  };
}

function retryAt(timestamp: string, intervalMs = 60_000, consecutiveFailures: number): string {
  const delayMs = Math.min(intervalMs * (2 ** Math.min(consecutiveFailures - 1, 20)), 3_600_000);
  return new Date(Date.parse(timestamp) + delayMs).toISOString();
}

function validateAcquire(input: { intervalMs: number; leaseMs: number; now: string; ownerId: string }): void {
  if (!input.ownerId.trim()) throw new Error("fleet sampler ownerId is required");
  if (!Number.isFinite(Date.parse(input.now))) throw new Error("fleet sampler now is invalid");
  if (!Number.isInteger(input.leaseMs) || input.leaseMs < 10_000 || input.leaseMs > 900_000) {
    throw new Error("fleet sampler leaseMs must be between 10000 and 900000");
  }
  if (!Number.isInteger(input.intervalMs) || input.intervalMs < 10_000 || input.intervalMs > input.leaseMs) {
    throw new Error("fleet sampler intervalMs must be between 10000 and leaseMs");
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
