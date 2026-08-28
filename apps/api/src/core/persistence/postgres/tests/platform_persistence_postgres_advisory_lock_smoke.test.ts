import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlatformPersistenceAdvisoryLockTimeoutError } from "../../platform_persistence_advisory_lock.js";
import { PostgresPlatformPersistenceService, platformDatabaseUrl } from "../platform_persistence_postgres.js";
import { platformPersistencePostgresPoolConfig } from "../platform_persistence_postgres_pool_config.js";

const enabled = process.env.FOUNDRY_ADVISORY_LOCK_POSTGRES_SMOKE === "1";

describe("PostgreSQL platform advisory lock", { skip: !enabled }, () => {
  it("bounds real database lock contention and reports runtime metrics", async () => {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL advisory lock smoke.");
    const primary = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    const contender = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    let releaseFirst!: () => void;
    let markFirstAcquired!: () => void;
    const firstAcquired = new Promise<void>((resolve) => {
      markFirstAcquired = resolve;
    });
    const firstMayFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    try {
      await primary.ready();
      await contender.ready();
      const lockKey = `postgres-advisory-lock-smoke-${Date.now()}`;
      const first = primary.withAdvisoryLock(lockKey, async () => {
        markFirstAcquired();
        await firstMayFinish;
      }, { timeoutMs: 1_000 });
      await firstAcquired;

      await assert.rejects(
        () => contender.withAdvisoryLock(lockKey, async () => undefined, { timeoutMs: 50 }),
        (error: unknown) => error instanceof PlatformPersistenceAdvisoryLockTimeoutError && error.retryable
      );
      const contended = await contender.summary();
      assert.equal(contended.advisoryLocks?.active, 0);
      assert.equal(contended.advisoryLocks?.acquired, 0);
      assert.equal(contended.advisoryLocks?.timedOut, 1);
      assert.equal(contended.connectionPool?.waiting, 0);
      const primaryHeld = await primary.summary();
      assert.equal(primaryHeld.advisoryLocks?.active, 1);
      assert.equal(primaryHeld.advisoryLocks?.acquired, 1);
      assert.equal(primaryHeld.connectionPool?.waiting, 0);

      releaseFirst();
      await first;
      const released = await primary.summary();
      assert.equal(released.advisoryLocks?.active, 0);
    } finally {
      releaseFirst?.();
      await Promise.all([primary.close(), contender.close()]);
    }
  });

  it("reserves pool connections while distinct lock keys saturate connection slots", async () => {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL advisory lock smoke.");
    const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    const gates = Array.from({ length: 7 }, () => {
      let release!: () => void;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { promise, release };
    });
    const acquired = Array.from({ length: 7 }, () => {
      let mark!: () => void;
      const promise = new Promise<void>((resolve) => {
        mark = resolve;
      });
      return { promise, mark };
    });
    const prefix = `postgres-advisory-lock-slots-${Date.now()}`;
    const locks: Promise<void>[] = [];

    try {
      await persistence.ready();
      for (let index = 0; index < 6; index += 1) {
        locks.push(persistence.withAdvisoryLock(`${prefix}-${index}`, async () => {
          acquired[index]!.mark();
          await gates[index]!.promise;
        }, { timeoutMs: 2_000 }));
      }
      await Promise.all(acquired.slice(0, 6).map((entry) => entry.promise));
      const seventh = persistence.withAdvisoryLock(`${prefix}-6`, async () => {
        acquired[6]!.mark();
        await gates[6]!.promise;
      }, { timeoutMs: 2_000 });
      locks.push(seventh);

      let saturated = await persistence.summary();
      for (let attempt = 0; attempt < 20 && saturated.advisoryLocks?.connectionSlotsWaiting !== 1; attempt += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
        saturated = await persistence.summary();
      }
      assert.equal(saturated.advisoryLocks?.connectionSlotCapacity, 6);
      assert.equal(saturated.advisoryLocks?.reservedPoolConnections, 2);
      assert.equal(saturated.advisoryLocks?.connectionSlotsActive, 6);
      assert.equal(saturated.advisoryLocks?.connectionSlotsWaiting, 1);
      assert.equal(saturated.connectionPool?.waiting, 0);
      assert.equal((await persistence.ping()).ok, true);

      gates[0]!.release();
      await acquired[6]!.promise;
      const handedOff = await persistence.summary();
      assert.equal(handedOff.advisoryLocks?.connectionSlotsActive, 6);
      assert.equal(handedOff.advisoryLocks?.connectionSlotsWaiting, 0);
      assert.equal(handedOff.connectionPool?.waiting, 0);

      for (let index = 1; index < gates.length; index += 1) gates[index]!.release();
      await Promise.all(locks);
      const released = await persistence.summary();
      assert.equal(released.advisoryLocks?.connectionSlotsActive, 0);
      assert.equal(released.advisoryLocks?.connectionSlotsWaiting, 0);
    } finally {
      for (const gate of gates) gate.release();
      await Promise.allSettled(locks);
      await persistence.close();
    }
  });

  it("acquires a resource lock set larger than the reserved connection capacity on one session", async () => {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL advisory lock smoke.");
    const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      await persistence.ready();
      const prefix = `postgres-advisory-lock-set-${Date.now()}`;
      const keys = Array.from({ length: 11 }, (_, index) => `${prefix}-${index}`);
      const result = await persistence.withAdvisoryLocks(keys, async () => {
        const held = await persistence.summary();
        assert.equal(held.advisoryLocks?.connectionSlotsActive, 1);
        assert.equal(held.connectionPool?.waiting, 0);
        return "acquired";
      }, { timeoutMs: 2_000 });

      assert.equal(result, "acquired");
      const released = await persistence.summary();
      assert.equal(released.advisoryLocks?.active, 0);
      assert.equal(released.advisoryLocks?.connectionSlotsActive, 0);
    } finally {
      await persistence.close();
    }
  });

  it("applies configured pool capacity and exposes its deployment provenance", async () => {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL advisory lock smoke.");
    const persistence = new PostgresPlatformPersistenceService(
      process.cwd(),
      connectionString,
      platformPersistencePostgresPoolConfig({
        poolMax: "4",
        lockReservedConnections: "1",
        connectionTimeoutMs: "750",
        statementTimeoutMs: "30000"
      })
    );
    try {
      await persistence.ready();
      assert.equal((await persistence.ping()).ok, true);
      const summary = await persistence.summary();
      assert.equal(summary.connectionPool?.max, 4);
      assert.equal(summary.connectionPool?.connectionTimeoutMs, 750);
      assert.equal(summary.connectionPool?.configurationSource, "environment");
      assert.equal(summary.advisoryLocks?.connectionSlotCapacity, 3);
      assert.equal(summary.advisoryLocks?.reservedPoolConnections, 1);
    } finally {
      await persistence.close();
    }
  });
});
