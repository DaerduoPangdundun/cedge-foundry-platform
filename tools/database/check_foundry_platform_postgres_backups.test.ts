import assert from "node:assert/strict";
import test from "node:test";

import type { PlatformPostgresBackupInventoryResponse } from "../../packages/shared/src/index.js";
import { summarizePostgresBackupProtection } from "./check_foundry_platform_postgres_backups.js";

function inventory(summary: Partial<PlatformPostgresBackupInventoryResponse["summary"]>): PlatformPostgresBackupInventoryResponse {
  return {
    ok: true,
    kind: "platform_postgres_backup_inventory",
    generatedAt: "2026-08-10T00:00:00.000Z",
    policy: {
      directory: "backups/postgres",
      retainCount: 7,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true,
      requireEncryptedBackups: true,
      minimumVerifiedCopies: 1,
      targetRpoHours: 24,
      targetRtoMinutes: 15
    },
    summary: {
      total: 1,
      verified: 1,
      unverified: 0,
      encrypted: 1,
      plaintext: 0,
      retentionEligible: 0,
      totalBytes: 100,
      latestBackupAt: "2026-08-10T00:00:00.000Z",
      backupAgeHours: 1,
      backupFutureSkewHours: 0,
      rpoCompliant: true,
      latestRestoreVerifiedAt: "2026-08-10T00:01:00.000Z",
      latestRestoreDurationSeconds: 20,
      restoreEvidenceFutureSkewHours: 0,
      clockSkewCompliant: true,
      rtoCompliant: true,
      minimumVerifiedCopiesMet: true,
      encryptionCompliant: true,
      latestContinuityStatus: "verified",
      continuityCompliant: true,
      protectionReady: true,
      ...summary
    },
    backups: []
  };
}

test("backup protection status accepts encrypted RPO/RTO-verified evidence", () => {
  const summary = summarizePostgresBackupProtection(inventory({}));
  assert.equal(summary.status, "ok");
  assert.deepEqual(summary.reasons, []);
});

test("backup protection status fails closed across missing, stale, unverified, slow, and plaintext evidence", () => {
  const missing = summarizePostgresBackupProtection(inventory({
    total: 0,
    verified: 0,
    encrypted: 0,
    backupAgeHours: null,
    rpoCompliant: false,
    latestRestoreVerifiedAt: null,
    latestRestoreDurationSeconds: null,
    rtoCompliant: null,
    minimumVerifiedCopiesMet: false,
    protectionReady: false
  }));
  assert.deepEqual(missing.reasons, [
    "postgres_backup_missing",
    "postgres_backup_rpo_missed",
    "postgres_backup_restore_unverified",
    "postgres_backup_verified_copies_insufficient"
  ]);

  const unsafe = summarizePostgresBackupProtection(inventory({
    rpoCompliant: false,
    rtoCompliant: false,
    minimumVerifiedCopiesMet: false,
    encryptionCompliant: false,
    protectionReady: false
  }));
  assert.equal(unsafe.status, "critical");
  assert.ok(unsafe.reasons.includes("postgres_backup_rto_missed"));
  assert.ok(unsafe.reasons.includes("postgres_backup_encryption_noncompliant"));
});

test("backup protection status rejects materially future evidence", () => {
  const summary = summarizePostgresBackupProtection(inventory({
    backupFutureSkewHours: 4,
    restoreEvidenceFutureSkewHours: 3.5,
    clockSkewCompliant: false,
    rpoCompliant: false,
    rtoCompliant: false,
    protectionReady: false
  }));
  assert.equal(summary.status, "critical");
  assert.ok(summary.reasons.includes("postgres_backup_clock_skew_detected"));
});

test("backup protection status fails closed without cross-backup business continuity", () => {
  const summary = summarizePostgresBackupProtection(inventory({
    latestContinuityStatus: null,
    continuityCompliant: false,
    protectionReady: false
  }));
  assert.equal(summary.status, "critical");
  assert.ok(summary.reasons.includes("postgres_backup_business_continuity_unverified"));
});
