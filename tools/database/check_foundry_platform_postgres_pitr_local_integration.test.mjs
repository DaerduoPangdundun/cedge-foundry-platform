import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkPitrLocalIntegrationStatus,
  evaluatePitrLocalIntegrationEvidence,
  parsePitrLocalIntegrationStatusArgs
} from "./check_foundry_platform_postgres_pitr_local_integration.mjs";

const completedAt = "2026-08-10T05:00:51.482Z";

function validEvidence(overrides = {}) {
  return {
    kind: "platform_postgres_pitr_local_s3_integration_evidence",
    status: "ok",
    localOnly: true,
    establishesOffHostReadiness: false,
    establishesProductionReadiness: false,
    startedAt: "2026-08-10T05:00:19.184Z",
    completedAt,
    durationSeconds: 32.298,
    transport: { type: "s3-compatible", tls: true },
    repositoryEncryption: "aes-256-cbc",
    backupLabel: "20260810-050029F_20260810-050035I",
    backupType: "incr",
    chainFullBackupLabel: "20260810-050029F",
    backupChain: [{ type: "full" }, { type: "diff" }, { type: "incr" }],
    databaseSystemId: "7672263388402143271",
    targetTime: "2026-08-10T05:00:37.779Z",
    beforeMarkerAt: "2026-08-10T05:00:37.611Z",
    afterMarkerAt: "2026-08-10T05:00:38.922Z",
    lastReplayedTransactionAt: "2026-08-10T05:00:37.611Z",
    repository: { objectCount: 36, totalBytes: 13_613_696 },
    reconciliation: [
      "base_seed", "full_diff_incr_chain", "before_target_marker", "after_target_marker_excluded",
      "database_system_identifier", "recovery_promoted", "zero_published_ports", "dedicated_network",
      "last_replay_before_target"
    ].map((name) => ({ name, matched: true })),
    isolation: { publishedPorts: 0, dedicatedNetwork: true, ephemeralVolumes: true },
    cleanupVerified: true,
    ...overrides
  };
}

test("local PITR integration status arguments stay bounded and strict only on request", () => {
  const defaults = parsePitrLocalIntegrationStatusArgs([]);
  assert.equal(defaults.strict, false);
  assert.equal(defaults.targetRtoMinutes, 15);
  assert.equal(defaults.clockSkewToleranceMs, 5 * 60 * 1000);
  const bounded = parsePitrLocalIntegrationStatusArgs(["--strict", "--maximum-evidence-files", "9999", "--target-rto-minutes", "0"]);
  assert.equal(bounded.strict, true);
  assert.equal(bounded.maximumEvidenceFiles, 1000);
  assert.equal(bounded.targetRtoMinutes, 1);
});

test("local PITR integration rejects future completion evidence", () => {
  const report = evaluatePitrLocalIntegrationEvidence(validEvidence(), { now: "2026-08-10T01:00:51.482Z" });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.futureSkewMs, 4 * 60 * 60 * 1000);
  assert.equal(report.summary.clockSkewCompliant, false);
  assert.ok(report.summary.findings.some((item) => item.code === "pitr_local_integration_clock_skew_detected"));
});

test("valid local PITR evidence proves only the isolated integration chain", () => {
  const report = evaluatePitrLocalIntegrationEvidence(validEvidence(), { now: "2026-08-10T06:00:00.000Z" });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.localPitrIntegrationReady, true);
  assert.equal(report.summary.establishesOffHostReadiness, false);
  assert.equal(report.summary.establishesProductionReadiness, false);
  assert.equal(report.summary.rtoCompliant, true);
  assert.deepEqual(report.summary.backupChainTypes, ["diff", "full", "incr"]);
  assert.equal(report.summary.reconciliationMatched, 9);
});

test("local PITR evidence fails closed on boundary, cleanup, chain, or production-claim drift", () => {
  const variants = [
    validEvidence({ afterMarkerAt: "2026-08-10T05:00:37.700Z" }),
    validEvidence({ cleanupVerified: false }),
    validEvidence({ backupChain: [{ type: "full" }, { type: "incr" }] }),
    validEvidence({ establishesProductionReadiness: true }),
    validEvidence({ durationSeconds: 901 })
  ];
  for (const evidence of variants) {
    const report = evaluatePitrLocalIntegrationEvidence(evidence, { now: "2026-08-10T06:00:00.000Z" });
    assert.equal(report.status, "critical");
    assert.equal(report.summary.localPitrIntegrationReady, false);
  }
});

test("local PITR integration checker reads only the latest bounded repository evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-pitr-local-status-"));
  const evidenceDir = join(root, "artifacts", "postgres-pitr-integration");
  try {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(join(evidenceDir, "local-s3-integration-20260810040000000.json"), "{}", "utf8");
    const latest = join(evidenceDir, "local-s3-integration-20260810050051482.json");
    await writeFile(latest, JSON.stringify(validEvidence()), "utf8");
    const report = await checkPitrLocalIntegrationStatus({}, { root, now: () => new Date("2026-08-10T06:00:00.000Z") });
    assert.equal(report.status, "ok");
    assert.equal(report.summary.evidencePath, latest);
    assert.equal(report.summary.localPitrIntegrationReady, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("local PITR integration checker reports missing, stale, and escaped evidence safely", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-pitr-local-missing-"));
  try {
    const missing = await checkPitrLocalIntegrationStatus({}, { root, now: () => new Date("2026-08-10T06:00:00.000Z") });
    assert.equal(missing.status, "attention");
    assert.equal(missing.summary.localPitrIntegrationReady, false);
    await assert.doesNotReject(async () => {
      const escaped = await checkPitrLocalIntegrationStatus({ evidenceDir: ".." }, { root });
      assert.equal(escaped.status, "critical");
    });
    const stale = evaluatePitrLocalIntegrationEvidence(validEvidence(), { now: "2026-10-01T06:00:00.000Z" });
    assert.equal(stale.status, "critical");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
