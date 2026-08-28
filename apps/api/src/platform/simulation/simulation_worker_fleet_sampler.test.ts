import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runSimulationWorkerFleetSamplerOnce, samplingWindowStart } from "./simulation_worker_fleet_sampler.js";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";

describe("simulation worker fleet sampler", () => {
  it("uses a stable time window key and bounds project fan-out", async () => {
    assert.equal(samplingWindowStart("2026-07-23T01:00:59.999Z", 60_000), "2026-07-23T01:00:00.000Z");
    const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
    const calls: Array<{ idempotencyKey: string; projectId?: string }> = [];
    const outcome = await runSimulationWorkerFleetSamplerOnce({
      coordinator,
      intervalMs: 60_000,
      leaseMs: 120_000,
      listProjectIds: async () => ["project-b", "project-a", "project-a"],
      now: "2026-07-23T01:00:59.999Z",
      ownerId: "node-a",
      telemetry: {
        async record(input) {
          calls.push({ idempotencyKey: input.idempotencyKey, projectId: input.scope?.projectId });
          return {
            replayed: false,
            observation: { observationId: `observation-${input.scope?.projectId}` }
          } as never;
        }
      }
    });
    assert.equal(outcome.kind, "ran");
    assert.deepEqual(calls, [
      { idempotencyKey: "fleet-sampler:60000:2026-07-23T01:00:00.000Z", projectId: "project-a" },
      { idempotencyKey: "fleet-sampler:60000:2026-07-23T01:00:00.000Z", projectId: "project-b" }
    ]);
  });

  it("skips a concurrent owner and fences completion after takeover", async () => {
    const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
    await coordinator.acquire({ ownerId: "node-a", now: "2026-07-23T01:00:00.000Z", intervalMs: 60_000, leaseMs: 60_000 });
    const outcome = await runSimulationWorkerFleetSamplerOnce({
      coordinator,
      intervalMs: 60_000,
      leaseMs: 60_000,
      listProjectIds: async () => ["project-a"],
      now: "2026-07-23T01:00:30.000Z",
      ownerId: "node-b",
      telemetry: { record: async () => { throw new Error("must not sample"); } }
    });
    assert.equal(outcome.kind, "skipped");
    assert.equal("ownerId" in (outcome.state ?? {}), false);
    assert.equal("leaseToken" in (outcome.state ?? {}), false);
  });

  it("retains durable observation evidence when an external sink fails", async () => {
    const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
    const outcome = await runSimulationWorkerFleetSamplerOnce({
      coordinator,
      intervalMs: 60_000,
      leaseMs: 120_000,
      listProjectIds: async () => ["project-a"],
      now: "2026-07-23T01:02:00.000Z",
      ownerId: "node-a",
      telemetry: {
        record: async () => ({ replayed: false, observation: { observationId: "observation-a" } }) as never
      },
      sink: { publish: async () => { throw new Error("metrics offline"); } }
    });
    assert.equal(outcome.kind, "ran");
    if (outcome.kind !== "ran") return;
    assert.deepEqual(outcome.projects, [{
      projectId: "project-a",
      status: "failed",
      error: "metrics offline",
      replayed: false,
      observationId: "observation-a"
    }]);
    assert.equal(outcome.state.lastFailedProjectCount, 1);
  });
});
