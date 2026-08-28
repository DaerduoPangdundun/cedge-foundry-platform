import assert from "node:assert/strict";
import test from "node:test";

import {
  checkPostgresProtection,
  protectionDiagnosticSpecs,
  redactProtectionDiagnosticText,
  summarizePostgresProtection
} from "./check_foundry_platform_postgres_protection.mjs";

function result(id, status, summary = {}, overrides = {}) {
  const spec = protectionDiagnosticSpecs.find((item) => item.id === id);
  return { ...spec, exitCode: 0, parsed: { status, summary }, ...overrides };
}

function readyResults() {
  return [
    result("backup", "ok", { protectionReady: true, verified: 7, encrypted: 7, rpoCompliant: true, rtoCompliant: true }),
    result("scheduler", "ok", { latestOutcome: "completed", taskInstalled: true, taskState: "Ready", taskLastResult: 0 }),
    result("replica", "ok", { configured: true, offHostReady: true, remoteReceiptVerified: true }),
    result("pitr", "ok", { pitrReady: true, archiveEnabled: true, archiveTargetConfigured: true, baseBackupPresent: true,
      baseBackupOffHostVerified: true, schedulerSuccessPresent: true, recoveryDrillPresent: true }),
    result("storage", "ok", { status: "ok", hostStorageStatus: "ok", dockerStorageStatus: "ok" })
  ];
}

test("data protection gate requires every recovery layer for full readiness", () => {
  const report = summarizePostgresProtection(readyResults());
  assert.equal(report.status, "ok");
  assert.equal(report.summary.protectionReady, true);
  assert.equal(report.summary.localRecoveryReady, true);
  assert.equal(report.summary.capacityReady, true);
  assert.equal(report.summary.offHostReplicaReady, true);
  assert.equal(report.summary.pointInTimeRecoveryReady, true);
  assert.deepEqual(report.summary.findings, []);
});

test("local recovery remains explicit when off-host PITR and capacity are incomplete", () => {
  const results = readyResults();
  results[2] = result("replica", "attention", { configured: false, offHostReady: false, remoteReceiptVerified: false });
  results[3] = result("pitr", "attention", { pitrReady: false, archiveEnabled: false });
  results[4] = result("storage", "attention", { status: "ok", hostStorageStatus: "attention", dockerStorageStatus: "attention" });
  const report = summarizePostgresProtection(results);
  assert.equal(report.status, "attention");
  assert.equal(report.summary.protectionReady, false);
  assert.equal(report.summary.localRecoveryReady, true);
  assert.equal(report.summary.capacityReady, false);
  assert.deepEqual(report.summary.findings.map((item) => item.code), [
    "storage_capacity_not_ready",
    "off_host_replica_not_ready",
    "point_in_time_recovery_not_ready"
  ]);
});

test("missing local backup evidence fails closed as critical", () => {
  const results = readyResults();
  results[0] = result("backup", "unavailable", {}, { exitCode: 1, parsed: undefined, error: "no JSON" });
  const report = summarizePostgresProtection(results);
  assert.equal(report.status, "critical");
  assert.equal(report.summary.localRecoveryReady, false);
  assert.equal(report.summary.protectionReady, false);
  assert.ok(report.summary.findings.some((item) => item.code === "backup_diagnostic_unavailable"));
});

test("a configured but broken off-host replica escalates to critical", () => {
  const results = readyResults();
  results[2] = result("replica", "critical", { configured: true, offHostReady: false, remoteReceiptVerified: false });
  const report = summarizePostgresProtection(results);
  assert.equal(report.status, "critical");
  assert.equal(report.summary.localRecoveryReady, true);
  assert.equal(report.summary.offHostReplicaReady, false);
});

test("protection diagnostics are parallel bounded and read only", async () => {
  const calls = [];
  const reports = Object.fromEntries(readyResults().map((item) => [item.id, item.parsed]));
  const report = await checkPostgresProtection("C:\\repo", {
    runCommand: async (_command, args, options) => {
      const spec = protectionDiagnosticSpecs.find((item) => args.some((value) => String(value).endsWith(item.file)));
      calls.push({ spec, args, options });
      return { exitCode: 0, stdout: JSON.stringify(reports[spec.id]), stderr: "", overflow: false };
    }
  });
  assert.equal(report.summary.protectionReady, true);
  assert.equal(calls.length, 5);
  assert.ok(calls.every((call) => call.options.timeoutMs === 30_000));
  assert.ok(calls.every((call) => call.options.maxOutputBytes === 4 * 1024 * 1024));
  assert.ok(calls.every((call) => call.options.cwd === "C:\\repo"));
  const forbidden = new Set(["apply", "activate", "prune", "rm", "remove", "restart", "rebuild"]);
  assert.ok(calls.every((call) => !call.args.some((value) => forbidden.has(value))));
});

test("malformed child output cannot fabricate protection readiness", async () => {
  const report = await checkPostgresProtection("C:\\repo", {
    runCommand: async () => ({ exitCode: 0, stdout: "not-json", stderr: "", overflow: false })
  });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.protectionReady, false);
  assert.equal(report.summary.findings.filter((item) => item.code.endsWith("_diagnostic_unavailable")).length, 5);
});

test("protection diagnostics redact credential-bearing failures", () => {
  const secret = "environment-secret-123";
  const text = [
    "connect postgres://alice:database-password@db.internal:5432/foundry failed",
    "password=plain-password token:plain-token api_key=plain-key",
    "Authorization: Bearer bearer-token-123",
    "endpoint=https://user:url-password@example.com/path?access_key=query-key",
    `driver detail ${secret}`
  ].join("\n");
  const redacted = redactProtectionDiagnosticText(text, { PGBACKREST_REPO1_CIPHER_PASS: secret });
  for (const exposed of ["database-password", "plain-password", "plain-token", "plain-key", "bearer-token-123", "url-password", "query-key", secret]) {
    assert.doesNotMatch(redacted, new RegExp(exposed, "u"));
  }
  assert.match(redacted, /postgres:\/\/alice:<redacted>@db\.internal/u);
  assert.match(redacted, /Bearer <redacted>/u);
});

test("failed child diagnostics expose only redacted bounded errors", () => {
  const results = readyResults();
  results[0] = result("backup", "error", {}, {
    exitCode: 1,
    parsed: undefined,
    error: "postgres://alice:database-password@db.internal/foundry",
    stderr: "AWS_SECRET_ACCESS_KEY=environment-secret-123"
  });
  const report = summarizePostgresProtection(results, {
    environment: { AWS_SECRET_ACCESS_KEY: "environment-secret-123" }
  });
  assert.doesNotMatch(report.checks.backup.error, /database-password/u);
  assert.doesNotMatch(report.checks.backup.stderr, /environment-secret-123/u);
  assert.ok(report.checks.backup.stderr.length <= 2000);
});
