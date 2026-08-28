import assert from "node:assert/strict";
import test from "node:test";

import {
  parseBackupReplicaArgs,
  runBackupReplicaCommand
} from "./replicate_foundry_platform_postgres_backup_s3.mjs";

const backupSet = {
  backup: { filename: "foundry_platform-test.dump.enc", bytes: 20, sha256: "A".repeat(64) },
  verification: { verifiedAt: "2026-08-10T00:00:00.000Z" }
};

const config = {
  configured: true,
  backend: "s3",
  bucket: "off-host-backups",
  sourceId: "foundry-dev-01"
};

test("backup replica command is dry-run by default and bounds multipart arguments", () => {
  const defaults = parseBackupReplicaArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.strict, false);
  const bounded = parseBackupReplicaArgs(["--apply", "--strict", "--part-mib", "1", "--multipart-threshold-mib", "99999"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.strict, true);
  assert.equal(bounded.partBytes, 5 * 1024 ** 2);
  assert.equal(bounded.multipartThresholdBytes, 5120 * 1024 ** 2);
});

test("backup replica command reports not configured without fabricating off-host readiness", async () => {
  const report = await runBackupReplicaCommand({}, {
    root: "C:/repo",
    environment: {},
    now: () => "2026-08-10T00:00:00.000Z"
  });
  assert.equal(report.status, "not_configured");
  assert.equal(report.summary.offHostReady, false);
});

test("backup replica plan validates local restore evidence without uploading", async () => {
  let replicated = false;
  const report = await runBackupReplicaCommand({}, {
    root: "C:/repo",
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    replicate: async () => { replicated = true; },
    now: () => "2026-08-10T00:00:00.000Z"
  });
  assert.equal(report.status, "planned");
  assert.equal(report.summary.backupFilename, backupSet.backup.filename);
  assert.equal(replicated, false);
});

test("backup replica apply exposes verified remote receipt and local evidence", async () => {
  const report = await runBackupReplicaCommand({ apply: true }, {
    root: "C:/repo",
    readConfig: () => config,
    readBackupSet: async () => backupSet,
    replicate: async () => ({
      status: "ok",
      completedAt: "2026-08-10T00:01:00.000Z",
      receipt: {
        backupFilename: backupSet.backup.filename,
        backupSha256: backupSet.backup.sha256,
        restoreVerifiedAt: backupSet.verification.verifiedAt,
        key: "prefix/receipt.json"
      },
      uploaded: [{ bytes: 20, reused: false }, { bytes: 10, reused: true }]
    }),
    writeEvidence: async () => "C:/repo/backups/postgres/replica-receipt.json"
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.offHostReady, true);
  assert.equal(report.summary.uploadedObjects, 2);
  assert.equal(report.summary.reusedObjects, 1);
});
