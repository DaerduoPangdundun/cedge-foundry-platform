import assert from "node:assert/strict";
import test from "node:test";

import {
  parsePitrLocalS3IntegrationArgs,
  pitrLocalS3IntegrationPlan,
  runPitrLocalS3Integration
} from "./run_foundry_platform_postgres_pitr_local_s3_integration.mjs";

function runtime(events, overrides = {}) {
  return {
    verifyTargetsAvailable: async () => { events.push("targets"); },
    prepareFiles: async () => { events.push("files"); },
    createResources: async () => { events.push("resources"); },
    startMinio: async () => { events.push("minio"); },
    startSource: async () => { events.push("source"); },
    takeBaseBackup: async () => {
      events.push("backup");
      return { backupLabel: "20260810-010000F_20260810-010200I", backupType: "incr", chainFullBackupLabel: "20260810-010000F",
        backupChain: [{ type: "full", repositoryTotalBytes: 100, repositoryDeltaBytes: 100, databaseBytes: 200, databaseDeltaBytes: 200, pgBackRestRepositoryDeltaBytes: 80 },
          { type: "diff", repositoryTotalBytes: 130, repositoryDeltaBytes: 30, databaseBytes: 200, databaseDeltaBytes: 20, pgBackRestRepositoryDeltaBytes: 10 },
          { type: "incr", repositoryTotalBytes: 140, repositoryDeltaBytes: 10, databaseBytes: 200, databaseDeltaBytes: 5, pgBackRestRepositoryDeltaBytes: 2 }],
        policySelections: { emptyRepository: "full", completedChain: "incr" },
        capacity: { scope: "actual-object-store-including-wal-archive", recommendedRepositoryCapacityBytes: 1234 },
        databaseSystemId: "1234567890123456789", archiveStart: "0001", archiveStop: "0002" };
    },
    createRecoveryBoundary: async () => {
      events.push("boundary");
      return { beforeMarkerAt: "2026-08-10T00:10:00.000Z", targetTime: "2026-08-10T00:10:01.000Z", afterMarkerAt: "2026-08-10T00:10:02.000Z" };
    },
    restoreAtTarget: async () => { events.push("restore"); },
    reconcile: async () => {
      events.push("reconcile");
      return { timeline: 2, lastReplayedTransactionAt: "2026-08-10T00:10:00.500Z", checks: [{ name: "boundary", matched: true }] };
    },
    repositoryInventory: async () => { events.push("inventory"); return { objectCount: 12, totalBytes: 1000 }; },
    cleanup: async () => { events.push("cleanup"); },
    verifyCleanup: async () => { events.push("cleanup-verify"); return true; },
    ...overrides
  };
}

test("local S3 PITR integration requires explicit confirmation and bounded deadlines", () => {
  const defaults = parsePitrLocalS3IntegrationArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.readyTimeoutMs, 120_000);
  const bounded = parsePitrLocalS3IntegrationArgs(["--yes", "--timeout-minutes", "999", "--ready-timeout-seconds", "1"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.timeoutMs, 120 * 60_000);
  assert.equal(bounded.readyTimeoutMs, 30_000);
});

test("local S3 PITR plan is pinned, isolated, and explicitly excluded from production readiness", () => {
  const plan = pitrLocalS3IntegrationPlan();
  assert.equal(plan.localOnly, true);
  assert.equal(plan.establishesProductionReadiness, false);
  assert.match(plan.images.minio, /@sha256:[a-f0-9]{64}$/u);
  assert.match(plan.images.mc, /@sha256:[a-f0-9]{64}$/u);
  assert.match(plan.isolation, /zero published ports/u);
  assert.equal(plan.steps.at(-1), "write-local-only-atomic-evidence");
});

test("local S3 PITR integration defaults to a non-mutating plan", async () => {
  let created = false;
  const report = await runPitrLocalS3Integration({ apply: false }, {
    root: process.cwd(),
    createRuntime: () => { created = true; return {}; }
  });
  assert.equal(report.status, "planned");
  assert.equal(created, false);
});

test("local S3 PITR success writes evidence only after reconciliation, inventory, and cleanup", async () => {
  const events = [];
  let evidence;
  const report = await runPitrLocalS3Integration({ apply: true, evidenceDir: "artifacts/postgres-pitr-integration" }, {
    root: process.cwd(),
    createSuffix: () => "abcdef1234",
    createRuntime: () => runtime(events),
    writeEvidence: async (_root, _directory, value) => { events.push("evidence"); evidence = value; return "local.json"; }
  });
  assert.equal(report.status, "ok");
  assert.deepEqual(events, ["targets", "files", "resources", "minio", "source", "backup", "boundary", "restore",
    "reconcile", "inventory", "cleanup", "cleanup-verify", "evidence"]);
  assert.equal(evidence.localOnly, true);
  assert.equal(evidence.establishesProductionReadiness, false);
  assert.equal(evidence.establishesOffHostReadiness, false);
  assert.equal(evidence.repositoryEncryption, "aes-256-cbc");
  assert.equal(evidence.backupType, "incr");
  assert.equal(evidence.chainFullBackupLabel, "20260810-010000F");
  assert.equal(evidence.backupChain.length, 3);
  assert.deepEqual(evidence.policySelections, { emptyRepository: "full", completedChain: "incr" });
  assert.equal(evidence.capacity.recommendedRepositoryCapacityBytes, 1234);
  assert.equal(evidence.storageAmplification.actualRepositoryBytesAfterChain, 140);
  assert.equal(evidence.storageAmplification.threeFullBackupEquivalentBytes, 300);
  assert.ok(evidence.storageAmplification.savedRatioVersusThreeFull > 0.53);
  assert.equal(evidence.cleanupVerified, true);
});

test("local S3 PITR failure still verifies cleanup and never writes success evidence", async () => {
  const events = [];
  let written = false;
  const report = await runPitrLocalS3Integration({ apply: true }, {
    root: process.cwd(),
    createSuffix: () => "abcdef1234",
    createRuntime: () => runtime(events, { takeBaseBackup: async () => { events.push("backup"); throw new Error("synthetic backup failure"); } }),
    writeEvidence: async () => { written = true; }
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.cleanupVerified, true);
  assert.equal(report.summary.establishesProductionReadiness, false);
  assert.equal(written, false);
  assert.deepEqual(events.slice(-2), ["cleanup", "cleanup-verify"]);
});

test("local S3 PITR integration rejects invalid resource identities before Docker mutation", async () => {
  let created = false;
  const report = await runPitrLocalS3Integration({ apply: true }, {
    root: process.cwd(),
    createSuffix: () => "unsafe",
    createRuntime: () => { created = true; return {}; }
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.applied, false);
  assert.equal(created, false);
});
