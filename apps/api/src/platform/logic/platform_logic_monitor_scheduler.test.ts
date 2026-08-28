import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformLogicMonitorScheduler } from "./platform_logic_monitor_scheduler.js";

test("automatically evaluates due Function monitors in the configured tenant", async () => {
  const calls: Array<{ limit: number; tenant: unknown; now: Date }> = [];
  const scheduler = createPlatformLogicMonitorScheduler({
    logic: {
      reconcileDueFunctionMonitors: async (limit, tenant, now) => {
        calls.push({ limit, tenant, now: now ?? new Date(0) });
        return { due: 2, evaluated: 2, alertStates: 1 };
      }
    },
    tenant: { organizationId: "org", spaceId: "space" },
    intervalMs: 15_000,
    limit: 25,
    now: () => new Date("2026-07-25T00:00:00.000Z")
  });

  const result = await scheduler.runOnce();
  assert.deepEqual(result, {
    status: "completed",
    due: 2,
    evaluated: 2,
    alertStates: 1
  });
  assert.deepEqual(calls, [{
    limit: 25,
    tenant: { organizationId: "org", spaceId: "space" },
    now: new Date("2026-07-25T00:00:00.000Z")
  }]);
  assert.deepEqual(scheduler.status(), {
    started: false,
    running: false,
    intervalMs: 15_000,
    limit: 25,
    ticks: 1,
    skippedTicks: 0,
    completedTicks: 1,
    emptyTicks: 0,
    failedTicks: 0,
    evaluatedMonitors: 2,
    alertStates: 1,
    lastStartedAt: "2026-07-25T00:00:00.000Z",
    lastFinishedAt: "2026-07-25T00:00:00.000Z"
  });
});

test("records empty and failed automatic evaluation ticks without inventing delivery", async () => {
  let fail = false;
  const warnings: string[] = [];
  const scheduler = createPlatformLogicMonitorScheduler({
    logic: {
      reconcileDueFunctionMonitors: async () => {
        if (fail) throw new Error("database unavailable");
        return { due: 0, evaluated: 0, alertStates: 0 };
      }
    },
    tenant: { organizationId: "org", spaceId: "space" },
    logger: { warn: (message) => warnings.push(String(message)) }
  });

  assert.equal((await scheduler.runOnce()).status, "empty");
  fail = true;
  await assert.rejects(scheduler.runOnce(), /database unavailable/);
  assert.equal(scheduler.status().emptyTicks, 1);
  assert.equal(scheduler.status().failedTicks, 1);
  assert.match(warnings[0] ?? "", /database unavailable/);
});
