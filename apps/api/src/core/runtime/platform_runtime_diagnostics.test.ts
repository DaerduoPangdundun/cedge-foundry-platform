import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformRuntimeDiagnosticThresholds } from "#shared/runtime";
import { PlatformRuntimeDiagnosticMonitor } from "./platform_runtime_diagnostics.js";

const MEBIBYTE = 1024 * 1024;
const thresholds: PlatformRuntimeDiagnosticThresholds = {
  rssWarningBytes: 100 * MEBIBYTE,
  rssCriticalBytes: 200 * MEBIBYTE,
  heapWarningRatio: 0.7,
  heapCriticalRatio: 0.9,
  eventLoopLagWarningMs: 100,
  eventLoopLagCriticalMs: 500
};

function memory(rssMb: number, heapUsedMb: number, heapTotalMb = 100): NodeJS.MemoryUsage {
  return {
    rss: rssMb * MEBIBYTE,
    heapUsed: heapUsedMb * MEBIBYTE,
    heapTotal: heapTotalMb * MEBIBYTE,
    external: 4 * MEBIBYTE,
    arrayBuffers: 2 * MEBIBYTE
  };
}

describe("PlatformRuntimeDiagnosticMonitor", () => {
  it("returns bounded newest-first healthy samples", () => {
    let currentMemory = memory(80, 50);
    let nowMs = Date.parse("2026-07-15T12:00:00.000Z");
    const monitor = new PlatformRuntimeDiagnosticMonitor({
      thresholds,
      now: () => new Date(nowMs),
      memoryUsage: () => currentMemory,
      heapLimit: () => 100 * MEBIBYTE,
      uptime: () => 30,
      processId: 42
    });
    monitor.collect();
    nowMs += 5_000;
    currentMemory = memory(90, 60);
    monitor.collect(25);
    const response = monitor.snapshot(1);
    assert.equal(response.status, "healthy");
    assert.equal(response.samples.length, 1);
    assert.equal(response.samples[0]?.rssBytes, 90 * MEBIBYTE);
    assert.equal(response.current.processId, 42);
    assert.deepEqual(response.issues, []);
  });

  it("reports warning and critical threshold violations", () => {
    let currentMemory = memory(150, 80);
    const monitor = new PlatformRuntimeDiagnosticMonitor({
      thresholds,
      memoryUsage: () => currentMemory,
      heapLimit: () => 100 * MEBIBYTE
    });
    monitor.collect(150);
    const warning = monitor.snapshot();
    assert.equal(warning.status, "warning");
    assert.deepEqual(warning.issues.map((item) => item.code).sort(), [
      "event_loop_lag_high",
      "heap_utilization_high",
      "rss_high"
    ]);
    currentMemory = memory(250, 95);
    monitor.collect(750);
    const critical = monitor.snapshot();
    assert.equal(critical.status, "critical");
    assert.equal(critical.issues.every((item) => item.severity === "critical"), true);
  });

  it("rejects unordered thresholds", () => {
    assert.throws(() => new PlatformRuntimeDiagnosticMonitor({
      thresholds: { ...thresholds, rssWarningBytes: thresholds.rssCriticalBytes }
    }), /warning threshold must be lower/);
  });

  it("emits only meaningful diagnostic status transitions", async () => {
    let currentMemory = memory(80, 50);
    const transitions: Array<[string, string]> = [];
    const monitor = new PlatformRuntimeDiagnosticMonitor({
      thresholds,
      memoryUsage: () => currentMemory,
      heapLimit: () => 100 * MEBIBYTE,
      onStatusChange: async (change) => {
        transitions.push([change.previousStatus, change.status]);
      }
    });
    monitor.collect();
    currentMemory = memory(150, 50);
    monitor.collect();
    monitor.collect();
    currentMemory = memory(250, 50);
    monitor.collect();
    currentMemory = memory(150, 50);
    monitor.collect();
    currentMemory = memory(80, 50);
    monitor.collect();
    await monitor.stop();
    assert.deepEqual(transitions, [
      ["healthy", "warning"],
      ["warning", "critical"],
      ["critical", "warning"],
      ["warning", "healthy"]
    ]);
  });
});
