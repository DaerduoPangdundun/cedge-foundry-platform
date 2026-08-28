import assert from "node:assert/strict";
import test from "node:test";

import { testInternals } from "./run_storage_readiness_quick_repeat_gate.mjs";

const {
  REQUIRED_QUICK_CHECK_IDS,
  indexRow,
  parseArgs,
  quickGateArgs,
  quickStatusArgs,
  repeatFindings,
  summarizeRun
} = testInternals;

test("storage readiness quick repeat gate parses repeat and child options", async () => {
  assert.deepEqual(await parseArgs([
    "--output-dir", "tmp/readiness-repeat",
    "--repeat-count", "3",
    "--external-repeat-count", "4",
    "--interval-ms", "250",
    "--require-min-duration-ms", "1000",
    "--skip-operator-ui",
    "--require-ready",
    "--strict",
    "--strict-children"
  ]), {
    externalRepeatCount: 4,
    intervalMs: 250,
    outputDir: "tmp/readiness-repeat",
    repeatCount: 3,
    requireMinDurationMs: 1000,
    requireReady: true,
    skipOperatorUi: true,
    strict: true,
    strictChildren: true
  });
});

test("storage readiness quick repeat gate flags duration and status failures", () => {
  const findings = repeatFindings({
    options: {
      repeatCount: 2,
      requireMinDurationMs: 1000
    },
    runs: [
      { ok: true },
      { ok: false }
    ],
    statusRun: { exitCode: 1 },
    statusJson: { ok: false },
    durationMs: 500
  });

  assert.deepEqual(findings.map((finding) => finding.code), [
    "quick_run_failed",
    "quick_status_failed",
    "duration_below_minimum"
  ]);
});

test("storage readiness quick repeat gate accepts complete runs over duration threshold", () => {
  assert.deepEqual(repeatFindings({
    options: {
      repeatCount: 2,
      requireMinDurationMs: 1000
    },
    runs: [
      { ok: true },
      { ok: true }
    ],
    statusRun: { exitCode: 0 },
    statusJson: { ok: true },
    durationMs: 1000
  }), []);
});

test("storage readiness quick repeat gate index row captures outer repeat artifact summary", () => {
  const row = indexRow({
    ok: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    repeatCount: 2,
    durationMs: 1500,
    intervalMs: 500,
    requireMinDurationMs: 500,
    requireReady: true,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    repeatArtifacts: {
      statusIndexRows: 2,
      statusDistinctIndexReportPaths: 2
    },
    findings: [],
    artifacts: {
      reportPath: "tmp/readiness-repeat/storage-readiness-quick-repeat-2026-06-28T00-00-00-000Z.json"
    }
  });

  assert.deepEqual(row, {
    kind: "storage_readiness_quick_repeat_index",
    generatedAt: "2026-06-28T00:00:00.000Z",
    reportPath: "tmp/readiness-repeat/storage-readiness-quick-repeat-2026-06-28T00-00-00-000Z.json",
    ok: true,
    repeatCount: 2,
    durationMs: 1500,
    intervalMs: 500,
    requireMinDurationMs: 500,
    requireReady: true,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    statusIndexRows: 2,
    statusDistinctIndexReportPaths: 2,
    findings: []
  });
});

test("storage readiness quick repeat gate builds quick run args", () => {
  assert.deepEqual(quickGateArgs({
    externalRepeatCount: 2,
    outputDir: "tmp/readiness-repeat",
    requireReady: true,
    skipOperatorUi: true,
    strictChildren: true
  }), [
    "tools/storage/run_storage_readiness_quick_gate.mjs",
    "--output-dir", "tmp/readiness-repeat",
    "--external-repeat-count", "2",
    "--skip-operator-ui",
    "--require-ready",
    "--strict"
  ]);
});

test("storage readiness quick repeat gate builds status args with repeat thresholds", () => {
  const args = quickStatusArgs({
    outputDir: "tmp/readiness-repeat",
    repeatCount: 5,
    requireReady: false,
    strictChildren: true
  });

  assert.deepEqual(args, [
    "tools/storage/check_storage_readiness_quick_status.mjs",
    "--output-dir", "tmp/readiness-repeat",
    "--require-artifact-index",
    "--min-index-rows", "5",
    "--min-distinct-index-report-paths", "5",
    ...REQUIRED_QUICK_CHECK_IDS.flatMap((id) => ["--require-check", id]),
    "--strict"
  ]);
  for (const requiredCheck of REQUIRED_QUICK_CHECK_IDS) {
    assert.equal(args.includes(requiredCheck), true);
  }
});

test("storage readiness quick repeat gate summarizes child run artifact evidence", () => {
  const run = summarizeRun(2, { exitCode: 0 }, {
    ok: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    summary: {
      total: 3,
      ready: 1,
      notReady: 2,
      warning: 0,
      failed: 0
    },
    artifacts: {
      reportPath: "tmp/readiness-repeat/storage-readiness-quick-2026-06-28T00-00-00-000Z.json"
    }
  });

  assert.deepEqual(run, {
    runNumber: 2,
    ok: true,
    exitCode: 0,
    generatedAt: "2026-06-28T00:00:00.000Z",
    summary: {
      total: 3,
      ready: 1,
      notReady: 2,
      warning: 0,
      failed: 0
    },
    artifactReportPath: "tmp/readiness-repeat/storage-readiness-quick-2026-06-28T00-00-00-000Z.json"
  });
});
