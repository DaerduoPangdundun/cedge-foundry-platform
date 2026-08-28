import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { PlatformRuntimeDependencyHealth } from "#shared/runtime";
import {
  PlatformRuntimeDependencyAlertStore,
  runtimeDependencyAlertAction
} from "./platform_runtime_dependency_alerts.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function dependency(status: PlatformRuntimeDependencyHealth["status"]): PlatformRuntimeDependencyHealth {
  return {
    id: "redis",
    kind: "cache",
    required: false,
    status,
    checkedAt: "2026-07-15T15:00:00.000Z",
    latencyMs: 12,
    ...(status === "unavailable" ? { reason: "probe_timed_out" as const } : {})
  };
}

describe("PlatformRuntimeDependencyAlertStore", () => {
  it("maps only operational impairment transitions", () => {
    assert.equal(runtimeDependencyAlertAction("ready", "degraded"), "opened");
    assert.equal(runtimeDependencyAlertAction("disabled", "unavailable"), "opened");
    assert.equal(runtimeDependencyAlertAction("degraded", "unavailable"), "escalated");
    assert.equal(runtimeDependencyAlertAction("unavailable", "degraded"), "deescalated");
    assert.equal(runtimeDependencyAlertAction("unavailable", "ready"), "resolved");
    assert.equal(runtimeDependencyAlertAction("ready", "disabled"), undefined);
  });

  it("persists transitions and restores the latest dependency state", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-dependency-alerts-"));
    roots.push(root);
    let nowMs = Date.parse("2026-07-15T15:00:00.000Z");
    const store = new PlatformRuntimeDependencyAlertStore(root, "runtime-one", () => new Date(nowMs), 42);
    await store.record({ previousStatus: "ready", dependency: dependency("unavailable") });
    nowMs += 1_000;
    await store.record({ previousStatus: "unavailable", dependency: dependency("ready") });
    const response = await store.list(10);
    assert.deepEqual(response.events.map((event) => event.action), ["resolved", "opened"]);
    assert.equal((await store.latestStatuses()).get("redis"), "ready");

    const path = join(root, ".platform", "runtime", "dependency-alert-events.jsonl");
    await writeFile(path, "malformed\n", { encoding: "utf8", flag: "a" });
    assert.equal((await store.list(10)).events.length, 2);
  });
});
