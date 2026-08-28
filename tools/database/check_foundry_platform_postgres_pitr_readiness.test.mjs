import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkPitrReadiness,
  evaluatePitrReadiness,
  parsePitrReadinessArgs,
  readPitrEvidence
} from "./check_foundry_platform_postgres_pitr_readiness.mjs";

const sha = "A".repeat(64);
const now = "2026-08-10T01:00:00.000Z";

function readyWal(overrides = {}) {
  return {
    settings: { available: true },
    durability: { reasons: [], archiveEnabled: true, archiveTargetConfigured: true, walLevel: "replica" },
    archiver: { available: true, status: "ok", unresolvedFailure: false, archivedCount: 10, lastArchivedAt: "2026-08-10T00:45:00.000Z" },
    ...overrides
  };
}

function readyEvidence(overrides = {}) {
  return {
    directory: "artifacts/postgres-pitr",
    baseBackups: [{
      kind: "platform_postgres_pitr_base_backup_evidence",
      completedAt: "2026-08-10T00:00:00.000Z",
      completedAtMs: Date.parse("2026-08-10T00:00:00.000Z"),
      backupIdentitySha256: sha,
      backupLabel: "20260810-000000F",
      databaseSystemId: "1234567890123456789",
      offHostVerified: true
    }],
    recoveryDrills: [{
      kind: "platform_postgres_pitr_recovery_drill_evidence",
      completedAt: "2026-08-10T00:30:00.000Z",
      completedAtMs: Date.parse("2026-08-10T00:30:00.000Z"),
      baseBackupIdentitySha256: sha,
      baseBackupLabel: "20260810-000000F",
      databaseSystemId: "1234567890123456789",
      durationSeconds: 300
    }],
    scheduler: {
      kind: "platform_postgres_pitr_scheduled_backup_run",
      version: 1,
      outcome: "succeeded",
      completedAt: "2026-08-10T00:40:00.000Z",
      completedAtMs: Date.parse("2026-08-10T00:40:00.000Z"),
      selectedType: "incr",
      backupLabel: "20260810-000000F"
    },
    ...overrides
  };
}

test("PITR readiness arguments are explicit and bounded", () => {
  const defaults = parsePitrReadinessArgs([]);
  assert.equal(defaults.strict, false);
  assert.equal(defaults.maxBaseBackupAgeMs, 25 * 60 * 60 * 1000);
  assert.equal(defaults.maxSchedulerSuccessAgeMs, 12 * 60 * 60 * 1000);
  assert.equal(defaults.clockSkewToleranceMs, 5 * 60 * 1000);
  const bounded = parsePitrReadinessArgs(["--strict", "--max-base-backup-age-hours", "9999", "--target-rto-minutes", "0"]);
  assert.equal(bounded.strict, true);
  assert.equal(bounded.maxBaseBackupAgeMs, 720 * 60 * 60 * 1000);
  assert.equal(bounded.targetRtoMinutes, 1);
});

test("PITR gate rejects future WAL, base backup, scheduler, and drill evidence", () => {
  const report = evaluatePitrReadiness(
    readyWal(),
    readyEvidence(),
    {},
    "2026-08-09T20:00:00.000Z"
  );
  assert.equal(report.status, "critical");
  assert.equal(report.summary.pitrReady, false);
  assert.equal(report.summary.clockSkewCompliant, false);
  assert.deepEqual(report.summary.clockSkewSources, ["wal_archive", "base_backup", "scheduler", "recovery_drill"]);
  assert.ok(report.summary.findings.some((item) => item.code === "pitr_clock_skew_detected"));
});

test("PITR gate rejects archive-disabled pg_dump-only protection", () => {
  const report = evaluatePitrReadiness({
    settings: { available: true },
    durability: { reasons: [], archiveEnabled: false, archiveTargetConfigured: false, walLevel: "replica" },
    archiver: { available: true, status: "ok", archivedCount: 0 }
  }, { baseBackups: [], recoveryDrills: [] }, {}, now);
  assert.equal(report.summary.pitrReady, false);
  const codes = report.summary.findings.map((item) => item.code);
  assert.ok(codes.includes("pitr_archive_mode_disabled"));
  assert.ok(codes.includes("pitr_base_backup_missing"));
  assert.ok(codes.includes("pitr_recovery_drill_missing"));
});

test("PITR gate requires a base backup and matching recovery drill even when WAL archive is healthy", () => {
  const report = evaluatePitrReadiness(readyWal(), { baseBackups: [], recoveryDrills: [] }, {}, now);
  assert.equal(report.status, "attention");
  assert.equal(report.summary.pitrReady, false);
  assert.ok(report.summary.findings.some((item) => item.code === "pitr_base_backup_missing"));
});

test("PITR gate requires fresh successful scheduled physical backup evidence", () => {
  const missing = evaluatePitrReadiness(readyWal(), readyEvidence({ scheduler: undefined }), {}, now);
  assert.ok(missing.summary.findings.some((item) => item.code === "pitr_backup_scheduler_unproven"));
  const stale = evaluatePitrReadiness(readyWal(), readyEvidence({ scheduler: {
    ...readyEvidence().scheduler,
    completedAtMs: Date.parse("2026-08-01T00:00:00.000Z")
  } }), {}, now);
  assert.ok(stale.summary.findings.some((item) => item.code === "pitr_backup_scheduler_stale"));
});

test("PITR gate accepts fresh WAL, off-host base backup, and matching recovery drill", () => {
  const report = evaluatePitrReadiness(readyWal(), readyEvidence(), {}, now);
  assert.equal(report.status, "ok");
  assert.equal(report.summary.pitrReady, true);
  assert.equal(report.summary.baseBackupOffHostVerified, true);
  assert.equal(report.summary.recoveryDrillDurationSeconds, 300);
});

test("PITR gate keeps a fresh recovery drill valid when newer incrementals extend the same database chain", () => {
  const previous = readyEvidence().baseBackups[0];
  const latest = {
    ...previous,
    completedAt: "2026-08-10T00:50:00.000Z",
    completedAtMs: Date.parse("2026-08-10T00:50:00.000Z"),
    backupIdentitySha256: "B".repeat(64),
    backupLabel: "20260810-000000F_20260810-005000I",
    backupType: "incr",
    chainFullBackupLabel: previous.backupLabel
  };
  const report = evaluatePitrReadiness(readyWal(), readyEvidence({ baseBackups: [latest, previous] }), {}, now);
  assert.equal(report.status, "ok");
  assert.equal(report.summary.pitrReady, true);
  assert.equal(report.summary.baseBackupCompletedAt, latest.completedAt);
  assert.equal(report.summary.recoveryDrillBackupLabel, previous.backupLabel);
});

test("PITR gate fails closed on stale WAL, stale evidence, RTO breach, and archiver failure", () => {
  const evidence = readyEvidence({
    baseBackups: [{ ...readyEvidence().baseBackups[0], completedAtMs: Date.parse("2026-08-01T00:00:00.000Z") }],
    recoveryDrills: [{ ...readyEvidence().recoveryDrills[0], completedAtMs: Date.parse("2026-06-01T00:00:00.000Z"), durationSeconds: 2000 }]
  });
  const report = evaluatePitrReadiness(readyWal({
    archiver: { available: true, status: "critical", unresolvedFailure: true, archivedCount: 10, lastArchivedAt: "2026-08-09T00:00:00.000Z" }
  }), evidence, {}, now);
  const codes = report.summary.findings.map((item) => item.code);
  assert.equal(report.status, "critical");
  assert.ok(codes.includes("pitr_archiver_failure"));
  assert.ok(codes.includes("pitr_wal_archive_stale"));
  assert.ok(codes.includes("pitr_base_backup_stale"));
  assert.ok(codes.includes("pitr_recovery_drill_stale"));
  assert.ok(codes.includes("pitr_recovery_drill_rto_exceeded"));
});

test("PITR evidence paths stay repository-scoped and missing evidence is explicit", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-pitr-evidence-"));
  try {
    const evidence = await readPitrEvidence(root, "artifacts/postgres-pitr");
    assert.deepEqual(evidence.baseBackups, []);
    assert.deepEqual(evidence.recoveryDrills, []);
    await assert.rejects(readPitrEvidence(root, ".."), /below the repository root/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("PITR evidence reader accepts only isolated cleaned target-boundary drills", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-pitr-evidence-contract-"));
  const directory = join(root, "artifacts", "postgres-pitr");
  const schedulerDirectory = join(root, "artifacts", "postgres-pitr-scheduler");
  try {
    await mkdir(directory, { recursive: true });
    await mkdir(schedulerDirectory, { recursive: true });
    const base = {
      kind: "platform_postgres_pitr_base_backup_evidence", version: 1, status: "ok", method: "pgbackrest",
      completedAt: "2026-08-10T00:00:00.000Z", backupIdentitySha256: sha,
      backupLabel: "20260810-000000F", databaseSystemId: "1234567890123456789",
      startLsn: "0/100", endLsn: "0/200", timeline: 1, repositoryType: "s3",
      repositoryCipher: "aes-256-cbc", repositoryVerified: true, manifestVerified: true, offHostVerified: true
    };
    const incremental = {
      ...base,
      completedAt: "2026-08-10T00:20:00.000Z",
      backupIdentitySha256: "B".repeat(64),
      backupLabel: "20260810-000000F_20260810-002000I",
      backupType: "incr",
      chainFullBackupLabel: base.backupLabel
    };
    const drill = {
      kind: "platform_postgres_pitr_recovery_drill_evidence", version: 1, status: "ok", method: "pgbackrest",
      completedAt: "2026-08-10T00:30:00.000Z", baseBackupIdentitySha256: sha,
      baseBackupLabel: base.backupLabel, databaseSystemId: base.databaseSystemId,
      targetTime: "2026-08-10T00:10:01.000Z", recoveredThrough: "2026-08-10T00:10:01.000Z",
      lastReplayedTransactionAt: "2026-08-10T00:10:00.500Z", durationSeconds: 300,
      sourceProbe: { beforeMarkerAt: "2026-08-10T00:10:00.000Z", targetTime: "2026-08-10T00:10:01.000Z", afterMarkerAt: "2026-08-10T00:10:02.000Z", cleaned: true },
      isolation: true, networkMode: "dedicated-egress-only", publishedPorts: 0,
      storage: "ephemeral-volume", cleanupVerified: true, reconciliation: [{ name: "boundary", matched: true }]
    };
    await writeFile(join(directory, "base-backup-valid.json"), JSON.stringify(base));
    await writeFile(join(directory, "base-backup-incremental.json"), JSON.stringify(incremental));
    await writeFile(join(directory, "recovery-drill-valid.json"), JSON.stringify(drill));
    await writeFile(join(directory, "recovery-drill-unisolated.json"), JSON.stringify({ ...drill, isolation: false }));
    await writeFile(join(schedulerDirectory, "latest-success.json"), JSON.stringify({
      kind: "platform_postgres_pitr_scheduled_backup_run", version: 1, outcome: "succeeded",
      completedAt: "2026-08-10T00:20:00.000Z", selectedType: "incr", backupLabel: incremental.backupLabel
    }));
    const evidence = await readPitrEvidence(root, "artifacts/postgres-pitr");
    assert.equal(evidence.baseBackups.length, 2);
    assert.equal(evidence.baseBackups[0].backupType, "incr");
    assert.equal(evidence.recoveryDrills.length, 1);
    assert.equal(evidence.recoveryDrills[0].cleanupVerified, true);
    assert.equal(evidence.scheduler.selectedType, "incr");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("PITR checker combines live WAL state with bounded evidence", async () => {
  const report = await checkPitrReadiness({}, {}, {
    root: process.cwd(),
    now: () => new Date(now),
    readWal: async () => readyWal(),
    readEvidence: async () => readyEvidence()
  });
  assert.equal(report.summary.pitrReady, true);
  assert.equal(report.checkedAt, now);
});
