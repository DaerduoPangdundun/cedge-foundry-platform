import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { PlatformRuntimeDiagnosticStatusChange } from "./platform_runtime_diagnostics.js";
import {
  PlatformRuntimeDiagnosticAlertStore,
  runtimeDiagnosticAlertAction
} from "./platform_runtime_diagnostic_alerts.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function change(
  previousStatus: PlatformRuntimeDiagnosticStatusChange["previousStatus"],
  status: PlatformRuntimeDiagnosticStatusChange["status"]
): PlatformRuntimeDiagnosticStatusChange {
  return {
    previousStatus,
    status,
    issues: status === "healthy" ? [] : [{
      code: "rss_high",
      severity: status,
      value: status === "critical" ? 2_000 : 1_000,
      threshold: status === "critical" ? 1_500 : 900
    }],
    sample: {
      sampledAt: "2026-07-15T13:00:00.000Z",
      processId: 12,
      uptimeSeconds: 60,
      rssBytes: 1_000,
      heapUsedBytes: 100,
      heapTotalBytes: 200,
      heapLimitBytes: 1_000,
      heapUtilization: 0.1,
      externalBytes: 10,
      arrayBuffersBytes: 5,
      eventLoopLagMs: 2
    },
    requestContext: {
      activeRequests: [{
        requestId: "12-1",
        method: "GET",
        pathname: "/api/objects",
        startedAt: "2026-07-15T12:59:59.000Z",
        durationMs: 1_000
      }],
      recentHighCostRequests: []
    }
  };
}

describe("PlatformRuntimeDiagnosticAlertStore", () => {
  it("maps alert lifecycle transitions", () => {
    assert.equal(runtimeDiagnosticAlertAction("healthy", "warning"), "opened");
    assert.equal(runtimeDiagnosticAlertAction("warning", "critical"), "escalated");
    assert.equal(runtimeDiagnosticAlertAction("critical", "warning"), "deescalated");
    assert.equal(runtimeDiagnosticAlertAction("warning", "healthy"), "resolved");
  });

  it("persists cross-runtime alert evidence newest first and ignores malformed lines", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-runtime-alerts-"));
    temporaryRoots.push(root);
    let nowMs = Date.parse("2026-07-15T13:00:00.000Z");
    const store = new PlatformRuntimeDiagnosticAlertStore(root, "runtime-instance-one", () => new Date(nowMs), 42);
    await store.record(change("healthy", "warning"));
    nowMs += 1_000;
    await store.record(change("warning", "critical"));
    const response = await store.list(1);
    assert.equal(response.events.length, 1);
    assert.equal(response.events[0]?.action, "escalated");
    assert.equal(response.events[0]?.runtimeInstanceId, "runtime-instance-one");
    assert.equal(response.events[0]?.requestContext?.activeRequests[0]?.pathname, "/api/objects");

    const path = join(root, ".platform", "runtime", "diagnostic-alert-events.jsonl");
    await writeFile(path, "not-json\n", { encoding: "utf8", flag: "a" });
    assert.equal((await store.list(10)).events.length, 2);
  });
});
