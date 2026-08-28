import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHttpSimulationWorkerFleetSamplerCoordinator } from "./http_simulation_worker_fleet_sampler_coordinator.js";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";
import { createSimulationWorkerFleetSamplerCoordinationService } from "./simulation_worker_fleet_sampler_coordination_service.js";

describe("HTTP Simulation Worker Fleet sampler coordinator", () => {
  it("coordinates two independent clients through the governed protocol without exposing competing identities", async () => {
    const service = createSimulationWorkerFleetSamplerCoordinationService({
      coordinator: createMemorySimulationWorkerFleetSamplerCoordinator()
    });
    const calls: Array<{ authorization: string | null; method: string; url: string }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ authorization: headers.get("authorization"), method: init?.method ?? "GET", url });
      const value = init?.method === "POST"
        ? await service.coordinate(JSON.parse(String(init.body)))
        : await service.status();
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const options = {
      apiBase: "https://foundry.example.test",
      apiKey: "service-key",
      projectId: "control-project",
      fetch: fetcher
    };
    const nodeA = createHttpSimulationWorkerFleetSamplerCoordinator(options);
    const nodeB = createHttpSimulationWorkerFleetSamplerCoordinator(options);
    const first = await nodeA.acquire({ ownerId: "node-a", now: "2026-07-23T06:00:00.000Z", intervalMs: 60_000, leaseMs: 120_000 });
    if (!first.acquired) assert.fail("first node did not acquire");
    const blocked = await nodeB.acquire({ ownerId: "node-b", now: "2026-07-23T06:00:30.000Z", intervalMs: 60_000, leaseMs: 120_000 });
    assert.equal(blocked.acquired, false);
    assert.equal("ownerId" in (blocked.state ?? {}), false);
    assert.equal("leaseToken" in (blocked.state ?? {}), false);

    const takeover = await nodeB.acquire({ ownerId: "node-b", now: "2026-07-23T06:02:01.000Z", intervalMs: 60_000, leaseMs: 120_000 });
    if (!takeover.acquired) assert.fail("second node did not take over");
    assert.equal(await nodeA.complete({
      completedAt: "2026-07-23T06:02:02.000Z",
      failedProjectCount: 0,
      sampledProjectCount: 1,
      leaseToken: first.state.leaseToken
    }), undefined);
    const completed = await nodeB.complete({
      completedAt: "2026-07-23T06:02:03.000Z",
      failedProjectCount: 0,
      sampledProjectCount: 1,
      leaseToken: takeover.state.leaseToken
    });
    assert.equal(completed?.inProgress, false);
    assert.equal("ownerId" in (completed ?? {}), false);
    assert.equal("leaseToken" in (completed ?? {}), false);
    assert.equal(calls.every((call) => call.authorization === "Bearer service-key"), true);
    assert.equal(calls.every((call) => call.url.endsWith("projectId=control-project")), true);
  });

  it("rejects a successful-looking response from an unsupported protocol version", async () => {
    const coordinator = createHttpSimulationWorkerFleetSamplerCoordinator({
      apiBase: "https://foundry.example.test",
      apiKey: "service-key",
      projectId: "control-project",
      fetch: async () => new Response(JSON.stringify({
        ok: true,
        schemaVersion: "platform.simulation-worker-fleet-sampler-coordination/v0",
        kind: "simulation_worker_fleet_sampler_coordination",
        action: "status"
      }), { status: 200, headers: { "content-type": "application/json" } })
    });
    await assert.rejects(() => coordinator.read(), /unsupported schema version/);
  });
});
