import assert from "node:assert/strict";
import test from "node:test";

import { PITR_IMAGE } from "./check_foundry_platform_postgres_pitr_config.mjs";
import {
  parsePitrActivationArgs,
  runPitrActivation
} from "./run_foundry_platform_postgres_pitr_activation.mjs";

const sha = "A".repeat(64);
const verifiedImageId = `sha256:${"a".repeat(64)}`;
const config = {
  enabled: true,
  stanza: "foundry-platform",
  sourceId: "foundry-dev-01",
  bucket: "off-host",
  region: "ap-east-1",
  endpoint: "s3.ap-east-1.amazonaws.com",
  uriStyle: "host",
  retentionFull: 7,
  retentionDiff: 14,
  retentionHistoryDays: 30,
  processMax: 2
};
const before = {
  image: "postgis/postgis:18-3.6-alpine",
  startedAt: "2026-08-07T00:00:00.000Z",
  user: "foundry_platform",
  database: "foundry_platform",
  dataVolume: "foundry_platform_postgres_data",
  systemId: "1234567890123456789",
  databaseBytes: 1000,
  applicationTables: 360,
  archiveMode: "off",
  walLevel: "replica",
  pitrActive: false
};
const after = { ...before, image: PITR_IMAGE, archiveMode: "on", pitrActive: true, databaseBytes: 1100 };
const options = {
  apply: true,
  acknowledgePostgresRestart: true,
  sourceContainer: "foundry-platform-postgres",
  evidenceDir: "artifacts/postgres-pitr",
  timeoutMs: 60_000,
  readyTimeoutMs: 30_000
};

function baseDependencies(overrides = {}) {
  return {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok", summary: { imageId: verifiedImageId, imageContractSha256: "b".repeat(64) } }),
    ...overrides
  };
}

function runtime(events, states = [before, after]) {
  let inspections = 0;
  return {
    inspectPostgres: async () => { events.push(inspections === 0 ? "inspect-before" : "inspect-after"); return states[Math.min(inspections++, states.length - 1)]; },
    validateComposeOverlay: async () => { events.push("compose"); },
    recreatePostgres: async () => { events.push("recreate"); },
    waitHealthy: async () => { events.push("healthy"); },
    initializeArchive: async () => { events.push("archive"); }
  };
}

function safetyBackup(events, result = {}) {
  return async () => {
    events.push("safety-backup");
    return {
      status: "ok", outcome: "completed", backupPath: "backup.dump.enc", restoreEvidencePath: "restore.json",
      protection: { protectionReady: true }, ...result
    };
  };
}

function baseBackup(events) {
  return async () => {
    events.push("base-backup");
    return { status: "ok", summary: { applied: true, backupIdentitySha256: sha, backupLabel: "20260810-010000F", evidencePath: "base.json" } };
  };
}

test("PITR activation arguments require explicit restart acknowledgement and bounded deadlines", () => {
  const defaults = parsePitrActivationArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.acknowledgePostgresRestart, false);
  const bounded = parsePitrActivationArgs(["--apply", "--acknowledge-postgres-restart", "--timeout-minutes", "99999", "--ready-timeout-seconds", "1"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.acknowledgePostgresRestart, true);
  assert.equal(bounded.timeoutMs, 24 * 60 * 60 * 1000);
  assert.equal(bounded.readyTimeoutMs, 30_000);
});

test("PITR activation defaults to a read-only restart plan", async () => {
  const events = [];
  const report = await runPitrActivation({ ...options, apply: false }, baseDependencies({ createRuntime: () => runtime(events) }));
  assert.equal(report.status, "planned");
  assert.equal(report.summary.restartRequired, true);
  assert.deepEqual(events, ["inspect-before"]);
  assert.equal(report.summary.steps[0], "fresh-encrypted-logical-backup-and-isolated-restore");
});

test("PITR activation refuses a required restart without explicit acknowledgement", async () => {
  const events = [];
  const report = await runPitrActivation({ ...options, acknowledgePostgresRestart: false }, baseDependencies({ createRuntime: () => runtime(events) }));
  assert.equal(report.status, "critical");
  assert.equal(report.summary.applied, false);
  assert.match(report.summary.error, /acknowledge-postgres-restart/u);
  assert.deepEqual(events, ["inspect-before"]);
});

test("PITR activation backs up before restart and writes evidence after archive and base-backup verification", async () => {
  const events = [];
  let evidence;
  const report = await runPitrActivation(options, baseDependencies({
    createRuntime: () => runtime(events),
    runSafetyBackup: safetyBackup(events),
    runBaseBackup: baseBackup(events),
    writeEvidence: async (_root, _directory, value) => { events.push("evidence"); evidence = value; return "activation.json"; }
  }));
  assert.equal(report.status, "ok");
  assert.deepEqual(events, ["inspect-before", "safety-backup", "compose", "recreate", "healthy", "inspect-after", "archive", "base-backup", "evidence"]);
  assert.equal(evidence.restartPerformed, true);
  assert.equal(evidence.databaseSystemId, before.systemId);
  assert.equal(evidence.baseBackupIdentitySha256, sha);
  assert.ok(evidence.reconciliation.every((item) => item.matched));
});

test("PITR activation stops before restart when the fresh safety backup is incomplete", async () => {
  const events = [];
  const report = await runPitrActivation(options, baseDependencies({
    createRuntime: () => runtime(events),
    runSafetyBackup: safetyBackup(events, { outcome: "skipped_overlap" }),
    runBaseBackup: baseBackup(events)
  }));
  assert.equal(report.status, "critical");
  assert.deepEqual(events, ["inspect-before", "safety-backup"]);
  assert.equal(report.summary.restartAttempted, false);
  assert.equal(report.summary.restartPerformed, false);
  assert.equal(report.summary.automaticRollbackPerformed, false);
});

test("PITR activation fails closed on data-volume or system-identity discontinuity", async () => {
  const events = [];
  const mismatched = { ...after, dataVolume: "wrong-volume", systemId: "9999999999999999999" };
  const report = await runPitrActivation(options, baseDependencies({
    createRuntime: () => runtime(events, [before, mismatched]),
    runSafetyBackup: safetyBackup(events),
    runBaseBackup: baseBackup(events)
  }));
  assert.equal(report.status, "critical");
  assert.deepEqual(events, ["inspect-before", "safety-backup", "compose", "recreate", "healthy", "inspect-after"]);
  assert.match(report.summary.error, /continuity verification failed/u);
});

test("already-active PITR skips restart and safety backup but still verifies archive and creates a base backup", async () => {
  const events = [];
  const report = await runPitrActivation({ ...options, acknowledgePostgresRestart: false }, baseDependencies({
    createRuntime: () => runtime(events, [after]),
    runSafetyBackup: safetyBackup(events),
    runBaseBackup: baseBackup(events),
    writeEvidence: async () => { events.push("evidence"); return "activation.json"; }
  }));
  assert.equal(report.status, "ok");
  assert.equal(report.summary.restartPerformed, false);
  assert.deepEqual(events, ["inspect-before", "archive", "base-backup", "evidence"]);
});
