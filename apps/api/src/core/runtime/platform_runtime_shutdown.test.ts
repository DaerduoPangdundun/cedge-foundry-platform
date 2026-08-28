import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PlatformRuntimeLifecycle,
  platformShutdownTimeoutMs,
  runPlatformRuntimeShutdown
} from "./platform_runtime_shutdown.js";

describe("platform runtime shutdown", () => {
  it("exposes readiness transitions and rejects invalid drain budgets", () => {
    let timestamp = Date.parse("2026-07-15T08:00:00.000Z");
    const lifecycle = new PlatformRuntimeLifecycle(30_000, () => new Date(timestamp));
    assert.equal(lifecycle.readiness().state, "starting");
    assert.equal(lifecycle.readiness().ok, false);
    timestamp += 1_000;
    lifecycle.markReady();
    assert.equal(lifecycle.readiness().state, "ready");
    assert.equal(lifecycle.readiness().ok, true);
    timestamp += 1_000;
    lifecycle.beginDraining("SIGTERM");
    assert.equal(lifecycle.readiness().state, "draining");
    assert.equal(lifecycle.readiness().ok, false);
    assert.equal(lifecycle.readiness().signal, "SIGTERM");

    assert.equal(platformShutdownTimeoutMs(undefined), 30_000);
    assert.equal(platformShutdownTimeoutMs("45000"), 45_000);
    assert.throws(() => platformShutdownTimeoutMs("999"), /PLATFORM_SHUTDOWN_TIMEOUT_MS/);
    assert.throws(() => platformShutdownTimeoutMs("soon"), /PLATFORM_SHUTDOWN_TIMEOUT_MS/);
  });

  it("runs shutdown steps in order, continues after failures, and reports them", async () => {
    const order: string[] = [];
    const result = await runPlatformRuntimeShutdown({
      signal: "SIGTERM",
      timeoutMs: 1_000,
      steps: [{
        id: "ingress",
        run: () => { order.push("ingress"); }
      }, {
        id: "redis",
        run: () => {
          order.push("redis");
          throw new Error("redis close failed");
        }
      }, {
        id: "persistence",
        run: () => { order.push("persistence"); }
      }]
    });

    assert.deepEqual(order, ["ingress", "redis", "persistence"]);
    assert.equal(result.ok, false);
    assert.equal(result.status, "failed");
    assert.deepEqual(result.steps.map((step) => step.status), ["completed", "failed", "completed"]);
    assert.equal(result.steps[1]?.error, "redis close failed");
  });

  it("stops the shutdown plan when the shared deadline is exhausted", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    let persistenceClosed = false;
    const result = await runPlatformRuntimeShutdown({
      signal: "SIGINT",
      timeoutMs: 20,
      steps: [{ id: "ingress", run: () => blocked }, {
        id: "persistence",
        run: () => { persistenceClosed = true; }
      }]
    });
    release();

    assert.equal(result.status, "timed_out");
    assert.equal(result.steps[0]?.status, "timed_out");
    assert.equal(persistenceClosed, false);
  });
});
