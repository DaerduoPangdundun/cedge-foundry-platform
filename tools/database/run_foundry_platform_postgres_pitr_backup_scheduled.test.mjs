import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  parseScheduledPitrBackupArgs,
  prunePitrBackupEvidence,
  runScheduledPitrBackup,
  scheduledPitrBackupPlan
} from "./run_foundry_platform_postgres_pitr_backup_scheduled.mjs";

test("scheduled PITR arguments keep mutation explicit and policy intervals bounded", () => {
  const defaults = parseScheduledPitrBackupArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.fullEveryMs, 7 * 24 * 60 * 60 * 1000);
  assert.equal(defaults.diffEveryMs, 24 * 60 * 60 * 1000);
  const bounded = parseScheduledPitrBackupArgs(["--apply", "--full-every-hours", "99999", "--diff-every-hours", "1", "--base-evidence-retention", "9999"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.fullEveryMs, 31 * 24 * 60 * 60 * 1000);
  assert.equal(bounded.diffEveryMs, 6 * 60 * 60 * 1000);
  assert.equal(bounded.baseEvidenceRetention, 768);
  assert.throws(() => parseScheduledPitrBackupArgs(["--full-every-hours", "24", "--diff-every-hours", "24"]), /shorter than the full interval/u);
});

test("scheduled PITR plan exposes chain and retention policy without mutation", async () => {
  const options = parseScheduledPitrBackupArgs([]);
  const plan = scheduledPitrBackupPlan(options);
  assert.match(plan.backupPolicy, /weekly full, daily differential/u);
  assert.match(plan.overlapLock, /logical PostgreSQL backup/u);
  let invoked = false;
  const report = await runScheduledPitrBackup(options, { root: process.cwd(), runBackup: async () => { invoked = true; } });
  assert.equal(report.status, "planned");
  assert.equal(invoked, false);
});

test("scheduled PITR success records selected type, prunes evidence, and releases the shared lock", async () => {
  const events = [];
  let persisted;
  const report = await runScheduledPitrBackup({ ...parseScheduledPitrBackupArgs(["--apply"]), stateDir: "artifacts/test-pitr-state",
    lockDir: "artifacts/test-backup-lock", evidenceDir: "artifacts/test-pitr-evidence" }, {
    root: process.cwd(),
    now: (() => { const values = [new Date("2026-08-10T00:00:00Z"), new Date("2026-08-10T00:01:00Z")]; return () => values.shift(); })(),
    acquireLock: async (_dir, options) => { events.push(["lock", options.command]); return { acquired: true }; },
    runBackup: async (options) => {
      events.push(["backup", options.backupType]);
      return { status: "ok", summary: { selectedType: "incr", backupLabel: "20260810-000000F_20260810-000100I", completedAt: "2026-08-10T00:01:00Z" } };
    },
    pruneEvidence: async () => { events.push(["prune"]); return { removedBaseBackups: 1, removedRecoveryDrills: 0 }; },
    releaseLock: async () => { events.push(["unlock"]); },
    writeRun: async (_dir, value) => { events.push(["record"]); persisted = value; return "run.json"; }
  });
  assert.equal(report.status, "ok");
  assert.equal(persisted.outcome, "succeeded");
  assert.equal(persisted.selectedType, "incr");
  assert.deepEqual(events.map((item) => item[0]), ["lock", "backup", "prune", "unlock", "record"]);
});

test("scheduled PITR skips overlap without running a backup", async () => {
  let invoked = false;
  const report = await runScheduledPitrBackup({ ...parseScheduledPitrBackupArgs(["--apply"]), stateDir: "artifacts/test-pitr-state",
    lockDir: "artifacts/test-backup-lock", evidenceDir: "artifacts/test-pitr-evidence" }, {
    root: process.cwd(),
    acquireLock: async () => ({ acquired: false, reason: "active_overlap" }),
    runBackup: async () => { invoked = true; },
    writeRun: async () => "overlap.json"
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.outcome, "skipped_overlap");
  assert.equal(invoked, false);
});

test("scheduled PITR failure releases its lock and writes bounded failure evidence", async () => {
  const events = [];
  const report = await runScheduledPitrBackup({ ...parseScheduledPitrBackupArgs(["--apply"]), stateDir: "artifacts/test-pitr-state",
    lockDir: "artifacts/test-backup-lock", evidenceDir: "artifacts/test-pitr-evidence" }, {
    root: process.cwd(),
    acquireLock: async () => ({ acquired: true }),
    runBackup: async () => { events.push("backup"); throw new Error("synthetic repository failure"); },
    releaseLock: async () => { events.push("unlock"); },
    writeRun: async (_dir, value) => { events.push(value.outcome); return "failed.json"; }
  });
  assert.equal(report.status, "critical");
  assert.match(report.summary.error, /synthetic repository failure/u);
  assert.deepEqual(events, ["backup", "unlock", "failed"]);
});

test("PITR evidence pruning preserves retained recovery drill references", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foundry-pitr-prune-"));
  try {
    await mkdir(directory, { recursive: true });
    for (let index = 1; index <= 5; index += 1) {
      await writeFile(join(directory, `base-backup-00${index}.json`), JSON.stringify({ backupIdentitySha256: String(index).repeat(64) }));
    }
    await writeFile(join(directory, "recovery-drill-003.json"), JSON.stringify({ baseBackupIdentitySha256: "1".repeat(64) }));
    await writeFile(join(directory, "recovery-drill-002.json"), JSON.stringify({ baseBackupIdentitySha256: "2".repeat(64) }));
    await writeFile(join(directory, "recovery-drill-001.json"), JSON.stringify({ baseBackupIdentitySha256: "3".repeat(64) }));
    const report = await prunePitrBackupEvidence(directory, { baseEvidenceRetention: 2, drillEvidenceRetention: 1 });
    assert.deepEqual(report, { removedBaseBackups: 2, removedRecoveryDrills: 2 });
    const remaining = await readdir(directory);
    assert.ok(remaining.includes("base-backup-001.json"));
    assert.ok(remaining.includes("base-backup-004.json"));
    assert.ok(remaining.includes("base-backup-005.json"));
    assert.ok(remaining.includes("recovery-drill-003.json"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
