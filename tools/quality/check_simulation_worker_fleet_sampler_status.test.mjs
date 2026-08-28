import assert from "node:assert/strict";
import test from "node:test";
import { publicFleetSamplerStatus } from "./check_simulation_worker_fleet_sampler_status.mjs";

test("removes the fencing token from the operator status projection", () => {
  const result = publicFleetSamplerStatus({
    status: "healthy",
    reason: "fresh",
    intervalMs: 60_000,
    state: {
      schemaVersion: "platform.simulation-worker-fleet-sampler-state/v1",
      ownerId: "node-a",
      consecutiveFailures: 2,
      leaseToken: "secret-fencing-token",
      leaseAcquiredAt: "2026-07-23T03:00:00.000Z",
      leaseExpiresAt: "2026-07-23T03:02:00.000Z",
      inProgress: false,
      nextEligibleAt: "2026-07-23T03:02:00.000Z",
      updatedAt: "2026-07-23T03:00:01.000Z"
    }
  });
  assert.equal(result.state.ownerId, "node-a");
  assert.equal(result.state.consecutiveFailures, 2);
  assert.equal(result.state.nextEligibleAt, "2026-07-23T03:02:00.000Z");
  assert.equal("leaseToken" in result.state, false);
});
