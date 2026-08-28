import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import {
  PlatformPersistenceAdvisoryLockAdmission,
  PlatformPersistenceAdvisoryLockConnectionAdmission,
  PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError,
  platformAdvisoryLockConnectionSlotCapacity
} from "./platform_persistence_advisory_lock.js";

describe("platform persistence advisory locks", () => {
  it("bounds lock waiting and exposes process-local contention metrics", async () => {
    const persistence = createMemoryPlatformPersistence();
    let releaseFirst!: () => void;
    const firstMayFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const first = persistence.withAdvisoryLock!("shared-release", async () => {
      await firstMayFinish;
      return "first";
    });

    await assert.rejects(
      () => persistence.withAdvisoryLock!("shared-release", async () => "second", { timeoutMs: 10 }),
      (error: unknown) => {
        assert.ok(error instanceof PlatformPersistenceAdvisoryLockTimeoutError);
        assert.equal(error.status, 503);
        assert.equal(error.retryable, true);
        assert.equal(error.timeoutMs, 10);
        return true;
      }
    );

    const contended = await persistence.summary();
    assert.equal(contended.advisoryLocks?.active, 1);
    assert.equal(contended.advisoryLocks?.acquired, 1);
    assert.equal(contended.advisoryLocks?.timedOut, 1);
    assert.equal(contended.advisoryLocks?.rejected, 0);
    assert.equal(contended.advisoryLocks?.queueCapacity, 64);
    assert.equal(contended.advisoryLocks?.connectionSlotCapacity, 0);
    assert.equal(contended.advisoryLocks?.waiting, 0);

    releaseFirst();
    assert.equal(await first, "first");
    const released = await persistence.summary();
    assert.equal(released.advisoryLocks?.active, 0);
  });

  it("keeps same-key admission FIFO and rejects excess queued work", async () => {
    const admission = new PlatformPersistenceAdvisoryLockAdmission(1);
    const first = await admission.enter("shared-release", 100);
    const secondPromise = admission.enter("shared-release", 100);

    await assert.rejects(
      () => admission.enter("shared-release", 100),
      (error: unknown) => {
        assert.ok(error instanceof PlatformPersistenceAdvisoryLockOverloadError);
        assert.equal(error.queueCapacity, 1);
        assert.equal(error.queued, 1);
        assert.equal(error.retryable, true);
        return true;
      }
    );

    first.release();
    const second = await secondPromise;
    second.release();
  });

  it("reserves pool capacity and admits distinct-key connection work FIFO", async () => {
    assert.equal(platformAdvisoryLockConnectionSlotCapacity(8), 6);
    assert.equal(platformAdvisoryLockConnectionSlotCapacity(1), 1);
    const admission = new PlatformPersistenceAdvisoryLockConnectionAdmission(1, 2, 2);
    const first = await admission.enter(100);
    const order: string[] = [];
    const secondPromise = admission.enter(100).then((permit) => {
      order.push("second");
      return permit;
    });
    const thirdPromise = admission.enter(100).then((permit) => {
      order.push("third");
      return permit;
    });

    assert.deepEqual(admission.snapshot(), {
      active: 1,
      waiting: 2,
      capacity: 1,
      reservedPoolConnections: 2
    });
    await assert.rejects(
      () => admission.enter(100),
      (error: unknown) => error instanceof PlatformPersistenceAdvisoryLockOverloadError
        && error.queueCapacity === 2
        && error.queued === 2
    );

    first.release();
    const second = await secondPromise;
    assert.deepEqual(order, ["second"]);
    second.release();
    const third = await thirdPromise;
    assert.deepEqual(order, ["second", "third"]);
    third.release();
    assert.deepEqual(admission.snapshot(), {
      active: 0,
      waiting: 0,
      capacity: 1,
      reservedPoolConnections: 2
    });
  });

  it("removes timed-out connection-slot waiters without leaking capacity", async () => {
    const admission = new PlatformPersistenceAdvisoryLockConnectionAdmission(1, 1, 2);
    const first = await admission.enter(100);
    await assert.rejects(
      () => admission.enter(10),
      (error: unknown) => error instanceof PlatformPersistenceAdvisoryLockTimeoutError
    );
    assert.equal(admission.snapshot().waiting, 0);
    first.release();
    const next = await admission.enter(100);
    next.release();
    assert.equal(admission.snapshot().active, 0);
  });
});
