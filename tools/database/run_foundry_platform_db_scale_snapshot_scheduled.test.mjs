import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  acquireScheduledSnapshotLock,
  parseScheduledSnapshotArgs,
  releaseScheduledSnapshotLock,
  runScheduledSnapshot,
  writeScheduledSnapshotRun
} from "./run_foundry_platform_db_scale_snapshot_scheduled.mjs";

test("scheduled snapshot arguments stay bounded and strict by default", () => {
  const defaults = parseScheduledSnapshotArgs([]);
  assert.equal(defaults.strict, true);
  assert.equal(defaults.logRetention, 96);
  const options = parseScheduledSnapshotArgs([
    "--no-strict",
    "--log-retention", "99999",
    "--lock-stale-ms", "1",
    "--state-dir", "artifacts/custom-state"
  ]);
  assert.equal(options.strict, false);
  assert.equal(options.logRetention, 10_000);
  assert.equal(options.lockStaleMs, 60_000);
  assert.equal(options.stateDir, "artifacts/custom-state");
});

test("scheduled snapshot lock skips a live overlapping owner", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-snapshot-lock-"));
  try {
    const first = await acquireScheduledSnapshotLock(dir, { now: "2026-08-01T00:00:00.000Z", pid: process.pid });
    const second = await acquireScheduledSnapshotLock(dir, { now: "2026-08-01T00:01:00.000Z", pid: process.pid });
    assert.equal(first.acquired, true);
    assert.equal(second.acquired, false);
    assert.equal(second.reason, "active_overlap");
    await releaseScheduledSnapshotLock(first);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scheduled snapshot lock recovers a stale dead owner", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-snapshot-stale-"));
  try {
    await writeFile(join(dir, "snapshot.lock.json"), JSON.stringify({ pid: 2_147_483_647, startedAt: "2026-07-01T00:00:00.000Z" }), "utf8");
    const lock = await acquireScheduledSnapshotLock(dir, {
      now: "2026-08-01T00:00:00.000Z",
      pid: process.pid,
      lockStaleMs: 60_000
    });
    assert.equal(lock.acquired, true);
    assert.equal(lock.owner.pid, process.pid);
    await releaseScheduledSnapshotLock(lock);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scheduled snapshot lock fails closed without replacing future lock evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-snapshot-future-lock-"));
  const lockPath = join(dir, "snapshot.lock.json");
  const owner = { pid: 2_147_483_647, startedAt: "2026-08-01T04:00:00.000Z" };
  try {
    await writeFile(lockPath, JSON.stringify(owner), "utf8");
    const lock = await acquireScheduledSnapshotLock(dir, {
      now: "2026-08-01T00:00:00.000Z",
      pid: process.pid,
      lockStaleMs: 60_000,
      clockSkewToleranceMs: 5 * 60 * 1000
    });
    assert.equal(lock.acquired, false);
    assert.equal(lock.reason, "lock_clock_skew_detected");
    assert.equal(lock.futureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(lock.clockSkewCompliant, false);
    assert.deepEqual(JSON.parse(await readFile(lockPath, "utf8")), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scheduled snapshot run records are retained with a bounded latest pointer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-snapshot-runs-"));
  try {
    for (let index = 0; index < 6; index += 1) {
      await writeScheduledSnapshotRun(dir, {
        startedAt: `2026-08-01T00:0${index}:00.000Z`,
        completedAt: `2026-08-01T00:0${index}:01.000Z`,
        outcome: "completed",
        status: "ok"
      }, { logRetention: 4 });
    }
    const names = await readdir(join(dir, "runs"));
    const latest = JSON.parse(await readFile(join(dir, "latest-status.json"), "utf8"));
    assert.equal(names.length, 4);
    assert.equal(latest.startedAt, "2026-08-01T00:05:00.000Z");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scheduled snapshot runner writes compact success and failure evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-snapshot-root-"));
  let nowIndex = 0;
  const times = ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:02.000Z"];
  try {
    const success = await runScheduledSnapshot({
      outputDir: "artifacts/snapshots",
      stateDir: "artifacts/state"
    }, {
      root,
      now: () => times[nowIndex++],
      runSnapshot: async () => ({
        summary: { status: "ok", failedChecks: 0, attentionChecks: 0, criticalChecks: 0 },
        artifacts: { reportPath: join(root, "artifacts", "snapshots", "report.json") }
      })
    });
    assert.equal(success.outcome, "completed");
    assert.equal(success.durationMs, 2000);
    assert.equal((await readFile(success.runPath, "utf8")).includes("reportPath"), true);

    nowIndex = 0;
    const failed = await runScheduledSnapshot({
      outputDir: "artifacts/snapshots",
      stateDir: "artifacts/failure-state"
    }, {
      root,
      now: () => times[nowIndex++],
      runSnapshot: async () => { throw new Error("synthetic snapshot failure"); }
    });
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.status, "critical");
    assert.equal(failed.error, "synthetic snapshot failure");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("scheduled snapshot fails closed when completion precedes start beyond clock tolerance", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-snapshot-duration-skew-"));
  let nowIndex = 0;
  try {
    const result = await runScheduledSnapshot({
      outputDir: "artifacts/snapshots",
      stateDir: "artifacts/state"
    }, {
      root,
      now: () => ["2026-08-01T04:00:00.000Z", "2026-08-01T00:00:00.000Z"][nowIndex++],
      runSnapshot: async () => ({
        summary: { status: "ok", failedChecks: 0, attentionChecks: 0, criticalChecks: 0 },
        artifacts: { reportPath: join(root, "artifacts", "snapshots", "report.json") }
      })
    });
    assert.equal(result.status, "critical");
    assert.equal(result.outcome, "failed_clock_skew");
    assert.equal(result.durationFutureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(result.clockSkewCompliant, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("scheduled snapshot paths cannot escape the repository root", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-snapshot-boundary-"));
  try {
    await assert.rejects(
      runScheduledSnapshot({ outputDir: "..", stateDir: "artifacts/state" }, { root }),
      /below the repository root/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
