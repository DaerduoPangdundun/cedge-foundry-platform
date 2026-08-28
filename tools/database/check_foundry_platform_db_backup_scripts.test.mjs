import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const scripts = [
  "backup_compose_postgres.ps1",
  "verify_restore_compose_postgres.ps1",
  "maintain_postgres_backups.ps1",
  "migrate_legacy_postgres_backups.ps1"
];

test("PostgreSQL backup lifecycle scripts resolve the repository root", async () => {
  for (const name of scripts) {
    const source = await readFile(join(here, name), "utf8");
    assert.ok(source.includes('Join-Path $PSScriptRoot "..\\.."'), name);
    assert.equal(source.includes('Join-Path $PSScriptRoot "..")'), false, name);
  }
});

test("PostgreSQL backup lifecycle PowerShell remains parseable", { skip: process.platform !== "win32" }, async () => {
  for (const name of scripts) {
    const path = join(here, name);
    const quotedPath = path.replaceAll("'", "''");
    const result = await new Promise((resolve) => {
      const child = spawn("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        `$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${quotedPath}',[ref]$tokens,[ref]$errors); if($errors.Count){$errors | ForEach-Object {$_.Message}; exit 1}`
      ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("close", (exitCode) => resolve({ exitCode, stdout, stderr }));
    });
    assert.equal(result.exitCode, 0, `${name}: ${result.stdout}${result.stderr}`);
  }
});

test("PostgreSQL rebuild protection binds the backup source identity to optional full-table restore evidence", async () => {
  const backup = await readFile(join(here, "backup_compose_postgres.ps1"), "utf8");
  const restore = await readFile(join(here, "verify_restore_compose_postgres.ps1"), "utf8");
  for (const token of ["pg_control_system()", "sourceDatabaseSystemIdentifier"]) assert.ok(backup.includes(token), token);
  for (const token of ["[switch]$FullReconciliation", "all-base-tables", "backup-source-snapshot", "row-jsonb-md5-sum-xor-v1",
    "Read-AllTableFingerprints", "Read-ManifestSnapshotFingerprints", "Read-ContinuityAnchors", "platform_postgres_backup_continuity.mjs", "continuityAnchors",
    "pg_temp.table_fingerprint", "cross join lateral", "sourceFingerprint", "restoredFingerprint",
    "sourceDatabaseSystemIdentifier", "restoredDatabaseSystemIdentifier"]) {
    assert.ok(restore.includes(token), token);
  }
  assert.equal(restore.includes("function Read-TableFingerprint"), false);
  assert.doesNotMatch(restore, /sourceDatabaseSystemIdentifier\s+-ne\s+\$restoredDatabaseSystemIdentifier/u);
});

test("protection-grade PostgreSQL backup binds pg_dump and fingerprints to one exported snapshot", async () => {
  const backup = await readFile(join(here, "backup_compose_postgres.ps1"), "utf8");
  for (const token of [
    '[Alias("RequireQuiescedSource")]',
    "[switch]$ProtectionGrade",
    "pg_export_snapshot()",
    "--snapshot=$($snapshotHolder.snapshotId)",
    "Read-SnapshotTableFingerprints",
    "pg-export-snapshot-v1",
    "sourceSnapshot = $sourceSnapshot",
    "protectionGrade = [bool]$ProtectionGrade"
  ]) assert.ok(backup.includes(token), token);
  assert.equal(backup.includes("connection limit 0"), false);
});

test("PostgreSQL retention fails closed before deletion when a verified backup hash drifts", async () => {
  const retention = await readFile(join(here, "maintain_postgres_backups.ps1"), "utf8");
  for (const token of [
    "$integrityMismatchCount",
    "$integrityCheckedBytes",
    "$IntegrityChecksPerRun",
    "$IntegrityMaxAgeHours",
    "integrityRecords",
    "integrityEvidenceBackedCount",
    "integrityHashedBytes",
    "integrityCachedCount",
    "integrityFailures",
    "Get-FileHash -Algorithm SHA256",
    "$Apply -and $integrityMismatchCount -eq 0",
    "no retention deletion was performed"
  ]) assert.ok(retention.includes(token), token);
});

test("PostgreSQL retention rolls exact hash scrubs and detects cached backup drift", { skip: process.platform !== "win32" }, async () => {
  const root = join(here, "..", "..");
  await mkdir(join(root, "artifacts"), { recursive: true });
  const fixture = await mkdtemp(join(root, "artifacts", "backup-integrity-test-"));
  const backupDir = join(fixture, "backups");
  await mkdir(backupDir, { recursive: true });
  const policyPath = join(fixture, "policy.json");
  const policyRelative = relative(root, policyPath);
  const scriptPath = join(here, "maintain_postgres_backups.ps1");
  const backupNames = ["foundry_platform-20260101-000000.dump.enc", "foundry_platform-20260102-000000.dump.enc"];
  try {
    await writeFile(policyPath, JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 2,
      directory: relative(root, backupDir),
      retainCount: 2,
      maxAgeDays: 3650,
      requireVerificationBeforeDelete: true,
      requireEncryptedBackups: true,
      minimumVerifiedCopies: 1,
      targetRpoHours: 24,
      targetRtoMinutes: 15
    }), "utf8");
    for (const [index, name] of backupNames.entries()) {
      const content = `synthetic-backup-${index}`;
      const backupPath = join(backupDir, name);
      await writeFile(backupPath, content, "utf8");
      await writeFile(join(backupDir, `restore-verification-${index}.json`), JSON.stringify({
        kind: "foundry_postgres_restore_verification",
        target: "platform",
        backup: backupPath,
        sha256: createHash("sha256").update(content).digest("hex"),
        encrypted: true,
        networkMode: "none",
        publishedPorts: 0,
        storage: "ephemeral-volume",
        reconciliationScope: "all-base-tables",
        reconciliationReference: "backup-source-snapshot",
        fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
        reconciliation: [{ matched: true }],
        continuity: { version: 1, status: "verified", matched: true, checks: [{ matched: true }] }
      }), "utf8");
    }

    const run = async () => {
      const result = await new Promise((resolveResult) => {
        const child = spawn("powershell.exe", [
          "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath,
          "-PolicyPath", policyRelative, "-IntegrityChecksPerRun", "1", "-IntegrityMaxAgeHours", "24"
        ], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.on("close", (exitCode) => resolveResult({ exitCode, stdout, stderr }));
      });
      const reportPath = result.stdout.split(/\r?\n/u).find((line) => line.startsWith("report="))?.slice("report=".length);
      assert.ok(reportPath, result.stderr || result.stdout);
      return { ...result, report: JSON.parse((await readFile(reportPath, "utf8")).replace(/^\uFEFF/u, "")) };
    };

    const bootstrap = await run();
    assert.equal(bootstrap.exitCode, 0);
    assert.equal(bootstrap.report.integrityHashedCount, 2);
    const rolling = await run();
    assert.equal(rolling.exitCode, 0);
    assert.equal(rolling.report.integrityHashedCount, 1);
    assert.equal(rolling.report.integrityCachedCount, 1);
    const oldest = [...rolling.report.integrityRecords].sort((left, right) => left.checkedAt.localeCompare(right.checkedAt))[0];
    const target = join(backupDir, oldest.filename);
    const original = await readFile(target, "utf8");
    await writeFile(target, `${original.slice(0, -1)}x`, "utf8");
    const corrupted = await run();
    assert.equal(corrupted.exitCode, 1);
    assert.equal(corrupted.report.integrityMismatchCount, 1);
    assert.equal(corrupted.report.deletedCount, 0);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("PostgreSQL retention accumulates valid scrub records from critical partial reports", { skip: process.platform !== "win32" }, async () => {
  const root = join(here, "..", "..");
  await mkdir(join(root, "artifacts"), { recursive: true });
  const fixture = await mkdtemp(join(root, "artifacts", "backup-integrity-convergence-test-"));
  const backupDir = join(fixture, "backups");
  await mkdir(backupDir, { recursive: true });
  const policyPath = join(fixture, "policy.json");
  const policyRelative = relative(root, policyPath);
  const scriptPath = join(here, "maintain_postgres_backups.ps1");
  const backupNames = [
    "foundry_platform-20260101-000000.dump.enc",
    "foundry_platform-20260102-000000.dump.enc",
    "foundry_platform-20260103-000000.dump.enc"
  ];
  try {
    await writeFile(policyPath, JSON.stringify({
      kind: "platform_postgres_backup_policy",
      version: 2,
      directory: relative(root, backupDir),
      retainCount: 3,
      maxAgeDays: 3650,
      requireVerificationBeforeDelete: true,
      requireEncryptedBackups: true,
      minimumVerifiedCopies: 1,
      targetRpoHours: 24,
      targetRtoMinutes: 15
    }), "utf8");

    const records = [];
    for (const [index, name] of backupNames.entries()) {
      const content = `synthetic-convergence-backup-${index}`;
      const sha256 = createHash("sha256").update(content).digest("hex").toUpperCase();
      const backupPath = join(backupDir, name);
      await writeFile(backupPath, content, "utf8");
      records.push({ filename: name, sha256, bytes: Buffer.byteLength(content), checkedAt: new Date().toISOString() });
      await writeFile(join(backupDir, `restore-verification-${index}.json`), JSON.stringify({
        kind: "foundry_postgres_restore_verification",
        target: "platform",
        backup: backupPath,
        sha256,
        encrypted: true,
        networkMode: "none",
        publishedPorts: 0,
        storage: "ephemeral-volume",
        reconciliationScope: "all-base-tables",
        reconciliationReference: "backup-source-snapshot",
        fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
        reconciliation: [{ matched: true }],
        continuity: { version: 1, status: "verified", matched: true, checks: [{ matched: true }] }
      }), "utf8");
    }
    await writeFile(join(backupDir, "retention-20260101000000000.json"), JSON.stringify({
      kind: "platform_postgres_backup_retention",
      status: "critical",
      integrityRecords: [records[0]]
    }), "utf8");

    const run = async () => {
      const result = await new Promise((resolveResult) => {
        const child = spawn("powershell.exe", [
          "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath,
          "-PolicyPath", policyRelative, "-IntegrityChecksPerRun", "1", "-IntegrityMaxAgeHours", "24"
        ], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.on("close", (exitCode) => resolveResult({ exitCode, stdout, stderr }));
      });
      const reportPath = result.stdout.split(/\r?\n/u).find((line) => line.startsWith("report="))?.slice("report=".length);
      assert.ok(reportPath, result.stderr || result.stdout);
      return { ...result, report: JSON.parse((await readFile(reportPath, "utf8")).replace(/^\uFEFF/u, "")) };
    };

    const partial = await run();
    assert.equal(partial.exitCode, 1);
    assert.equal(partial.report.integrityHashedCount, 1);
    assert.equal(partial.report.integrityCachedCount, 1);
    assert.equal(partial.report.integrityUncheckedCount, 1);
    assert.equal(partial.report.integrityRecords.length, 2);

    const complete = await run();
    assert.equal(complete.exitCode, 0);
    assert.equal(complete.report.status, "ok");
    assert.equal(complete.report.integrityHashedCount, 1);
    assert.equal(complete.report.integrityCachedCount, 2);
    assert.equal(complete.report.integrityUncheckedCount, 0);
    assert.equal(complete.report.integrityRecords.length, 3);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
