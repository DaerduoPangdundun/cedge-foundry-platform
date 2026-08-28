import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformMaterializationWorkerScheduler,
  type PlatformMaterializationWorkerSchedulerTimer
} from "./platform_materialization_worker_scheduler.js";
import type {
  PlatformMaterializationWorkerRunResult,
  PlatformMaterializationWorkerRunOptions,
  PlatformMaterializationWorkerService
} from "./platform_materialization_worker.js";

describe("platform materialization worker scheduler", () => {
  it("runs the materialization worker on timer ticks and records completed/empty status", async () => {
    const timers: Array<() => void> = [];
    const worker = materializationWorker([
      workerResult("completed"),
      workerResult("empty")
    ]);
    const scheduler = createPlatformMaterializationWorkerScheduler({
      worker,
      intervalMs: 1500,
      runOptions: {
        namespace: "foundry-platform",
        workerId: "materialization-scheduler-test"
      },
      setTimer: (callback) => {
        timers.push(callback);
        return {};
      },
      clearTimer: () => undefined
    });

    scheduler.start();
    scheduler.start();
    assert.equal(timers.length, 1);
    assert.equal(scheduler.status().started, true);

    timers.shift()?.();
    await flushSchedulerTick();
    assert.equal(worker.calls.length, 1);
    assert.equal(worker.calls[0]?.namespace, "foundry-platform");
    assert.equal(worker.calls[0]?.workerId, "materialization-scheduler-test");
    assert.equal(scheduler.status().completedTicks, 1);
    assert.equal(timers.length, 1);

    timers.shift()?.();
    await flushSchedulerTick();
    assert.equal(worker.calls.length, 2);
    assert.equal(scheduler.status().emptyTicks, 1);
    assert.equal(scheduler.status().lastWorkerStatus, "empty");
  });

  it("skips overlapping runs instead of calling the worker concurrently", async () => {
    let resolveRun: ((result: PlatformMaterializationWorkerRunResult) => void) | undefined;
    const worker = materializationWorker([
      new Promise<PlatformMaterializationWorkerRunResult>((resolve) => {
        resolveRun = resolve;
      })
    ]);
    const scheduler = createPlatformMaterializationWorkerScheduler({ worker, intervalMs: 1000 });

    const first = scheduler.runOnce();
    const skipped = await scheduler.runOnce();
    assert.equal(skipped.status, "skipped");
    assert.equal(skipped.reason, "already_running");
    assert.equal(worker.calls.length, 1);
    assert.equal(scheduler.status().skippedTicks, 1);

    resolveRun?.(workerResult("empty"));
    const completed = await first;
    assert.equal(completed.status, "empty");
    assert.equal(scheduler.status().running, false);
  });

  it("records failed worker results and continues scheduling after timer failures", async () => {
    const warnings: string[] = [];
    const timers: Array<() => void> = [];
    const worker = materializationWorker([
      workerResult("failed"),
      workerResult("empty")
    ]);
    const scheduler = createPlatformMaterializationWorkerScheduler({
      worker,
      intervalMs: 1000,
      logger: {
        warn: (message) => warnings.push(String(message))
      },
      setTimer: (callback) => {
        timers.push(callback);
        return {};
      },
      clearTimer: () => undefined
    });

    scheduler.start();
    timers.shift()?.();
    await flushSchedulerTick();
    assert.equal(scheduler.status().failedTicks, 1);
    assert.equal(scheduler.status().lastWorkerStatus, "failed");
    assert.equal(warnings.some((message) => message.includes("worker failed")), true);
    assert.equal(timers.length, 1);

    timers.shift()?.();
    await flushSchedulerTick();
    assert.equal(scheduler.status().emptyTicks, 1);
  });

  it("stops pending timers", () => {
    const cleared: PlatformMaterializationWorkerSchedulerTimer[] = [];
    const scheduler = createPlatformMaterializationWorkerScheduler({
      worker: materializationWorker([]),
      intervalMs: 1000,
      setTimer: () => ({ id: "timer" }) as PlatformMaterializationWorkerSchedulerTimer,
      clearTimer: (timer) => cleared.push(timer)
    });

    scheduler.start();
    scheduler.stop();
    scheduler.stop();
    assert.equal(scheduler.status().started, false);
    assert.equal(cleared.length, 1);
  });
});

function materializationWorker(
  results: Array<PlatformMaterializationWorkerRunResult | Promise<PlatformMaterializationWorkerRunResult>>
): PlatformMaterializationWorkerService & { calls: PlatformMaterializationWorkerRunOptions[] } {
  const calls: PlatformMaterializationWorkerRunOptions[] = [];
  return {
    calls,
    async runOnce(options = {}) {
      calls.push(options);
      const next = results.shift() ?? workerResult("empty");
      return next;
    }
  };
}

function workerResult(status: "completed" | "empty" | "failed"): PlatformMaterializationWorkerRunResult {
  const base = {
    kind: "platform_materialization_worker_run" as const,
    generatedAt: "2026-06-27T00:00:00.000Z",
    namespace: "foundry-platform",
    workerId: "test-materialization-worker"
  };
  if (status === "failed") {
    return {
      ...base,
      ok: false,
      status: "failed",
      error: "handler failed"
    };
  }
  if (status === "empty") {
    return {
      ...base,
      ok: true,
      status: "empty"
    };
  }
  return {
    ...base,
    ok: true,
    status: "completed",
    job: {
      organizationId: "platform",
      spaceId: "platform-default",
      namespace: "foundry-platform",
      jobId: "job-1",
      materializationId: "materialization-1",
      kind: "global_search_rebuild",
      status: "succeeded",
      target: { kind: "global_search", stream: "global-search" },
      trigger: "scheduled",
      requestedAt: "2026-06-27T00:00:00.000Z",
      queuedAt: "2026-06-27T00:00:00.000Z",
      updatedAt: "2026-06-27T00:00:00.000Z",
      priority: 0,
      createdBy: "test",
      progress: { phase: "done" },
      diagnostics: [],
      payload: {}
    },
    writeProjection: undefined,
    publishReceipt: undefined,
    activeView: undefined,
    kernelRead: undefined
  } as PlatformMaterializationWorkerRunResult;
}

function flushSchedulerTick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
