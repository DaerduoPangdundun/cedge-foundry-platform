import type { SimulationWorkerFleetSamplerPublicState } from "./simulation_worker_fleet_sampler_coordinator.js";

export type SimulationWorkerFleetSamplerHealthStatus = "healthy" | "degraded" | "critical" | "unknown";

export interface SimulationWorkerFleetSamplerHealth {
  status: SimulationWorkerFleetSamplerHealthStatus;
  reason: "never_started" | "running" | "fresh" | "partial_failure" | "stale" | "failed" | "expired_lease";
  ageMs?: number;
  intervalMs: number;
  state?: SimulationWorkerFleetSamplerPublicState;
}

export function simulationWorkerFleetSamplerHealth(input: {
  intervalMs: number;
  now: string;
  state?: SimulationWorkerFleetSamplerPublicState;
}): SimulationWorkerFleetSamplerHealth {
  const intervalMs = input.state?.intervalMs ?? input.intervalMs;
  const nowMs = Date.parse(input.now);
  if (!Number.isFinite(nowMs)) throw new Error("fleet sampler health now is invalid");
  if (!Number.isInteger(intervalMs) || intervalMs < 10_000) {
    throw new Error("fleet sampler health intervalMs must be at least 10000");
  }
  const state = input.state;
  if (!state) return { status: "unknown", reason: "never_started", intervalMs };
  if (state.inProgress) {
    const expired = Date.parse(state.leaseExpiresAt) <= nowMs;
    return {
      status: expired ? "critical" : "healthy",
      reason: expired ? "expired_lease" : "running",
      intervalMs,
      state
    };
  }
  if (state.lastError) {
    return { status: "critical", reason: "failed", intervalMs, state };
  }
  if (!state.lastCompletedAt) {
    return { status: "unknown", reason: "never_started", intervalMs, state };
  }
  const ageMs = Math.max(0, nowMs - Date.parse(state.lastCompletedAt));
  if ((state.lastFailedProjectCount ?? 0) > 0) {
    return { status: "degraded", reason: "partial_failure", ageMs, intervalMs, state };
  }
  if (ageMs > intervalMs * 2) {
    return { status: "critical", reason: "stale", ageMs, intervalMs, state };
  }
  return { status: "healthy", reason: "fresh", ageMs, intervalMs, state };
}
