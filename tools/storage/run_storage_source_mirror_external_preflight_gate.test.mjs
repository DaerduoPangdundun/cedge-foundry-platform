import assert from "node:assert/strict";
import test from "node:test";

import {
  buildRepeatArtifactEvidence,
  buildRepeatReadinessEvidence
} from "./run_storage_source_mirror_external_preflight_gate.mjs";

const firstReportPath = "C:\\tmp\\storage-source-mirror-external-preflight-first.json";
const secondReportPath = "C:\\tmp\\storage-source-mirror-external-preflight-second.json";

test("source mirror external preflight gate verifies repeated distinct artifact append evidence", () => {
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(
    preflightRuns([firstReportPath, secondReportPath]),
    statusFor(secondReportPath, {
      indexRows: 2,
      distinctIndexReportPaths: 2
    }),
    2
  );

  assert.equal(appendVerified, true);
  assert.equal(repeatArtifacts.distinctReportPaths, 2);
  assert.equal(repeatArtifacts.latestPreflightReportMatched, true);
  assert.equal(repeatArtifacts.statusIndexRows, 2);
  assert.equal(repeatArtifacts.statusDistinctIndexReportPaths, 2);
  assert.equal(repeatArtifacts.statusLatestIndexReportPath, secondReportPath);
});

test("source mirror external preflight gate rejects status report that is not latest preflight report", () => {
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(
    preflightRuns([firstReportPath, secondReportPath]),
    statusFor(firstReportPath, {
      indexRows: 2,
      distinctIndexReportPaths: 2
    }),
    2
  );

  assert.equal(appendVerified, false);
  assert.equal(repeatArtifacts.latestPreflightReportPath, secondReportPath);
  assert.equal(repeatArtifacts.latestStatusReportPath, firstReportPath);
  assert.equal(repeatArtifacts.latestPreflightReportMatched, false);
});

test("source mirror external preflight gate summarizes not-ready repeated readiness without requiring ready", () => {
  const evidence = buildRepeatReadinessEvidence([
    notReadyPreflight(),
    notReadyPreflight()
  ], gateOptions());

  assert.equal(evidence.ok, true);
  assert.equal(evidence.repeatCount, 2);
  assert.equal(evidence.runCount, 2);
  assert.equal(evidence.readyRuns, 0);
  assert.equal(evidence.notReadyRuns, 2);
  assert.equal(evidence.warningRuns, 2);
  assert.deepEqual(evidence.findings, []);
});

test("source mirror external preflight gate rejects not-ready evidence when ready is required", () => {
  const evidence = buildRepeatReadinessEvidence([
    notReadyPreflight()
  ], gateOptions({ requireReady: true, minProjectCount: 1 }));

  assert.equal(evidence.ok, false);
  assert.deepEqual(evidence.findings.map((finding) => finding.code), [
    "repeat_source_not_ready",
    "repeat_credentials_not_verified",
    "repeat_project_scope_not_verified"
  ]);
});

test("source mirror external preflight gate rejects warnings when requested", () => {
  const evidence = buildRepeatReadinessEvidence([
    readyPreflight({ warnings: [{ code: "project_scope_missing" }] })
  ], gateOptions({ failOnWarnings: true }));

  assert.equal(evidence.ok, false);
  assert.equal(evidence.findings[0]?.code, "repeat_warnings_not_verified");
});

function preflightRuns(reportPaths) {
  return reportPaths.map((reportPath) => ({
    artifacts: { reportPath }
  }));
}

function notReadyPreflight() {
  return {
    ok: false,
    source: {
      baseUrlConfigured: false,
      credentialsMode: "missing",
      projectCount: 0
    },
    findings: [
      { code: "base_url_missing" },
      { code: "credentials_missing" }
    ],
    warnings: [
      { code: "project_scope_missing" }
    ]
  };
}

function readyPreflight(overrides = {}) {
  return {
    ok: true,
    source: {
      baseUrlConfigured: true,
      credentialsMode: "explicit",
      projectCount: 1
    },
    findings: [],
    warnings: [],
    ...overrides
  };
}

function gateOptions(overrides = {}) {
  return {
    failOnWarnings: false,
    minProjectCount: 0,
    repeatCount: 2,
    requireReady: false,
    ...overrides
  };
}

function statusFor(reportPath, artifactOverrides = {}) {
  return {
    summary: {
      artifacts: {
        reportPath,
        latestIndexReportPath: reportPath,
        ...artifactOverrides
      }
    }
  };
}
