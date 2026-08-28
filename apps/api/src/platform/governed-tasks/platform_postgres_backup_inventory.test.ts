import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  PLATFORM_POSTGRES_BACKUP_JSON_MAX_BYTES,
  PLATFORM_POSTGRES_BACKUP_STAT_CONCURRENCY,
  parsePlatformPostgresBackupPolicy,
  readPlatformPostgresBackupInventory
} from "./platform_postgres_backup_inventory.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

function digest(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function strictManifest(filename: string, sha256: string) {
  return {
    kind: "platform_postgres_backup_manifest",
    filename,
    sha256,
    encrypted: true,
    encryptionFormat: "foundry-platform-backup-v1",
    protectionGrade: true,
    target: "platform",
    sourceSnapshot: {
      protocol: "pg-export-snapshot-v1",
      capturedAt: "2026-05-01T01:30:00.000Z",
      fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
      applicationTables: 2,
      tableFingerprints: [
        { name: "public.a", fingerprint: "1|2|3|4|5" },
        { name: "public.b", fingerprint: "0|0|0|0|0" }
      ]
    }
  };
}

function strictEvidence(backup: string, sha256: string, overrides: Record<string, unknown> = {}) {
  return {
    kind: "foundry_postgres_restore_verification",
    target: "platform",
    verifiedAt: "2026-07-16T02:00:00.1234567Z",
    backup,
    sha256,
    applicationTables: 2,
    networkMode: "none",
    publishedPorts: 0,
    storage: "ephemeral-volume",
    encrypted: true,
    durationSeconds: 600,
    sourceDatabaseBytes: 1_000,
    restoredDatabaseBytes: 900,
    sourceDatabaseSystemIdentifier: "7612345678901234567",
    restoredDatabaseSystemIdentifier: "7698765432109876543",
    reconciliationScope: "all-base-tables",
    reconciliationReference: "backup-source-snapshot",
    fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
    reconciliation: [
      { name: "public.a", source: 1, restored: 1, sourceFingerprint: "1|2|3|4|5", restoredFingerprint: "1|2|3|4|5", matched: true },
      { name: "public.b", source: 0, restored: 0, sourceFingerprint: "0|0|0|0|0", restoredFingerprint: "0|0|0|0|0", matched: true }
    ],
    continuity: { version: 1, status: "verified", matched: true, checks: [{ matched: true }] },
    ...overrides
  };
}

describe("platform PostgreSQL backup inventory", () => {
  it("bounds backup metadata reads for large inventories", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-stat-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 2,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    for (let index = 0; index < 24; index += 1) {
      await writeFile(
        join(directory, `foundry_platform-20260813-${String(index).padStart(6, "0")}.dump.enc`),
        `backup-${index}`
      );
    }
    let statCalls = 0;
    let activeStats = 0;
    let peakStats = 0;

    const inventory = await readPlatformPostgresBackupInventory(
      root,
      undefined,
      new Date("2026-08-13T12:00:00Z"),
      {
        statFile: async (path) => {
          statCalls += 1;
          activeStats += 1;
          peakStats = Math.max(peakStats, activeStats);
          await new Promise((resolve) => setTimeout(resolve, 1));
          const info = await stat(path);
          activeStats -= 1;
          return info;
        }
      }
    );

    assert.equal(inventory.summary.total, 24);
    assert.equal(statCalls, 24);
    assert.equal(peakStats, PLATFORM_POSTGRES_BACKUP_STAT_CONCURRENCY);
  });

  it("joins restore evidence and applies conservative retention eligibility", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 1,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    const newest = join(directory, "foundry_platform-20260716-010000.dump.enc");
    const oldVerified = join(directory, "foundry_platform-20260501-010000.dump.enc");
    const oldUnverified = join(directory, "foundry_platform-20260401-010000.dump");
    await Promise.all([writeFile(newest, "new"), writeFile(oldVerified, "verified"), writeFile(oldUnverified, "unverified")]);
    await utimes(newest, new Date("2026-07-16T01:00:00Z"), new Date("2026-07-16T01:00:00Z"));
    await utimes(oldVerified, new Date("2026-05-01T01:00:00Z"), new Date("2026-05-01T01:00:00Z"));
    await utimes(oldUnverified, new Date("2026-04-01T01:00:00Z"), new Date("2026-04-01T01:00:00Z"));
    const oldSha256 = digest("verified");
    await writeFile(join(directory, "restore-verification-one.json"), `\uFEFF${JSON.stringify(strictEvidence(oldVerified, oldSha256))}`);
    await writeFile(join(directory, "backup-manifest-old.json"), JSON.stringify(
      strictManifest("foundry_platform-20260501-010000.dump.enc", oldSha256)
    ));

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T03:00:00Z"));
    assert.deepEqual(inventory.summary, {
      total: 3,
      verified: 1,
      unverified: 2,
      encrypted: 2,
      plaintext: 1,
      retentionEligible: 1,
      totalBytes: 21,
      latestBackupAt: "2026-07-16T01:00:00.000Z",
      backupAgeHours: 2,
      backupFutureSkewHours: 0,
      rpoCompliant: false,
      latestRestoreVerifiedAt: null,
      latestRestoreDurationSeconds: null,
      restoreEvidenceFutureSkewHours: null,
      clockSkewCompliant: true,
      rtoCompliant: null,
      minimumVerifiedCopiesMet: true,
      encryptionCompliant: false,
      latestContinuityStatus: null,
      continuityCompliant: false,
      protectionReady: false
    });
    assert.equal(inventory.backups[0]?.filename, "foundry_platform-20260716-010000.dump.enc");
    assert.equal(inventory.backups[0]?.encrypted, true);
    assert.equal(inventory.backups[1]?.verified, true);
    assert.equal(inventory.backups[1]?.retentionEligible, true);
    assert.equal(inventory.backups[1]?.verification?.reconciliationChecks, 2);
    assert.equal(inventory.backups[1]?.verification?.continuityStatus, "verified");
    assert.equal(inventory.backups[2]?.retentionEligible, false);
  });

  it("fails closed when backup or restore evidence is materially in the future", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-clock-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 1,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    const backup = join(directory, "foundry_platform-20260716-050000.dump.enc");
    await writeFile(backup, "future");
    await utimes(backup, new Date("2026-07-16T05:00:00Z"), new Date("2026-07-16T05:00:00Z"));

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T01:00:00Z"));
    assert.equal(inventory.summary.backupAgeHours, 0);
    assert.equal(inventory.summary.backupFutureSkewHours, 4);
    assert.equal(inventory.summary.clockSkewCompliant, false);
    assert.equal(inventory.summary.rpoCompliant, false);
    assert.equal(inventory.summary.protectionReady, false);
  });

  it("does not trust restore evidence whose hash contradicts the backup manifest", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 1,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    const backup = join(directory, "foundry_platform-20260501-010000.dump.enc");
    await writeFile(backup, "encrypted");
    await utimes(backup, new Date("2026-05-01T01:00:00Z"), new Date("2026-05-01T01:00:00Z"));
    await writeFile(join(directory, "backup-manifest-one.json"), JSON.stringify({ filename: "foundry_platform-20260501-010000.dump.enc", sha256: "B".repeat(64) }));
    await writeFile(join(directory, "restore-verification-one.json"), JSON.stringify({
      verifiedAt: "2026-05-01T02:00:00Z", backup, sha256: "A".repeat(64), applicationTables: 1,
      networkMode: "none", publishedPorts: 0, storage: "tmpfs", reconciliation: [{ matched: true }]
    }));

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T03:00:00Z"));
    assert.equal(inventory.backups[0]?.verified, false);
    assert.equal(inventory.backups[0]?.retentionEligible, false);
  });

  it("re-hashes backup bytes and rejects a file changed after verification", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-tamper-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy", version: 1, directory: "backups/postgres",
      retainCount: 1, maxAgeDays: 30, requireVerificationBeforeDelete: true
    }));
    const backup = join(directory, "foundry_platform-20260716-010000.dump.enc");
    const original = "verified-backup";
    const sha256 = digest(original);
    await writeFile(backup, original);
    await writeFile(join(directory, "backup-manifest-one.json"), JSON.stringify(strictManifest(basename(backup), sha256)));
    await writeFile(join(directory, "restore-verification-one.json"), JSON.stringify(strictEvidence(backup, sha256)));
    await writeFile(backup, "tampered-backup");

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T03:00:00Z"));
    assert.equal(inventory.backups[0]?.verified, false);
    assert.equal(inventory.backups[0]?.sha256, undefined);
    assert.equal(inventory.summary.protectionReady, false);
  });

  it("rejects legacy restore evidence that is not bound to a backup-source snapshot", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-continuity-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 1,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    const newest = join(directory, "foundry_platform-20260716-010000.dump.enc");
    const old = join(directory, "foundry_platform-20260501-010000.dump.enc");
    await Promise.all([writeFile(newest, "new"), writeFile(old, "old")]);
    await utimes(newest, new Date("2026-07-16T01:00:00Z"), new Date("2026-07-16T01:00:00Z"));
    await utimes(old, new Date("2026-05-01T01:00:00Z"), new Date("2026-05-01T01:00:00Z"));
    await writeFile(join(directory, "backup-manifest-old.json"), JSON.stringify({ filename: basename(old), sha256: "A".repeat(64) }));
    await writeFile(join(directory, "restore-verification-old.json"), JSON.stringify({
      verifiedAt: "2026-05-01T02:00:00Z", backup: old, sha256: "A".repeat(64), applicationTables: 1,
      networkMode: "none", publishedPorts: 0, storage: "ephemeral-volume", reconciliation: [{ matched: true }]
    }));

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T03:00:00Z"));
    assert.equal(inventory.backups[1]?.verified, false);
    assert.equal(inventory.backups[1]?.retentionEligible, false);
    assert.equal(inventory.summary.continuityCompliant, false);
    assert.equal(inventory.summary.protectionReady, false);
  });

  it("does not trust malformed or conflicting backup hashes", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-"));
    roots.push(root);
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 1,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }));
    const backup = join(directory, "foundry_platform-20260501-010000.dump.enc");
    await writeFile(backup, "encrypted");
    await writeFile(join(directory, "backup-manifest-one.json"), JSON.stringify({
      filename: basename(backup),
      sha256: "A".repeat(64)
    }));
    await writeFile(join(directory, "backup-manifest-two.json"), JSON.stringify({
      filename: basename(backup),
      sha256: "B".repeat(64)
    }));
    await writeFile(join(directory, "restore-verification-one.json"), JSON.stringify({
      verifiedAt: "2026-05-01T02:00:00Z",
      backup,
      sha256: "not-a-sha256",
      applicationTables: 1,
      networkMode: "none",
      publishedPorts: 0,
      storage: "tmpfs",
      reconciliation: [{ matched: true }]
    }));

    const inventory = await readPlatformPostgresBackupInventory(root, undefined, new Date("2026-07-16T03:00:00Z"));
    assert.equal(inventory.backups[0]?.sha256, undefined);
    assert.equal(inventory.backups[0]?.verified, false);
  });

  it("rejects an oversized backup policy before parsing it", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-backup-inventory-"));
    roots.push(root);
    await mkdir(join(root, "config"), { recursive: true });
    await writeFile(
      join(root, "config", "platform-postgres-backup-policy.json"),
      " ".repeat(PLATFORM_POSTGRES_BACKUP_JSON_MAX_BYTES + 1)
    );
    await assert.rejects(
      () => readPlatformPostgresBackupInventory(root),
      /JSON file must be between/
    );
  });

  it("rejects unsafe and unbounded policies", () => {
    assert.throws(() => parsePlatformPostgresBackupPolicy({
      kind: "platform_postgres_backup_policy",
      version: 1,
      directory: "backups/postgres",
      retainCount: 0,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true
    }), /retainCount/);
    assert.throws(() => parsePlatformPostgresBackupPolicy({
      kind: "platform_postgres_backup_policy",
      version: 2,
      directory: "backups/postgres",
      retainCount: 7,
      maxAgeDays: 30,
      requireVerificationBeforeDelete: true,
      requireEncryptedBackups: true,
      minimumVerifiedCopies: 8,
      targetRpoHours: 24,
      targetRtoMinutes: 15
    }), /minimumVerifiedCopies/);
  });
});
