import assert from "node:assert/strict";
import test from "node:test";

import { testInternals } from "./run_storage_readiness_monitor_gate.mjs";

const {
  REQUIRED_CHILD_QUICK_CHECK_IDS,
  indexRow,
  monitorFindings,
  parseArgs,
  repeatArgs,
  statusArgs,
  summarizeRepeat,
  summarizeStatus
} = testInternals;

test("storage readiness monitor gate parses monitor options", async () => {
  assert.deepEqual(await parseArgs([
    "--output-dir", "tmp/readiness-monitor",
    "--repeat-count", "3",
    "--external-repeat-count", "4",
    "--interval-ms", "250",
    "--require-min-duration-ms", "500",
    "--min-repeat-index-rows", "2",
    "--min-repeat-distinct-index-report-paths", "2",
    "--skip-operator-ui",
    "--strict",
    "--strict-children"
  ]), {
    externalRepeatCount: 4,
    intervalMs: 250,
    minRepeatDistinctIndexReportPaths: 2,
    minRepeatIndexRows: 2,
    outputDir: "tmp/readiness-monitor",
    repeatCount: 3,
    requireMinDurationMs: 500,
    requireReady: false,
    skipOperatorUi: true,
    strict: true,
    strictChildren: true,
    strictRepeat: true,
    strictStatus: true
  });
});

test("storage readiness monitor gate builds repeat and status commands", () => {
  const options = {
    externalRepeatCount: 2,
    intervalMs: 250,
    minRepeatDistinctIndexReportPaths: 1,
    minRepeatIndexRows: 1,
    outputDir: "tmp/readiness-monitor",
    repeatCount: 2,
    requireMinDurationMs: 250,
    requireReady: false,
    skipOperatorUi: true,
    strictChildren: false,
    strictRepeat: true,
    strictStatus: true
  };

  assert.deepEqual(repeatArgs(options), [
    "tools/storage/run_storage_readiness_quick_repeat_gate.mjs",
    "--output-dir", "tmp/readiness-monitor",
    "--repeat-count", "2",
    "--external-repeat-count", "2",
    "--interval-ms", "250",
    "--require-min-duration-ms", "250",
    "--skip-operator-ui",
    "--strict"
  ]);
  assert.deepEqual(statusArgs(options), [
    "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
    "--output-dir", "tmp/readiness-monitor",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--require-child-quick-artifacts",
    "--min-child-quick-index-rows", "2",
    "--min-child-quick-distinct-index-report-paths", "2",
    ...REQUIRED_CHILD_QUICK_CHECK_IDS.flatMap((id) => ["--require-child-quick-check", id]),
    "--require-min-duration-ms", "250",
    "--require-no-findings",
    "--strict"
  ]);
});

test("storage readiness monitor gate reports repeat and status failures", () => {
  const findings = monitorFindings({
    repeatRun: { exitCode: 1 },
    repeat: { ok: false },
    statusRun: { exitCode: 1 },
    status: { ok: false }
  });

  assert.deepEqual(findings.map((finding) => finding.code), [
    "repeat_gate_failed",
    "repeat_status_failed"
  ]);
});

test("storage readiness monitor gate index row captures monitor artifact summary", () => {
  const row = indexRow({
    ok: true,
    generatedAt: "2026-06-28T00:00:00.000Z",
    repeatCount: 2,
    intervalMs: 250,
    requireMinDurationMs: 250,
    repeat: {
      durationMs: 1200,
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickArtifacts: {
        statusIndexRows: 2,
        statusDistinctIndexReportPaths: 2
      },
      status: {
        summary: {
          quick: {
            requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
            requiredCheckCoverage: requiredCheckCoverage()
          },
          checks: childQuickChecks()
        }
      }
    },
    status: {
      artifacts: {
        indexRows: 1,
        distinctIndexReportPaths: 1
      },
      repeat: {
        requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
        childQuickRequiredCheckCoverage: requiredCheckCoverage()
      }
    },
    findings: [],
    artifacts: {
      reportPath: "tmp/readiness-monitor/storage-readiness-monitor-2026-06-28T00-00-00-000Z.json"
    }
  });

  assert.deepEqual(row, {
    kind: "storage_readiness_monitor_index",
    generatedAt: "2026-06-28T00:00:00.000Z",
    reportPath: "tmp/readiness-monitor/storage-readiness-monitor-2026-06-28T00-00-00-000Z.json",
    ok: true,
    repeatCount: 2,
    intervalMs: 250,
    requireMinDurationMs: 250,
    requireReady: false,
    repeatDurationMs: 1200,
    repeatRequiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    repeatChildQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    repeatChildQuickRequiredCheckCoverage: requiredCheckCoverage(),
    repeatChildQuickIndexRows: 2,
    repeatChildQuickDistinctIndexReportPaths: 2,
    statusArtifactIndexRows: 1,
    statusArtifactDistinctIndexReportPaths: 1,
    statusRequiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    statusChildQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    statusChildQuickRequiredCheckCoverage: requiredCheckCoverage(),
    findings: []
  });
});

test("storage readiness monitor gate summarizes repeat and status evidence", () => {
  assert.deepEqual(summarizeRepeat({ exitCode: 0 }, {
    ok: true,
    durationMs: 1200,
    repeatCount: 2,
    requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    findings: [],
    artifacts: {
      reportPath: "repeat.json",
      latestPath: "quick-repeat-latest.json",
      indexPath: "quick-repeat-index.jsonl"
    },
    repeatArtifacts: {
      verified: true,
      statusIndexRows: 2,
      statusDistinctIndexReportPaths: 2
    },
    status: {
      summary: {
        quick: {
          requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
          requiredCheckCoverage: requiredCheckCoverage()
        },
        checks: childQuickChecks()
      }
    }
  }), {
    ok: true,
    exitCode: 0,
    durationMs: 1200,
    repeatCount: 2,
    requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    findings: [],
    artifacts: {
      reportPath: "repeat.json",
      latestPath: "quick-repeat-latest.json",
      indexPath: "quick-repeat-index.jsonl"
    },
    childQuickArtifacts: {
      verified: true,
      statusIndexRows: 2,
      statusDistinctIndexReportPaths: 2
    },
    childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
    childQuickRequiredCheckCoverage: requiredCheckCoverage(),
    childQuickChecks: childQuickChecks()
  });

  assert.deepEqual(summarizeStatus({ exitCode: 0 }, {
    ok: true,
    findings: [],
    summary: {
      artifacts: {
        verified: true,
        indexRows: 1,
        distinctIndexReportPaths: 1
      },
      repeat: {
        requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS
      },
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage(),
      childQuickChecks: childQuickChecks(),
      childQuickArtifacts: {
        verified: true,
        statusIndexRows: 2,
        statusDistinctIndexReportPaths: 2
      }
    }
  }), {
    ok: true,
    exitCode: 0,
    findings: [],
    artifacts: {
      verified: true,
      indexRows: 1,
      distinctIndexReportPaths: 1
    },
    childQuickArtifacts: {
      verified: true,
      statusIndexRows: 2,
      statusDistinctIndexReportPaths: 2
    },
    childQuickChecks: childQuickChecks(),
    repeat: {
      requiredQuickCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckIds: REQUIRED_CHILD_QUICK_CHECK_IDS,
      childQuickRequiredCheckCoverage: requiredCheckCoverage()
    }
  });
});

function requiredCheckCoverage() {
  return {
    required: REQUIRED_CHILD_QUICK_CHECK_IDS,
    present: REQUIRED_CHILD_QUICK_CHECK_IDS,
    missing: []
  };
}

function childQuickChecks() {
  return [
    { id: "source-mirror-external-preflight", ok: true, status: "not_ready", findings: [] },
    { id: "source-mirror-replay-server", ok: true, status: "ready", findings: [] },
    { id: "incremental-persistence-semantics", ok: true, status: "ready", findings: [] },
    { id: "object-store-real-bucket-preflight", ok: false, status: "not_ready", findings: ["backend_not_object_store"] },
    { id: "materialization-scheduler-server", ok: true, status: "ready", findings: [] }
  ];
}
