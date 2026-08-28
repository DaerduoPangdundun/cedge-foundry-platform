import assert from "node:assert/strict";
import test from "node:test";
import { createMemorySimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";
import { createSimulationWorkerFleetSamplerRuntime } from "./simulation_worker_fleet_sampler_runtime.js";

test("starts immediately, prevents local overlap, tracks outcomes, and stops gracefully", async () => {
  const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
  let scheduled: (() => void) | undefined;
  let resolveRun: () => void = () => undefined;
  let now = "2026-07-23T03:00:00.000Z";
  let calls = 0;
  const runtime = createSimulationWorkerFleetSamplerRuntime({
    coordinator,
    enabled: true,
    intervalMs: 60_000,
    now: () => now,
    run: async () => {
      calls += 1;
      await new Promise<void>((resolve) => { resolveRun = resolve; });
      return { kind: "skipped", reason: "lease_held" };
    },
    timer: {
      schedule(_intervalMs, task) {
        scheduled = task;
        return { cancel() { scheduled = undefined; } };
      }
    }
  });
  runtime.start();
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(runtime.status().inFlight, true);
  scheduled?.();
  assert.equal(calls, 1);
  resolveRun();
  await runtime.trigger();
  assert.equal(runtime.status().cyclesSkipped, 1);
  now = "2026-07-23T03:00:01.000Z";
  const stopped = await runtime.stop();
  assert.equal(stopped.inFlight, false);
  assert.equal(stopped.stoppedAt, now);
  assert.equal(scheduled, undefined);
});

test("backs off top-level and partial failures and resets after a healthy cycle", async () => {
  const coordinator = createMemorySimulationWorkerFleetSamplerCoordinator();
  let now = "2026-07-23T03:00:00.000Z";
  let calls = 0;
  const outcomes = [
    new Error("database offline"),
    { kind: "ran", ownerId: "node-a", sampledAt: now, windowStartedAt: now,
      projects: [{ projectId: "project-a", status: "failed", error: "sink offline" }], state: {} },
    { kind: "ran", ownerId: "node-a", sampledAt: now, windowStartedAt: now,
      projects: [{ projectId: "project-a", status: "recorded" }], state: {} }
  ];
  const runtime = createSimulationWorkerFleetSamplerRuntime({
    coordinator,
    enabled: true,
    intervalMs: 10_000,
    maxBackoffMs: 40_000,
    now: () => now,
    run: async () => {
      const outcome = outcomes[calls++];
      if (outcome instanceof Error) throw outcome;
      return outcome as never;
    },
    timer: { schedule() { return { cancel() {} }; } }
  });
  runtime.start();
  await runtime.trigger();
  assert.equal(runtime.status().consecutiveFailures, 1);
  assert.equal(runtime.status().nextEligibleAt, "2026-07-23T03:00:10.000Z");
  await runtime.trigger();
  assert.equal(runtime.status().cyclesDeferred, 1);
  assert.equal(calls, 1);

  now = "2026-07-23T03:00:10.000Z";
  await runtime.trigger();
  assert.equal(runtime.status().consecutiveFailures, 2);
  assert.equal(runtime.status().lastFailedProjectCount, 1);
  assert.equal(runtime.status().nextEligibleAt, "2026-07-23T03:00:30.000Z");

  now = "2026-07-23T03:00:30.000Z";
  await runtime.trigger();
  assert.equal(runtime.status().consecutiveFailures, 0);
  assert.equal(runtime.status().nextEligibleAt, undefined);
  assert.equal(runtime.status().lastSampledProjectCount, 1);
  await runtime.stop();
});
