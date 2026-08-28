import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformRuntimeDependencyHealth,
  PlatformRuntimeDependencyHealthResponse
} from "#shared/runtime";
import {
  PlatformRuntimeDependencyMonitor,
  platformRuntimeDependencyMonitorIntervalMs
} from "./platform_runtime_dependency_monitor.js";

function response(status: PlatformRuntimeDependencyHealth["status"]): PlatformRuntimeDependencyHealthResponse {
  const dependency: PlatformRuntimeDependencyHealth = {
    id: "redis",
    kind: "cache",
    required: false,
    status,
    checkedAt: "2026-07-15T15:00:00.000Z",
    latencyMs: 4
  };
  return {
    ok: true,
    kind: "platform_runtime_dependency_health",
    generatedAt: dependency.checkedAt,
    status: status === "unavailable" ? "degraded" : "healthy",
    timeoutMs: 2_500,
    summary: {
      total: 1,
      ready: status === "ready" ? 1 : 0,
      degraded: status === "degraded" ? 1 : 0,
      unavailable: status === "unavailable" ? 1 : 0,
      disabled: status === "disabled" ? 1 : 0
    },
    dependencies: [dependency]
  };
}

describe("PlatformRuntimeDependencyMonitor", () => {
  it("samples immediately, retains the latest snapshot, and owns its timer", async () => {
    let callback: (() => void) | undefined;
    let cleared = false;
    let inspections = 0;
    const monitor = new PlatformRuntimeDependencyMonitor({
      inspect: async () => { inspections += 1; return response("ready"); }
    }, {
      intervalMs: 5_000,
      setTimer: (next) => { callback = next; return {}; },
      clearTimer: () => { cleared = true; }
    });
    await monitor.start();
    assert.equal(inspections, 1);
    assert.equal((await monitor.current()).dependencies[0]?.status, "ready");
    callback?.();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(inspections, 2);
    await monitor.stop();
    assert.equal(cleared, true);
  });

  it("shares concurrent startup and creates only one timer", async () => {
    let resolveInspection!: (value: PlatformRuntimeDependencyHealthResponse) => void;
    const inspection = new Promise<PlatformRuntimeDependencyHealthResponse>((resolve) => {
      resolveInspection = resolve;
    });
    let inspections = 0;
    let timers = 0;
    let cleared = 0;
    const monitor = new PlatformRuntimeDependencyMonitor({
      inspect: async () => { inspections += 1; return inspection; }
    }, {
      setTimer: () => { timers += 1; return {}; },
      clearTimer: () => { cleared += 1; }
    });

    const first = monitor.start();
    const second = monitor.start();
    assert.equal(inspections, 1);
    resolveInspection(response("ready"));
    await Promise.all([first, second]);
    assert.equal(timers, 1);
    await monitor.stop();
    assert.equal(cleared, 1);
  });

  it("does not create a timer when stopped during the initial inspection", async () => {
    let resolveInspection!: (value: PlatformRuntimeDependencyHealthResponse) => void;
    const inspection = new Promise<PlatformRuntimeDependencyHealthResponse>((resolve) => {
      resolveInspection = resolve;
    });
    let timers = 0;
    const monitor = new PlatformRuntimeDependencyMonitor({ inspect: async () => inspection }, {
      setTimer: () => { timers += 1; return {}; }
    });

    const starting = monitor.start();
    const stopping = monitor.stop();
    resolveInspection(response("ready"));
    await Promise.all([starting, stopping]);
    assert.equal(timers, 0);
  });

  it("restores prior state and emits only changed dependency transitions", async () => {
    const snapshots = [response("ready"), response("unavailable"), response("unavailable")];
    const transitions: Array<[string, string]> = [];
    const monitor = new PlatformRuntimeDependencyMonitor({
      inspect: async () => snapshots.shift() ?? response("unavailable")
    }, {
      initialStatuses: new Map([["redis", "unavailable"]]),
      onTransition: async ({ previousStatus, dependency }) => {
        transitions.push([previousStatus, dependency.status]);
      }
    });
    await monitor.inspectNow();
    await monitor.inspectNow();
    await monitor.inspectNow();
    await monitor.stop();
    assert.deepEqual(transitions, [["unavailable", "ready"], ["ready", "unavailable"]]);
  });

  it("validates the background interval contract", () => {
    assert.equal(platformRuntimeDependencyMonitorIntervalMs(undefined), 30_000);
    assert.equal(platformRuntimeDependencyMonitorIntervalMs("60000"), 60_000);
    assert.throws(() => platformRuntimeDependencyMonitorIntervalMs("1000"), /must be an integer/);
  });

  it("reports freshness and marks a previously successful monitor stale", async () => {
    let nowMs = Date.parse("2026-07-15T15:00:00.000Z");
    const monitor = new PlatformRuntimeDependencyMonitor({ inspect: async () => response("ready") }, {
      intervalMs: 5_000,
      staleAfterMs: 15_000,
      now: () => new Date(nowMs)
    });
    assert.equal(monitor.status().status, "starting");
    await monitor.inspectNow();
    assert.deepEqual(monitor.status(), {
      ok: true,
      kind: "platform_runtime_dependency_monitor_status",
      generatedAt: "2026-07-15T15:00:00.000Z",
      status: "healthy",
      intervalMs: 5_000,
      staleAfterMs: 15_000,
      consecutiveFailures: 0,
      lastAttemptAt: "2026-07-15T15:00:00.000Z",
      lastSuccessAt: "2026-07-15T15:00:00.000Z",
      lastSnapshotGeneratedAt: "2026-07-15T15:00:00.000Z"
    });
    nowMs += 15_001;
    assert.equal(monitor.status().status, "stale");
  });

  it("tracks consecutive sampling failures, redacts credentials, and clears failures after recovery", async () => {
    let fail = true;
    const monitor = new PlatformRuntimeDependencyMonitor({
      inspect: async () => {
        if (fail) throw new Error("postgresql://admin:secret@db.internal/platform\nconnection failed");
        return response("ready");
      }
    });
    await assert.rejects(monitor.inspectNow(), /connection failed/);
    const failed = monitor.status();
    assert.equal(failed.status, "failing");
    assert.equal(failed.consecutiveFailures, 1);
    assert.match(failed.lastError ?? "", /postgresql:\/\/\*\*\*\*@db.internal/);
    assert.doesNotMatch(failed.lastError ?? "", /secret/);
    assert.doesNotMatch(failed.lastError ?? "", /\n/);
    fail = false;
    await monitor.inspectNow();
    assert.equal(monitor.status().status, "healthy");
    assert.equal(monitor.status().consecutiveFailures, 0);
    assert.equal(monitor.status().lastError, undefined);
  });
});
