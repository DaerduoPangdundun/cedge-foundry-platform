import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformProjectionScheduler,
  type PlatformProjectionSchedulerTimer
} from "./platform_projection_scheduler.js";
import type {
  PlatformProjectionWorkerDrainResult,
  PlatformProjectionWorkerService
} from "./platform_projection_workers.js";

describe("platform projection scheduler", () => {
  it("runs one drain at a time and skips overlapping manual runs", async () => {
    const pending = deferred<PlatformProjectionWorkerDrainResult>();
    let drains = 0;
    const scheduler = createPlatformProjectionScheduler({
      workers: workerService(async () => {
        drains += 1;
        return pending.promise;
      })
    });

    const first = scheduler.runOnce();
    const second = await scheduler.runOnce();

    assert.equal(second.status, "skipped");
    assert.equal(second.reason, "already_running");
    assert.equal(scheduler.status().running, true);
    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().skippedTicks, 1);

    pending.resolve(drainResult());
    const firstResult = await first;

    assert.equal(firstResult.status, "completed");
    assert.equal(drains, 1);
    assert.equal(scheduler.status().running, false);
    assert.equal(scheduler.status().lastError, undefined);
  });

  it("starts, unrefs, and stops the scheduled timer", () => {
    const timers: FakeTimer[] = [];
    const cleared: FakeTimer[] = [];
    const scheduler = createPlatformProjectionScheduler({
      workers: workerService(async () => drainResult()),
      intervalMs: 2500,
      setTimer: (callback, ms) => {
        const timer: FakeTimer = {
          callback,
          ms,
          unrefCalls: 0,
          unref() {
            this.unrefCalls += 1;
          }
        };
        timers.push(timer);
        return timer;
      },
      clearTimer: (timer) => {
        cleared.push(timer as FakeTimer);
      }
    });

    scheduler.start();
    scheduler.start();

    assert.equal(timers.length, 1);
    assert.equal(timers[0]?.ms, 2500);
    assert.equal(timers[0]?.unrefCalls, 1);
    assert.equal(scheduler.status().started, true);

    scheduler.stop();
    scheduler.stop();

    assert.equal(cleared.length, 1);
    assert.equal(cleared[0], timers[0]);
    assert.equal(scheduler.status().started, false);
  });

  it("continues scheduling after a failed background tick", async () => {
    const timers: FakeTimer[] = [];
    const warnings: string[] = [];
    let calls = 0;
    const scheduler = createPlatformProjectionScheduler({
      workers: workerService(async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error("drain failed");
        }
        return drainResult();
      }),
      logger: {
        warn: (message) => {
          warnings.push(String(message));
        }
      },
      setTimer: (callback, ms) => {
        const timer: FakeTimer = { callback, ms, unrefCalls: 0 };
        timers.push(timer);
        return timer;
      }
    });

    scheduler.start();
    timers[0]?.callback();
    await nextTick();

    assert.equal(scheduler.status().failures, 1);
    assert.equal(scheduler.status().lastError, "drain failed");
    assert.match(warnings[0] ?? "", /drain failed/);
    assert.equal(timers.length, 2);

    timers[1]?.callback();
    await nextTick();

    assert.equal(scheduler.status().failures, 1);
    assert.equal(scheduler.status().lastError, undefined);
    assert.equal(timers.length, 3);
  });
});

interface FakeTimer extends PlatformProjectionSchedulerTimer {
  callback: () => void;
  ms: number;
  unrefCalls: number;
}

function workerService(
  drain: () => Promise<PlatformProjectionWorkerDrainResult>
): PlatformProjectionWorkerService {
  return {
    listWorkers: () => [],
    runWorker: async (workerId) => ({
      workerId,
      status: "empty",
      transactionCount: 0
    }),
    drain
  };
}

function drainResult(): PlatformProjectionWorkerDrainResult {
  return {
    ok: true,
    generatedAt: "2026-06-13T00:00:00.000Z",
    maxBatchesPerWorker: 10,
    workers: [],
    summary: {
      workers: 0,
      batches: 0,
      completed: 0,
      empty: 0,
      notAcquired: 0,
      lostLease: 0,
      errors: 0,
      transactions: 0
    }
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}
