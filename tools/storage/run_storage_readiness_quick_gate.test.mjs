import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import { testInternals } from "./run_storage_readiness_quick_gate.mjs";

const {
  REQUIRED_QUICK_CHECK_IDS,
  indexRow,
  materializationSchedulerFindings,
  materializationSchedulerServerOutputDir,
  objectStorePreflightOutputDir,
  objectStorePreflightStatusArgs,
  parseArgs,
  readinessStatus,
  sourceMirrorReplayFindings,
  sourceMirrorReplayServerOutputDir,
  sourcePreflightFindings,
  sourcePreflightArtifactVerified,
  requiredCheckFindings,
  summarizeRequiredCheckCoverage,
  summarizeChecks
} = testInternals;

test("storage incremental readiness package script runs persistence incremental test", async () => {
  const packageJson = JSON.parse(await readFile("package.json", "utf8"));
  const script = String(packageJson.scripts?.["storage:incremental-readiness:test"] ?? "");

  assert.match(script, /tsx --test/);
  assert.match(script, /apps\/api\/src\/core\/persistence\/platform_persistence_incremental\.test\.ts/);
});

test("storage readiness quick gate classifies ready warning not-ready and failed checks", () => {
  assert.equal(readinessStatus({ ok: true, notReadyCount: 0, warningCount: 0 }), "ready");
  assert.equal(readinessStatus({ ok: true, notReadyCount: 0, warningCount: 1 }), "warning");
  assert.equal(readinessStatus({ ok: true, notReadyCount: 2, warningCount: 0 }), "not_ready");
  assert.equal(readinessStatus({ ok: false, notReadyCount: 0, warningCount: 0 }), "failed");
});

test("storage readiness quick gate summarizes mixed readiness", () => {
  const summary = summarizeChecks([
    { status: "ready" },
    { status: "not_ready" },
    { status: "warning" },
    { status: "failed" }
  ]);

  assert.deepEqual(summary, {
    total: 4,
    ready: 1,
    notReady: 1,
    warning: 1,
    failed: 1
  });
});

test("storage readiness quick gate summarizes required check coverage", () => {
  const coverage = summarizeRequiredCheckCoverage([
    { id: "source-mirror-external-preflight" },
    { id: "object-store-real-bucket-preflight" }
  ], [
    "source-mirror-external-preflight",
    "incremental-persistence-semantics",
    "object-store-real-bucket-preflight"
  ]);

  assert.deepEqual(coverage, {
    required: [
      "source-mirror-external-preflight",
      "incremental-persistence-semantics",
      "object-store-real-bucket-preflight"
    ],
    present: [
      "source-mirror-external-preflight",
      "object-store-real-bucket-preflight"
    ],
    missing: ["incremental-persistence-semantics"]
  });
  assert.deepEqual(requiredCheckFindings(coverage), [{
    code: "required_check_missing",
    message: "storage readiness quick gate skipped required check incremental-persistence-semantics"
  }]);
});

test("storage readiness quick gate parses artifact output directory", () => {
  assert.deepEqual(parseArgs([
    "--output-dir", "tmp/readiness",
    "--external-repeat-count", "3",
    "--materialization-repeat-count", "2",
    "--materialization-min-live-duration-ms", "1500",
    "--materialization-require-finished-within-ms", "90000",
    "--source-mirror-replay-repeat-count", "2",
    "--source-mirror-replay-required-ticks", "5",
    "--source-mirror-replay-min-live-duration-ms", "4500",
    "--source-mirror-replay-require-finished-within-ms", "80000",
    "--skip-incremental-semantics",
    "--skip-materialization-server",
    "--skip-source-mirror-replay-server",
    "--strict"
  ]), {
    externalRepeatCount: 3,
    materializationMinLiveDurationMs: 1500,
    materializationRepeatCount: 2,
    materializationRequireFinishedWithinMs: 90000,
    outputDir: "tmp/readiness",
    requireReady: false,
    skipIncrementalSemantics: true,
    skipMaterializationServer: true,
    skipOperatorUi: false,
    skipSourceMirrorReplayServer: true,
    sourceMirrorReplayMinLiveDurationMs: 4500,
    sourceMirrorReplayRepeatCount: 2,
    sourceMirrorReplayRequireFinishedWithinMs: 80000,
    sourceMirrorReplayRequiredTicks: 5,
    strict: true
  });
});

test("storage readiness quick gate builds object-store preflight artifact status paths", () => {
  assert.equal(
    objectStorePreflightOutputDir("tmp/readiness"),
    join("tmp/readiness", "object-store-real-bucket-preflight")
  );
  const outputDir = join("tmp/readiness", "object-store-real-bucket-preflight");
  assert.deepEqual(objectStorePreflightStatusArgs(outputDir), [
    "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
    "--output-dir", outputDir,
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--strict"
  ]);
  assert.deepEqual(objectStorePreflightStatusArgs(outputDir, { requireReady: true }), [
    "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
    "--output-dir", outputDir,
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--require-ready",
    "--strict"
  ]);
});

test("storage readiness quick gate builds materialization scheduler server output path", () => {
  assert.equal(
    materializationSchedulerServerOutputDir("tmp/readiness"),
    join("tmp/readiness", "materialization-scheduler-server")
  );
});

test("storage readiness quick gate builds source mirror replay server output path", () => {
  assert.equal(
    sourceMirrorReplayServerOutputDir("tmp/readiness"),
    join("tmp/readiness", "source-mirror-replay-server")
  );
});

test("storage readiness quick gate summarizes source mirror replay findings", () => {
  assert.deepEqual(
    sourceMirrorReplayFindings({
      ok: false,
      status: {
        findings: [{ code: "scheduler_final_state_not_verified" }]
      },
      repeatReplay: {
        findings: [{ code: "repeat_first_replay_not_verified" }]
      }
    }, false, false),
    [
      "source_mirror_replay_server_gate_failed",
      "source_mirror_replay_artifacts_not_verified",
      "source_mirror_replay_runtime_not_verified",
      "scheduler_final_state_not_verified",
      "repeat_first_replay_not_verified"
    ]
  );
});

test("storage readiness quick gate summarizes materialization scheduler findings", () => {
  assert.deepEqual(
    materializationSchedulerFindings({
      ok: false,
      status: {
        findings: [{ code: "scheduler_failed_ticks" }]
      },
      repeatRuntime: {
        findings: [{ code: "repeat_ticks_not_verified" }]
      }
    }, false, false),
    [
      "materialization_scheduler_server_gate_failed",
      "materialization_scheduler_artifacts_not_verified",
      "materialization_scheduler_runtime_not_verified",
      "scheduler_failed_ticks",
      "repeat_ticks_not_verified"
    ]
  );
});

test("storage readiness quick gate verifies source preflight append artifacts", () => {
  assert.equal(sourcePreflightArtifactVerified({
    latestPreflightReportMatched: true,
    statusIndexRows: 2,
    statusDistinctIndexReportPaths: 2
  }, 2), true);

  assert.equal(sourcePreflightArtifactVerified({
    latestPreflightReportMatched: false,
    statusIndexRows: 2,
    statusDistinctIndexReportPaths: 2
  }, 2), false);

  assert.equal(sourcePreflightArtifactVerified({
    latestPreflightReportMatched: true,
    statusIndexRows: 1,
    statusDistinctIndexReportPaths: 1
  }, 2), false);
});

test("storage readiness quick gate surfaces source preflight blocker findings", () => {
  assert.deepEqual(sourcePreflightFindings({
    artifactStatusVerified: true,
    readiness: {
      findings: ["repeat_source_not_ready", "repeat_source_not_ready"]
    },
    sourceFindings: ["base_url_missing", "credentials_missing"],
    sourceWarnings: ["project_scope_missing"]
  }), [
    "repeat_source_not_ready",
    "base_url_missing",
    "credentials_missing",
    "project_scope_missing"
  ]);

  assert.deepEqual(sourcePreflightFindings({
    artifactStatusVerified: false,
    readiness: {},
    sourceFindings: [],
    sourceWarnings: []
  }), ["source_preflight_artifacts_not_verified"]);
});

test("storage readiness quick gate index row captures summary and check statuses", () => {
  const row = indexRow({
    ok: true,
    requireReady: true,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    requiredCheckCoverage: {
      required: REQUIRED_QUICK_CHECK_IDS,
      present: REQUIRED_QUICK_CHECK_IDS,
      missing: []
    },
    generatedAt: "2026-06-28T00:00:00.000Z",
    summary: {
      total: 5,
      ready: 4,
      notReady: 1,
      warning: 0,
      failed: 0
    },
    checks: [
      { id: "operator-repair-ui", ok: true, status: "ready", findings: [] },
      { id: "source-mirror-external-preflight", ok: true, status: "not_ready", findings: ["base_url_missing"] },
      { id: "source-mirror-replay-server", ok: true, status: "ready", findings: [] },
      { id: "incremental-persistence-semantics", ok: true, status: "ready", findings: [] },
      { id: "materialization-scheduler-server", ok: true, status: "ready", findings: [] }
    ],
    findings: [],
    artifacts: {
      reportPath: "tmp/readiness/storage-readiness-quick-2026-06-28T00-00-00-000Z.json"
    }
  });

  assert.deepEqual(row, {
    kind: "storage_readiness_quick_index",
    generatedAt: "2026-06-28T00:00:00.000Z",
    reportPath: "tmp/readiness/storage-readiness-quick-2026-06-28T00-00-00-000Z.json",
    ok: true,
    requireReady: true,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    requiredCheckCoverage: {
      required: REQUIRED_QUICK_CHECK_IDS,
      present: REQUIRED_QUICK_CHECK_IDS,
      missing: []
    },
    summary: {
    total: 5,
    ready: 4,
    notReady: 1,
    warning: 0,
    failed: 0
    },
    findings: [],
    checks: [
      { id: "operator-repair-ui", ok: true, status: "ready", findings: [] },
      { id: "source-mirror-external-preflight", ok: true, status: "not_ready", findings: ["base_url_missing"] },
      { id: "source-mirror-replay-server", ok: true, status: "ready", findings: [] },
      { id: "incremental-persistence-semantics", ok: true, status: "ready", findings: [] },
      { id: "materialization-scheduler-server", ok: true, status: "ready", findings: [] }
    ]
  });
});
