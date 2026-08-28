import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";
import { createSimulationWorkerFleetSamplerRuntime } from "./simulation_worker_fleet_sampler_runtime.js";
import { createSamplerManagementServer, processConfig } from "./simulation_worker_fleet_sampler_process.js";

test("requires an explicit project set and service-account API key", () => {
  assert.throws(() => processConfig({}), /PROJECTS/);
  assert.throws(() => processConfig({ PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a" }), /API_KEY/);
  assert.throws(() => processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: "fpat_test"
  }), /COORDINATION_PROJECT/);
  assert.throws(() => processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: "fpat_test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT: "project-a"
  }), /PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE is required/);
  const config = processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-b,project-a,project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: "fpat_test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE: "https://foundry.example.test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_INTERVAL_MS: "60000",
    PLATFORM_SIMULATION_FLEET_SAMPLER_LEASE_MS: "120000"
  });
  assert.deepEqual(config.projectIds, ["project-a", "project-b"]);
  assert.equal(config.intervalMs, 60_000);
  assert.equal(config.leaseMs, 120_000);
  assert.equal(config.coordinationProjectId, "project-a");
  assert.equal(config.managementHost, "0.0.0.0");
  assert.equal(config.managementPort, 8_791);
  assert.equal(config.apiKeySource.kind, "environment");
  assert.throws(() => processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: "fpat_test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE: "http://api.example.test:8790"
  }), /requires HTTPS/);
  assert.equal(processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE: "/run/secrets/simulation-fleet-sampler-api-key",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE: "https://foundry.example.test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT: "project-a"
  }).apiKeySource.kind, "file");
  assert.throws(() => processConfig({
    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS: "project-a",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: "fpat_test",
    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE: "/run/secrets/simulation-fleet-sampler-api-key",
    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT: "project-a"
  }), /mutually exclusive/);
});

test("serves bounded readiness, health, and OpenMetrics for the standalone supervisor", async () => {
  const runtime = createSimulationWorkerFleetSamplerRuntime({
    coordinator: createMemorySimulationWorkerFleetSamplerCoordinator(),
    enabled: true,
    intervalMs: 10_000,
    now: () => "2026-07-23T04:00:00.000Z",
    run: async () => ({ kind: "skipped", reason: "lease_held" }),
    timer: { schedule() { return { cancel() {} }; } }
  });
  runtime.start();
  await runtime.trigger();
  const server = createSamplerManagementServer(runtime);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const ready = await fetch(`http://127.0.0.1:${port}/readyz`);
    assert.equal(ready.status, 200);
    assert.equal((await ready.json() as { ok: boolean }).ok, true);
    const metrics = await fetch(`http://127.0.0.1:${port}/metrics`);
    assert.match(metrics.headers.get("content-type") ?? "", /^application\/openmetrics-text/);
    const text = await metrics.text();
    assert.match(text, /simulation_worker_fleet_sampler_up 1/);
    assert.doesNotMatch(text, /ownerId|leaseToken|projectId/);
  } finally {
    await runtime.stop();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
