import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION } from "#shared/simulation";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";
import { createSimulationWorkerFleetSamplerCoordinationService } from "./simulation_worker_fleet_sampler_coordination_service.js";

describe("simulation worker Fleet sampler coordination service", () => {
  it("returns a fencing token only to the winner and rejects stale completion", async () => {
    const service = createSimulationWorkerFleetSamplerCoordinationService({
      coordinator: createMemorySimulationWorkerFleetSamplerCoordinator()
    });
    const first = await service.coordinate(acquire("node-a", "2026-07-23T05:00:00.000Z"));
    assert.equal(first.action, "acquire");
    if (first.action !== "acquire" || !first.acquired) assert.fail("first owner did not acquire");
    assert.equal(typeof first.state.leaseToken, "string");

    const blocked = await service.coordinate(acquire("node-b", "2026-07-23T05:00:30.000Z"));
    assert.equal(blocked.action, "acquire");
    if (blocked.action !== "acquire" || blocked.acquired) assert.fail("competing owner unexpectedly acquired");
    assert.equal(blocked.reason, "lease_held");
    assert.equal("ownerId" in (blocked.state ?? {}), false);
    assert.equal("leaseToken" in (blocked.state ?? {}), false);

    const takeover = await service.coordinate(acquire("node-b", "2026-07-23T05:02:01.000Z"));
    if (takeover.action !== "acquire" || !takeover.acquired) assert.fail("takeover did not acquire");
    const stale = await service.coordinate({
      schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
      action: "complete",
      completedAt: "2026-07-23T05:02:02.000Z",
      failedProjectCount: 0,
      sampledProjectCount: 1,
      leaseToken: first.state.leaseToken
    });
    assert.equal(stale.action, "complete");
    if (stale.action !== "complete") assert.fail("unexpected action");
    assert.equal(stale.accepted, false);

    const status = await service.status();
    assert.equal(status.action, "status");
    assert.equal("ownerId" in (status.state ?? {}), false);
    assert.equal("leaseToken" in (status.state ?? {}), false);
  });

  it("fails closed on an unsupported or invalid request", async () => {
    const service = createSimulationWorkerFleetSamplerCoordinationService({
      coordinator: createMemorySimulationWorkerFleetSamplerCoordinator()
    });
    await assert.rejects(() => service.coordinate({ action: "acquire" }), /schema version is unsupported/);
    await assert.rejects(() => service.coordinate({
      ...acquire("node-a", "2026-07-23T05:00:00.000Z"),
      intervalMs: 120_000,
      leaseMs: 60_000
    }), /intervalMs must not exceed leaseMs/);
  });
});

function acquire(ownerId: string, now: string) {
  return {
    schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
    action: "acquire" as const,
    ownerId,
    now,
    intervalMs: 60_000,
    leaseMs: 120_000
  };
}
