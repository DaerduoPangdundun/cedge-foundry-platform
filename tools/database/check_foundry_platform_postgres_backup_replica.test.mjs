import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkBackupReplicaStatus,
  parseBackupReplicaStatusArgs
} from "./check_foundry_platform_postgres_backup_replica.mjs";

const sha = "A".repeat(64);
const receiptSha = "B".repeat(64);
const config = { configured: true, backend: "s3", bucket: "off-host", sourceId: "foundry-dev-01" };
const backupSet = {
  directory: "unused",
  backup: { filename: "foundry_platform-20260810.dump.enc", sha256: sha }
};
const evidence = {
  completedAtMs: Date.parse("2026-08-10T00:00:00.000Z"),
  path: "replica-evidence.json",
  evidence: { completedAt: "2026-08-10T00:00:00.000Z" },
  receipt: {
    kind: "platform_postgres_backup_replica_receipt",
    version: 1,
    key: "backups/receipt.json",
    sha256: receiptSha,
    backupFilename: backupSet.backup.filename,
    backupSha256: sha
  }
};

test("backup replica status arguments default to remote verification and stay bounded", () => {
  const defaults = parseBackupReplicaStatusArgs([]);
  assert.equal(defaults.remote, true);
  assert.equal(defaults.maxAgeMs, 24 * 60 * 60 * 1000);
  assert.equal(defaults.clockSkewToleranceMs, 5 * 60 * 1000);
  const bounded = parseBackupReplicaStatusArgs(["--strict", "--local-only", "--max-age-hours", "9999"]);
  assert.equal(bounded.strict, true);
  assert.equal(bounded.remote, false);
  assert.equal(bounded.maxAgeMs, 720 * 60 * 60 * 1000);
});

test("future replica completion evidence cannot establish off-host readiness", async () => {
  const report = await checkBackupReplicaStatus({
    remote: true,
    maxAgeMs: 24 * 60 * 60 * 1000,
    clockSkewToleranceMs: 5 * 60 * 1000
  }, {
    root: process.cwd(),
    now: () => new Date("2026-08-09T20:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => evidence,
    client: {},
    readRemoteReceipt: async () => ({ bytes: 500, receipt: { backupFilename: backupSet.backup.filename, backupSha256: sha } })
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.futureSkewMs, 4 * 60 * 60 * 1000);
  assert.equal(report.summary.clockSkewCompliant, false);
  assert.equal(report.summary.offHostReady, false);
  assert.ok(report.summary.findings.some((item) => item.code === "backup_replica_clock_skew_detected"));
});

test("backup replica status never fabricates readiness without dedicated configuration", async () => {
  const report = await checkBackupReplicaStatus({}, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => ({ configured: false })
  });
  assert.equal(report.status, "attention");
  assert.equal(report.summary.offHostReady, false);
  assert.equal(report.summary.configurationStatus, "not_configured");
});

test("backup replica status requires evidence for the latest verified encrypted backup", async () => {
  const report = await checkBackupReplicaStatus({ remote: true, maxAgeMs: 24 * 60 * 60 * 1000 }, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => undefined
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.offHostReady, false);
  assert.ok(report.summary.findings.some((item) => item.code === "backup_replica_evidence_missing"));
});

test("local-only replica status remains attention because remote existence is unproven", async () => {
  const report = await checkBackupReplicaStatus({ remote: false, maxAgeMs: 24 * 60 * 60 * 1000 }, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => evidence
  });
  assert.equal(report.status, "attention");
  assert.equal(report.summary.remoteReceiptVerified, false);
  assert.equal(report.summary.offHostReady, false);
});

test("remote receipt verification establishes current off-host readiness", async () => {
  let destroyed = false;
  const report = await checkBackupReplicaStatus({ remote: true, maxAgeMs: 24 * 60 * 60 * 1000 }, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => evidence,
    client: { destroy: () => { destroyed = true; } },
    readRemoteReceipt: async () => ({ bytes: 500, receipt: { backupFilename: backupSet.backup.filename, backupSha256: sha } })
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.offHostReady, true);
  assert.equal(report.summary.remoteReceiptVerified, true);
  assert.equal(destroyed, false);
});

test("stale or contradictory remote receipt fails closed", async () => {
  const stale = await checkBackupReplicaStatus({ remote: true, maxAgeMs: 30 * 60 * 1000 }, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => evidence,
    client: {},
    readRemoteReceipt: async () => ({ bytes: 500, receipt: { backupFilename: backupSet.backup.filename, backupSha256: sha } })
  });
  assert.equal(stale.status, "critical");
  assert.ok(stale.summary.findings.some((item) => item.code === "backup_replica_evidence_stale"));

  const contradictory = await checkBackupReplicaStatus({ remote: true, maxAgeMs: 24 * 60 * 60 * 1000 }, {
    root: process.cwd(),
    now: () => new Date("2026-08-10T01:00:00.000Z"),
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    readLocalEvidence: async () => evidence,
    client: {},
    readRemoteReceipt: async () => ({ bytes: 500, receipt: { backupFilename: "other.dump.enc", backupSha256: sha } })
  });
  assert.equal(contradictory.status, "critical");
  assert.equal(contradictory.summary.offHostReady, false);
});

test("replica status keeps temporary roots isolated", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-status-"));
  try {
    const report = await checkBackupReplicaStatus({}, { root, readConfig: () => ({ configured: false }) });
    assert.equal(report.summary.configured, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
