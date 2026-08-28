import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";

describe("simulation worker fleet sampler coordinator", () => {
  it("elects one owner, permits expiry takeover, and fences stale completion", async () => {
    const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
    const first = await coordinator.acquire({ ownerId: "node-a", now: "2026-07-23T01:00:00.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(first.acquired, true);
    if (!first.acquired) assert.fail("first owner did not acquire the sampler lease");
    const blocked = await coordinator.acquire({ ownerId: "node-b", now: "2026-07-23T01:00:30.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(blocked.acquired, false);
    assert.equal("ownerId" in (blocked.state ?? {}), false);
    assert.equal("leaseToken" in (blocked.state ?? {}), false);

    const takeover = await coordinator.acquire({ ownerId: "node-b", now: "2026-07-23T01:01:01.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(takeover.acquired, true);
    assert.equal(takeover.state?.ownerId, "node-b");
    assert.equal(await coordinator.complete({
      completedAt: "2026-07-23T01:01:02.000Z",
      failedProjectCount: 0,
      leaseToken: first.state!.leaseToken,
      sampledProjectCount: 1
    }), undefined);
    const completed = await coordinator.complete({
      completedAt: "2026-07-23T01:01:03.000Z",
      failedProjectCount: 0,
      leaseToken: takeover.state!.leaseToken,
      sampledProjectCount: 2
    });
    assert.equal(completed?.inProgress, false);
    assert.equal(completed?.lastSampledProjectCount, 2);
  });

  it("persists distributed backoff and resets it only after a healthy completion", async () => {
    const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
    const first = await coordinator.acquire({ ownerId: "node-a", now: "2026-07-23T01:00:00.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    if (!first.acquired) assert.fail("first owner did not acquire the sampler lease");
    const partial = await coordinator.complete({
      completedAt: "2026-07-23T01:00:01.000Z",
      failedProjectCount: 1,
      leaseToken: first.state!.leaseToken,
      sampledProjectCount: 2
    });
    assert.equal(partial?.consecutiveFailures, 1);
    assert.equal(partial?.nextEligibleAt, "2026-07-23T01:01:01.000Z");
    const blocked = await coordinator.acquire({ ownerId: "node-b", now: "2026-07-23T01:00:30.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(blocked.acquired, false);
    assert.equal(blocked.reason, "backoff");
    const retry = await coordinator.acquire({ ownerId: "node-b", now: "2026-07-23T01:01:01.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    assert.equal(retry.acquired, true);
    assert.equal(retry.state?.consecutiveFailures, 1);
    const healthy = await coordinator.complete({
      completedAt: "2026-07-23T01:01:02.000Z",
      failedProjectCount: 0,
      leaseToken: retry.state!.leaseToken,
      sampledProjectCount: 3
    });
    assert.equal(healthy?.consecutiveFailures, 0);
    assert.equal(healthy?.nextEligibleAt, undefined);
  });
});
