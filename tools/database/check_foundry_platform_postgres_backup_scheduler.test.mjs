import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkBackupSchedulerHealth,
  parseBackupSchedulerHealthArgs
} from "./check_foundry_platform_postgres_backup_scheduler.mjs";

const completedAt = "2026-08-01T00:00:00.000Z";

test("backup scheduler health arguments stay bounded and strict only when requested", () => {
  const defaults = parseBackupSchedulerHealthArgs([]);
  assert.equal(defaults.expectedIntervalHours, 12);
  assert.equal(defaults.warningAgeMs, 18 * 60 * 60 * 1000);
  assert.equal(defaults.criticalAgeMs, 25 * 60 * 60 * 1000);
  assert.equal(defaults.clockSkewToleranceMs, 5 * 60 * 1000);
  assert.equal(defaults.strict, false);
  const bounded = parseBackupSchedulerHealthArgs(["--strict", "--no-task", "--recent-run-limit", "999"]);
  assert.equal(bounded.strict, true);
  assert.equal(bounded.requireTask, false);
  assert.equal(bounded.recentRunLimit, 100);
});

test("backup scheduler health rejects future completion evidence beyond clock tolerance", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-future-"));
  try {
    await writeHealthyState(root);
    const report = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-07-31T20:00:00.000Z")
    });
    assert.equal(report.status, "critical");
    assert.equal(report.summary.latestFutureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(report.summary.clockSkewCompliant, false);
    assert.ok(report.summary.findings.some((item) => item.code === "backup_scheduler_clock_skew_detected"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health rejects a future lock timestamp", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-future-lock-health-"));
  try {
    await writeHealthyState(root);
    const stateDir = join(root, "artifacts", "db-backup-scheduler");
    await writeFile(join(stateDir, "backup-cycle.lock.json"), JSON.stringify({
      pid: 2_147_483_647,
      startedAt: "2026-08-01T04:00:00.000Z"
    }), "utf8");
    const report = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T00:00:00.000Z")
    });
    assert.equal(report.status, "critical");
    assert.equal(report.summary.lockFutureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(report.summary.lockClockSkewCompliant, false);
    assert.equal(report.summary.clockSkewCompliant, false);
    assert.ok(report.summary.findings.some((item) => item.code === "backup_scheduler_lock_clock_skew_detected"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function writeHealthyState(root, overrides = {}) {
  const stateDir = join(root, "artifacts", "db-backup-scheduler");
  const backupDir = join(root, "backups", "postgres");
  await mkdir(join(stateDir, "runs"), { recursive: true });
  await mkdir(backupDir, { recursive: true });
  const paths = {
    backupPath: join(backupDir, "foundry_platform-test.dump.enc"),
    restoreEvidencePath: join(backupDir, "restore-verification-test.json"),
    retentionReportPath: join(backupDir, "retention-test.json")
  };
  await Promise.all([paths.backupPath, paths.restoreEvidencePath].map((path) => writeFile(path, "{}", "utf8")));
  const latest = {
    startedAt: "2026-07-31T23:59:30.000Z",
    completedAt,
    outcome: "completed",
    status: "ok",
    ...paths,
    protection: { status: "ok", protectionReady: true, verified: 2 },
    steps: [
      "encrypted-backup",
      "isolated-restore-verification",
      "verified-retention",
      "strict-protection-status"
    ].map((id) => ({ id, exitCode: 0, timedOut: false, durationMs: id === "isolated-restore-verification" ? 30_000 : 1000 })),
    durationMs: 35_000,
    ...overrides
  };
  const verified = Number(latest.protection?.verified ?? 0);
  await writeFile(latest.retentionReportPath, JSON.stringify({
    kind: "platform_postgres_backup_retention",
    generatedAt: completedAt,
    status: "ok",
    applied: true,
    inventoryCount: verified,
    integrityEvidenceBackedCount: verified,
    integrityCheckedCount: verified,
    integrityMatchedCount: verified,
    integrityMismatchCount: 0,
    integrityUncheckedCount: 0,
    integrityCheckedBytes: verified * 10,
    integrityHashedCount: verified,
    integrityHashedBytes: verified * 10,
    integrityCachedCount: 0,
    integrityStaleCount: 0,
    integrityFailures: []
  }), "utf8");
  await writeFile(join(stateDir, "latest-status.json"), JSON.stringify(latest), "utf8");
  await writeFile(join(stateDir, "runs", "healthy.json"), JSON.stringify(latest), "utf8");
  return latest;
}

function healthyTask(root, overrides = {}) {
  return {
    available: true,
    installed: true,
    enabled: true,
    state: "Ready",
    lastTaskResult: 0,
    repetitionInterval: "PT12H",
    multipleInstances: "IgnoreNew",
    restartCount: 3,
    restartInterval: "PT15M",
    workingDirectory: root,
    executable: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    arguments: "-NoProfile -NonInteractive -File run_foundry_platform_postgres_backup_task.ps1",
    nextRunTime: "2026-08-01T12:00:00.000Z",
    ...overrides
  };
}

test("backup scheduler health accepts fresh complete evidence and hardened task", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-health-"));
  try {
    await writeHealthyState(root);
    const report = await checkBackupSchedulerHealth({ requireTask: true }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z"),
      readTaskStatus: async () => healthyTask(root)
    });
    assert.equal(report.status, "ok");
    assert.equal(report.summary.verifiedBackups, 2);
    assert.equal(report.summary.backupIntegrityStatus, "ok");
    assert.equal(report.summary.backupIntegrityMatched, 2);
    assert.equal(report.summary.backupIntegrityMismatches, 0);
    assert.equal(report.summary.restoreDurationLatestMs, 30_000);
    assert.equal(report.summary.restoreDurationBudgetStatus, "ok");
    assert.equal(report.summary.cycleScheduleBudgetStatus, "ok");
    assert.equal(report.summary.taskInstalled, true);
    assert.deepEqual(report.summary.findings, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health fails closed on corrupt or incomplete backup integrity evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-integrity-"));
  try {
    const latest = await writeHealthyState(root);
    await writeFile(latest.retentionReportPath, JSON.stringify({
      kind: "platform_postgres_backup_retention",
      generatedAt: completedAt,
      status: "critical",
      applied: true,
      inventoryCount: 2,
      integrityEvidenceBackedCount: 2,
      integrityCheckedCount: 2,
      integrityMatchedCount: 1,
      integrityMismatchCount: 1,
      integrityUncheckedCount: 0,
      integrityCheckedBytes: 20,
      integrityHashedCount: 2,
      integrityHashedBytes: 20,
      integrityCachedCount: 0,
      integrityStaleCount: 0,
      integrityFailures: [{ filename: "corrupt.dump.enc" }]
    }), "utf8");
    const corrupt = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    const corruptCodes = corrupt.summary.findings.map((item) => item.code);
    assert.ok(corruptCodes.includes("backup_scheduler_backup_integrity_failed"));
    assert.ok(corruptCodes.includes("backup_scheduler_backup_integrity_coverage_insufficient"));

    await writeFile(latest.retentionReportPath, "{}", "utf8");
    const malformed = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    assert.ok(malformed.summary.findings.some((item) => item.code === "backup_scheduler_retention_integrity_invalid"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health fails closed on stale or incomplete cycle evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-stale-"));
  try {
    await writeHealthyState(root, {
      status: "critical",
      outcome: "failed",
      protection: { status: "critical", protectionReady: false, verified: 0 },
      steps: [{ id: "encrypted-backup", exitCode: 0, timedOut: false }]
    });
    const report = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-03T00:00:00.000Z")
    });
    assert.equal(report.status, "critical");
    const codes = report.summary.findings.map((item) => item.code);
    assert.ok(codes.includes("backup_scheduler_evidence_critical_stale"));
    assert.ok(codes.includes("backup_scheduler_latest_not_ok"));
    assert.ok(codes.includes("backup_scheduler_step_contract_failed"));
    assert.ok(codes.includes("backup_scheduler_protection_not_ready"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health requires configured off-host replica evidence and remote verification", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-replica-health-"));
  try {
    const latest = await writeHealthyState(root, {
      replicaEvidencePath: join(root, "backups", "postgres", "replica-receipt-test.json"),
      offHostReplica: { configured: true, status: "ok", offHostReady: true, remoteReceiptVerified: true },
      steps: [
        "encrypted-backup",
        "isolated-restore-verification",
        "off-host-replica",
        "off-host-replica-status",
        "verified-retention",
        "strict-protection-status"
      ].map((id) => ({ id, exitCode: 0, timedOut: false, durationMs: id === "isolated-restore-verification" ? 30_000 : 1000 }))
    });
    await writeFile(latest.replicaEvidencePath, "{}", "utf8");
    const healthy = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    assert.equal(healthy.status, "ok");
    assert.equal(healthy.summary.offHostReady, true);

    await writeHealthyState(root, {
      offHostReplica: { configured: true, status: "critical", offHostReady: false, remoteReceiptVerified: false }
    });
    const failed = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    assert.ok(failed.summary.findings.some((item) => item.code === "backup_scheduler_replica_not_ready"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health detects missing and drifted Windows tasks", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-task-"));
  try {
    await writeHealthyState(root);
    const missing = await checkBackupSchedulerHealth({ requireTask: true }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z"),
      readTaskStatus: async () => ({ available: true, installed: false })
    });
    assert.ok(missing.summary.findings.some((item) => item.code === "backup_scheduler_task_missing"));

    const drifted = await checkBackupSchedulerHealth({ requireTask: true }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z"),
      readTaskStatus: async () => healthyTask(root, {
        repetitionInterval: "PT24H",
        multipleInstances: "Parallel",
        arguments: "unexpected.mjs"
      })
    });
    const codes = drifted.summary.findings.map((item) => item.code);
    assert.ok(codes.includes("backup_scheduler_task_interval_drift"));
    assert.ok(codes.includes("backup_scheduler_task_overlap_policy_drift"));
    assert.ok(codes.includes("backup_scheduler_task_action_drift"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health surfaces restore and schedule duration budget pressure", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-duration-"));
  try {
    await writeHealthyState(root, {
      durationMs: 7 * 60 * 60_000,
      steps: [
        { id: "encrypted-backup", exitCode: 0, timedOut: false, durationMs: 1000 },
        { id: "isolated-restore-verification", exitCode: 0, timedOut: false, durationMs: 11 * 60_000 },
        { id: "verified-retention", exitCode: 0, timedOut: false, durationMs: 1000 },
        { id: "strict-protection-status", exitCode: 0, timedOut: false, durationMs: 1000 }
      ]
    });
    const report = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    assert.equal(report.status, "attention");
    assert.equal(report.summary.restoreDurationBudgetStatus, "attention");
    assert.equal(report.summary.cycleScheduleBudgetStatus, "attention");
    const codes = report.summary.findings.map((item) => item.code);
    assert.ok(codes.includes("backup_scheduler_restore_duration_budget_pressure"));
    assert.ok(codes.includes("backup_scheduler_cycle_schedule_budget_pressure"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup scheduler health rejects evidence and state paths outside repository", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-path-"));
  try {
    await writeHealthyState(root, { backupPath: join(root, "..", "escaped.dump.enc") });
    const report = await checkBackupSchedulerHealth({ requireTask: false }, {
      root,
      now: () => new Date("2026-08-01T01:00:00.000Z")
    });
    assert.ok(report.summary.findings.some((item) => item.code === "backup_scheduler_backup_evidence_path_escape"));
    await assert.rejects(checkBackupSchedulerHealth({ stateDir: "..", requireTask: false }, { root }), /below the repository root/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
