import assert from "node:assert/strict";
import test from "node:test";
import { simulationWorkerFleetSamplerHealth } from "./simulation_worker_fleet_sampler_health.js";
import { SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION } from "./simulation_worker_fleet_sampler_coordinator.js";

const base = {
  schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION,
  ownerId: "node-a",
  leaseToken: "lease-a",
  leaseAcquiredAt: "2026-07-23T02:00:00.000Z",
  leaseExpiresAt: "2026-07-23T02:02:00.000Z",
  inProgress: false,
  updatedAt: "2026-07-23T02:00:30.000Z",
  lastCompletedAt: "2026-07-23T02:00:30.000Z",
  lastFailedProjectCount: 0,
  lastSampledProjectCount: 2
} as const;

test("classifies fresh, partial, stale, failed, and expired lease sampler states", () => {
  assert.equal(simulationWorkerFleetSamplerHealth({ intervalMs: 60_000, now: "2026-07-23T02:01:00.000Z", state: base }).status, "healthy");
  assert.equal(simulationWorkerFleetSamplerHealth({ intervalMs: 60_000, now: "2026-07-23T02:01:00.000Z", state: { ...base, lastFailedProjectCount: 1 } }).reason, "partial_failure");
  assert.equal(simulationWorkerFleetSamplerHealth({ intervalMs: 60_000, now: "2026-07-23T02:03:00.001Z", state: base }).reason, "stale");
  assert.equal(simulationWorkerFleetSamplerHealth({ intervalMs: 60_000, now: "2026-07-23T02:01:00.000Z", state: { ...base, lastError: "offline" } }).reason, "failed");
  assert.equal(simulationWorkerFleetSamplerHealth({ intervalMs: 60_000, now: "2026-07-23T02:03:00.000Z", state: { ...base, inProgress: true } }).reason, "expired_lease");
});
