import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  acquireBackupCycleLock,
  backupCycleCommandPlan,
  parseBackupCycleArgs,
  releaseBackupCycleLock,
  runBackupCycle,
  writeBackupCycleRun
} from "./run_foundry_platform_postgres_backup_cycle_scheduled.mjs";

test("backup cycle arguments and command plan stay bounded and ordered", () => {
  const defaults = parseBackupCycleArgs([]);
  assert.equal(defaults.logRetention, 64);
  assert.equal(defaults.stepTimeoutMs, 45 * 60 * 1000);
  assert.equal(defaults.outputTailBytes, 8 * 1024);
  const bounded = parseBackupCycleArgs([
    "--log-retention", "99999",
    "--step-timeout-ms", "1",
    "--output-tail-bytes", "999999"
  ]);
  assert.equal(bounded.logRetention, 10_000);
  assert.equal(bounded.stepTimeoutMs, 60_000);
  assert.equal(bounded.outputTailBytes, 64 * 1024);
  const plan = backupCycleCommandPlan("C:/repo");
  assert.deepEqual(plan.map((step) => step.id), [
    "encrypted-backup",
    "isolated-restore-verification",
    "verified-retention",
    "strict-protection-status"
  ]);
  assert.equal(plan.find((step) => step.id === "isolated-restore-verification").args.includes("-FullReconciliation"), true);
  assert.equal(plan.find((step) => step.id === "encrypted-backup").args.includes("-ProtectionGrade"), true);
  assert.equal(plan.at(-1).command, process.execPath);
  assert.ok(plan.at(-1).args.includes("--summary-only"));
  assert.ok(plan.at(-1).args.some((arg) => arg.endsWith("node_modules\\tsx\\dist\\cli.mjs") || arg.endsWith("node_modules/tsx/dist/cli.mjs")));

  const replicaPlan = backupCycleCommandPlan("C:/repo", {
    PLATFORM_POSTGRES_BACKUP_REPLICA_BACKEND: "s3",
    PLATFORM_POSTGRES_BACKUP_REPLICA_BUCKET: "off-host",
    PLATFORM_POSTGRES_BACKUP_REPLICA_REGION: "ap-east-1",
    PLATFORM_POSTGRES_BACKUP_REPLICA_ACCESS_KEY_ID: "access",
    PLATFORM_POSTGRES_BACKUP_REPLICA_SECRET_ACCESS_KEY: "secret",
    PLATFORM_POSTGRES_BACKUP_REPLICA_SOURCE_ID: "foundry-dev-01"
  });
  assert.deepEqual(replicaPlan.map((step) => step.id), [
    "encrypted-backup",
    "isolated-restore-verification",
    "off-host-replica",
    "off-host-replica-status",
    "verified-retention",
    "strict-protection-status"
  ]);
});

test("backup cycle lock skips live overlap and recovers stale dead owner", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-backup-lock-"));
  try {
    const first = await acquireBackupCycleLock(dir, {
      now: "2026-08-01T00:00:00.000Z",
      pid: process.pid,
      lockStaleMs: 60_000
    });
    const overlap = await acquireBackupCycleLock(dir, {
      now: "2026-08-01T00:01:00.000Z",
      pid: process.pid,
      lockStaleMs: 60_000
    });
    assert.equal(first.acquired, true);
    assert.equal(overlap.acquired, false);
    assert.equal(overlap.reason, "active_overlap");
    await releaseBackupCycleLock(first);

    await writeFile(join(dir, "backup-cycle.lock.json"), JSON.stringify({
      pid: 2_147_483_647,
      startedAt: "2026-07-01T00:00:00.000Z"
    }), "utf8");
    const recovered = await acquireBackupCycleLock(dir, {
      now: "2026-08-01T00:00:00.000Z",
      pid: process.pid,
      lockStaleMs: 60_000
    });
    assert.equal(recovered.acquired, true);
    await releaseBackupCycleLock(recovered);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("backup cycle lock recovers a recent dead owner after a short grace", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-backup-dead-lock-"));
  try {
    await writeFile(join(dir, "backup-cycle.lock.json"), JSON.stringify({
      pid: 2_147_483_647,
      startedAt: "2026-08-01T00:00:00.000Z"
    }), "utf8");
    const lock = await acquireBackupCycleLock(dir, {
      now: "2026-08-01T00:00:06.000Z",
      lockStaleMs: 2 * 60 * 60 * 1000,
      deadOwnerGraceMs: 5_000
    });
    assert.equal(lock.acquired, true);
    await releaseBackupCycleLock(lock);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("backup cycle lock fails closed without replacing future lock evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-backup-future-lock-"));
  const lockPath = join(dir, "backup-cycle.lock.json");
  const owner = { pid: 2_147_483_647, startedAt: "2026-08-01T04:00:00.000Z" };
  try {
    await writeFile(lockPath, JSON.stringify(owner), "utf8");
    const lock = await acquireBackupCycleLock(dir, {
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

test("successful cycle records backup, restore, retention, and strict protection evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-cycle-"));
  const commands = [
    { id: "encrypted-backup" },
    { id: "isolated-restore-verification" },
    { id: "verified-retention" },
    { id: "strict-protection-status" }
  ];
  const outputs = {
    "encrypted-backup": "backup=C:\\repo\\backups\\postgres\\backup.dump.enc\n",
    "isolated-restore-verification": "evidence=C:\\repo\\backups\\postgres\\restore.json\n",
    "verified-retention": "report=C:\\repo\\backups\\postgres\\retention.json\n",
    "strict-protection-status": JSON.stringify({
      status: "ok",
      summary: {
        protectionReady: true,
        total: 2,
        verified: 2,
        encrypted: 2,
        plaintext: 0,
        backupAgeHours: 0.01,
        rpoCompliant: true,
        rtoCompliant: true
      }
    })
  };
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: commands,
      now: () => ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:04.000Z"][nowIndex++],
      runCommand: async (step) => ({ exitCode: 0, timedOut: false, durationMs: 1000, stdoutTail: outputs[step.id], stderrTail: "" })
    });
    assert.equal(result.status, "ok");
    assert.equal(result.outcome, "completed");
    assert.equal(result.steps.length, 4);
    assert.equal(result.protection.verified, 2);
    assert.match(result.backupPath, /backup\.dump\.enc$/);
    assert.match(result.restoreEvidencePath, /restore\.json$/);
    assert.match(result.retentionReportPath, /retention\.json$/);
    const latest = JSON.parse(await readFile(join(root, "artifacts/state/latest-status.json"), "utf8"));
    assert.equal(latest.status, "ok");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup cycle fails closed when completion precedes start beyond clock tolerance", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-duration-skew-"));
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: [{ id: "strict-protection-status" }],
      now: () => ["2026-08-01T04:00:00.000Z", "2026-08-01T00:00:00.000Z"][nowIndex++],
      runCommand: async () => ({
        exitCode: 0,
        timedOut: false,
        durationMs: 1000,
        stdoutTail: JSON.stringify({ status: "ok", summary: { protectionReady: true } }),
        stderrTail: ""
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

test("cycle stops before retention when restore verification fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-failure-"));
  const invoked = [];
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: [
        { id: "encrypted-backup" },
        { id: "isolated-restore-verification" },
        { id: "verified-retention" },
        { id: "strict-protection-status" }
      ],
      now: () => ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:02.000Z"][nowIndex++],
      runCommand: async (step) => {
        invoked.push(step.id);
        return { exitCode: step.id === "isolated-restore-verification" ? 1 : 0, timedOut: false, durationMs: 1000, stdoutTail: "", stderrTail: "synthetic failure" };
      }
    });
    assert.equal(result.status, "critical");
    assert.deepEqual(invoked, ["encrypted-backup", "isolated-restore-verification"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("configured off-host replica is verified before retention", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-replica-cycle-"));
  const invoked = [];
  const commands = [
    { id: "encrypted-backup" },
    { id: "isolated-restore-verification" },
    { id: "off-host-replica" },
    { id: "off-host-replica-status" },
    { id: "verified-retention" },
    { id: "strict-protection-status" }
  ];
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: commands,
      now: () => ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:06.000Z"][nowIndex++],
      runCommand: async (step) => {
        invoked.push(step.id);
        if (step.id === "off-host-replica") return { exitCode: 0, timedOut: false, stdoutTail: JSON.stringify({ status: "ok", summary: { offHostReady: true, backupFilename: "backup.dump.enc", backupSha256: "A".repeat(64), remoteReceiptKey: "receipt.json", evidencePath: join(root, "backups/postgres/replica.json") } }), stderrTail: "" };
        if (step.id === "off-host-replica-status") return { exitCode: 0, timedOut: false, stdoutTail: JSON.stringify({ status: "ok", summary: { offHostReady: true, remoteReceiptVerified: true, latestBackupFilename: "backup.dump.enc", latestBackupSha256: "A".repeat(64), remoteReceiptKey: "receipt.json" } }), stderrTail: "" };
        if (step.id === "strict-protection-status") return { exitCode: 0, timedOut: false, stdoutTail: JSON.stringify({ status: "ok", summary: { protectionReady: true } }), stderrTail: "" };
        return { exitCode: 0, timedOut: false, stdoutTail: "", stderrTail: "" };
      }
    });
    assert.equal(result.status, "ok");
    assert.deepEqual(invoked, commands.map((step) => step.id));
    assert.equal(result.offHostReplica.offHostReady, true);
    assert.equal(result.offHostReplica.remoteReceiptVerified, true);
    assert.match(result.replicaEvidencePath, /replica\.json$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("configured replica failure stops before retention", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-replica-failure-"));
  const invoked = [];
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: [
        { id: "encrypted-backup" },
        { id: "isolated-restore-verification" },
        { id: "off-host-replica" },
        { id: "off-host-replica-status" },
        { id: "verified-retention" },
        { id: "strict-protection-status" }
      ],
      now: () => ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:03.000Z"][nowIndex++],
      runCommand: async (step) => {
        invoked.push(step.id);
        return { exitCode: step.id === "off-host-replica" ? 1 : 0, timedOut: false, stdoutTail: "", stderrTail: "synthetic replica failure" };
      }
    });
    assert.equal(result.status, "critical");
    assert.deepEqual(invoked, ["encrypted-backup", "isolated-restore-verification", "off-host-replica"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("unexpected cycle errors still release the lock and persist failure evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-error-"));
  let nowIndex = 0;
  try {
    const result = await runBackupCycle({ stateDir: "artifacts/state" }, {
      root,
      commandPlan: [{ id: "encrypted-backup" }],
      now: () => ["2026-08-01T00:00:00.000Z", "2026-08-01T00:00:01.000Z"][nowIndex++],
      runCommand: async () => { throw new Error("synthetic runner error"); }
    });
    assert.equal(result.status, "critical");
    assert.equal(result.error, "synthetic runner error");
    assert.equal(await readFile(join(root, "artifacts/state/backup-cycle.lock.json"), "utf8").catch(() => undefined), undefined);
    assert.equal(JSON.parse(await readFile(join(root, "artifacts/state/latest-status.json"), "utf8")).outcome, "failed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup cycle run evidence retention is bounded", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-backup-runs-"));
  try {
    for (let index = 0; index < 6; index += 1) {
      await writeBackupCycleRun(dir, {
        startedAt: `2026-08-01T00:0${index}:00.000Z`,
        completedAt: `2026-08-01T00:0${index}:01.000Z`,
        outcome: "completed",
        status: "ok"
      }, { logRetention: 4 });
    }
    assert.equal((await readdir(join(dir, "runs"))).length, 4);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("backup cycle state cannot escape repository root", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-boundary-"));
  try {
    await assert.rejects(runBackupCycle({ stateDir: ".." }, { root }), /below the repository root/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
