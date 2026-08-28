import assert from "node:assert/strict";
import test from "node:test";

import {
  parsePitrRecoveryDrillArgs,
  pitrRecoveryDrillPlan,
  runPitrRecoveryDrill
} from "./run_foundry_platform_postgres_pitr_recovery_drill.mjs";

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
const baseBackup = {
  kind: "platform_postgres_pitr_base_backup_evidence",
  version: 1,
  status: "ok",
  method: "pgbackrest",
  completedAt: "2026-08-10T00:00:00.000Z",
  completedAtMs: Date.parse("2026-08-10T00:00:00.000Z"),
  stanza: config.stanza,
  sourceId: config.sourceId,
  backupLabel: "20260810-000000F",
  backupIdentitySha256: sha,
  databaseSystemId: "1234567890123456789",
  repositoryType: "s3",
  repositoryCipher: "aes-256-cbc",
  repositoryVerified: true,
  manifestVerified: true,
  offHostVerified: true
};

function dependencies(overrides = {}) {
  return {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok", summary: { imageId: verifiedImageId, imageContractSha256: "b".repeat(64) } }),
    readEvidence: async () => ({ baseBackups: [baseBackup], recoveryDrills: [] }),
    createSuffix: () => "abcdef123456",
    ...overrides
  };
}

function successfulRuntime(events) {
  return {
    inspectSource: async () => { events.push("inspect"); return { systemId: baseBackup.databaseSystemId }; },
    verifyDrillTargetsAvailable: async () => { events.push("targets"); return true; },
    createBoundaryProbe: async () => {
      events.push("probe");
      return {
        beforeMarkerAt: "2026-08-10T00:10:00.000Z",
        targetTime: "2026-08-10T00:10:01.000Z",
        afterMarkerAt: "2026-08-10T00:10:02.000Z"
      };
    },
    archiveBoundaryProbe: async () => { events.push("archive"); },
    cleanupSourceProbe: async () => { events.push("probe-cleanup"); },
    createIsolatedResources: async () => { events.push("resources"); },
    restoreBaseBackup: async (backup) => { events.push(`restore:${backup.backupLabel}`); },
    startRecoveryContainer: async () => { events.push("start"); },
    inspectIsolation: async () => { events.push("isolation"); return { isolated: true, publishedPorts: 0 }; },
    reconcile: async () => {
      events.push("reconcile");
      return {
        applicationTables: 360,
        lastReplayedTransactionAt: "2026-08-10T00:10:00.500Z",
        recoveredTimeline: 2,
        reconciliation: [{ name: "boundary", matched: true }]
      };
    },
    cleanupIsolatedResources: async () => { events.push("resources-cleanup"); },
    verifyCleanup: async () => { events.push("cleanup-verify"); return true; }
  };
}

test("PITR recovery drill arguments require explicit apply and bound all deadlines", () => {
  const defaults = parsePitrRecoveryDrillArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.acknowledgeSourceProbe, false);
  assert.equal(defaults.targetRtoMinutes, 15);
  const bounded = parsePitrRecoveryDrillArgs(["--apply", "--acknowledge-source-probe", "--timeout-minutes", "99999", "--ready-timeout-seconds", "1"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.acknowledgeSourceProbe, true);
  assert.equal(bounded.timeoutMs, 24 * 60 * 60 * 1000);
  assert.equal(bounded.readyTimeoutMs, 30_000);
});

test("PITR recovery drill plan binds one encrypted base backup and explicit isolation", () => {
  const plan = pitrRecoveryDrillPlan(config, baseBackup, { targetRtoMinutes: 20 });
  assert.equal(plan.backupLabel, baseBackup.backupLabel);
  assert.equal(plan.backupIdentitySha256, sha);
  assert.equal(plan.repositoryEncryption, "aes-256-cbc");
  assert.equal(plan.targetRtoMinutes, 20);
  assert.match(plan.restoreIsolation, /zero published ports/u);
  assert.equal(plan.steps.at(-1), "write-atomic-recovery-evidence");
});

test("PITR recovery drill defaults to a non-mutating plan", async () => {
  let runtimeCreated = false;
  const report = await runPitrRecoveryDrill({ apply: false, targetRtoMinutes: 15 }, dependencies({
    createRuntime: () => { runtimeCreated = true; return {}; }
  }));
  assert.equal(report.status, "planned");
  assert.equal(report.summary.applied, false);
  assert.equal(runtimeCreated, false);
});

test("PITR recovery drill apply requires explicit source-probe acknowledgement", async () => {
  const report = await runPitrRecoveryDrill({ apply: true, acknowledgeSourceProbe: false }, dependencies());
  assert.equal(report.status, "critical");
  assert.equal(report.summary.applied, false);
  assert.match(report.summary.error, /acknowledge-source-probe/u);
});

test("successful PITR drill reconciles the time boundary and writes evidence only after cleanup", async () => {
  const events = [];
  let evidence;
  const report = await runPitrRecoveryDrill({
    apply: true,
    acknowledgeSourceProbe: true,
    targetRtoMinutes: 15,
    evidenceDir: "artifacts/postgres-pitr"
  }, dependencies({
    createRuntime: () => successfulRuntime(events),
    writeEvidence: async (_root, _directory, value) => { events.push("evidence"); evidence = value; return "recovery.json"; }
  }));
  assert.equal(report.status, "ok");
  assert.deepEqual(events, [
    "inspect", "targets", "probe", "archive", "probe-cleanup", "resources", `restore:${baseBackup.backupLabel}`,
    "start", "isolation", "reconcile", "resources-cleanup", "cleanup-verify", "evidence"
  ]);
  assert.equal(evidence.baseBackupIdentitySha256, sha);
  assert.equal(evidence.targetTime, "2026-08-10T00:10:01.000Z");
  assert.equal(evidence.lastReplayedTransactionAt, "2026-08-10T00:10:00.500Z");
  assert.equal(evidence.publishedPorts, 0);
  assert.equal(evidence.cleanupVerified, true);
  assert.ok(evidence.reconciliation.every((item) => item.matched));
});

test("failed PITR drill still removes the source probe and isolated resources and writes no evidence", async () => {
  const events = [];
  const runtime = successfulRuntime(events);
  runtime.archiveBoundaryProbe = async () => { events.push("archive"); throw new Error("synthetic archive failure"); };
  let written = false;
  const report = await runPitrRecoveryDrill({ apply: true, acknowledgeSourceProbe: true, targetRtoMinutes: 15 }, dependencies({
    createRuntime: () => runtime,
    writeEvidence: async () => { written = true; }
  }));
  assert.equal(report.status, "critical");
  assert.equal(report.summary.sourceProbeCleanupVerified, true);
  assert.equal(report.summary.isolatedResourceCleanupVerified, true);
  assert.equal(written, false);
  assert.deepEqual(events, ["inspect", "targets", "probe", "archive", "probe-cleanup", "resources-cleanup", "cleanup-verify"]);
});

test("PITR drill refuses an unverified or mismatched base backup before any mutation", async () => {
  const report = await runPitrRecoveryDrill({ apply: true, acknowledgeSourceProbe: true }, dependencies({
    readEvidence: async () => ({ baseBackups: [{ ...baseBackup, sourceId: "other-source" }], recoveryDrills: [] })
  }));
  assert.equal(report.status, "critical");
  assert.equal(report.summary.applied, false);
  assert.match(report.summary.error, /no verified encrypted pgBackRest base backup/u);
});
