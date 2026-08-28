import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { testInternals } from "./check_storage_readiness_quick_repeat_status.mjs";

const execFileAsync = promisify(execFile);
const { coreContract, parseArgs } = testInternals;

test("storage readiness quick repeat status parses artifact and child artifact thresholds", () => {
  assert.deepEqual(parseArgs([
    "--min-index-rows", "2",
    "--min-distinct-index-report-paths", "2",
    "--min-child-quick-index-rows", "3",
    "--min-child-quick-distinct-index-report-paths", "3",
    "--require-min-duration-ms", "1000",
    "--require-no-findings"
  ]), {
    minChildQuickDistinctIndexReportPaths: 3,
    minChildQuickIndexRows: 3,
    minDistinctIndexReportPaths: 2,
    minIndexRows: 2,
    outputDir: "artifacts/storage-readiness-quick",
    requireArtifactIndex: true,
    requireChildQuickArtifacts: true,
    requireMinDurationMs: 1000,
    requireNoFindings: true,
    requireReady: false,
    requiredChildQuickChecks: [],
    strict: false
  });

  assert.equal(parseArgs(["--require-ready"]).requireArtifactIndex, true);
  assert.deepEqual(parseArgs([
    "--require-child-quick-check", "source",
    "--require-child-quick-check", "object"
  ]).requiredChildQuickChecks, ["source", "object"]);
});

test("storage readiness quick repeat status accepts verified outer and child artifacts", async () => {
  const outputDir = await writeFixture({});

  const { stdout } = await execFileAsync(process.execPath, [
    "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--require-child-quick-artifacts",
    "--min-child-quick-index-rows", "2",
    "--min-child-quick-distinct-index-report-paths", "2",
    "--require-min-duration-ms", "500",
    "--require-no-findings"
  ]);
  const result = JSON.parse(stdout);

  assert.equal(result.ok, true);
  assert.equal(result.summary.repeat.repeatCount, 2);
  assert.equal(result.summary.repeat.durationMs, 1500);
  assert.deepEqual(result.summary.repeat.requiredQuickCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.childQuickRequiredCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.childQuickRequiredCheckCoverage, requiredCheckCoverage());
  assert.deepEqual(result.summary.childQuickChecks, childQuickChecks());
  assert.equal(result.summary.childQuickArtifacts.verified, true);
  assert.equal(result.summary.artifacts.verified, true);
  assert.deepEqual(result.findings, []);
});

test("storage readiness quick repeat status rejects duration and child artifact gaps", async () => {
  const outputDir = await writeFixture({
    durationMs: 400,
    childRows: 1,
    childDistinct: 1
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--min-child-quick-index-rows", "2",
      "--min-child-quick-distinct-index-report-paths", "2",
      "--require-min-duration-ms", "500"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "duration_below_minimum"), true);
      assert.equal(result.findings.some((finding) => finding.code === "child_quick_artifacts_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick repeat status rejects missing required child quick checks", async () => {
  const outputDir = await writeFixture({
    requiredCheckIds: ["source-mirror-external-preflight"]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-child-quick-check", "source-mirror-external-preflight",
      "--require-child-quick-check", "incremental-persistence-semantics"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) =>
        finding.code === "required_child_quick_check_missing" &&
        finding.message.includes("incremental-persistence-semantics")
      ), true);
      return true;
    }
  );
});

test("storage readiness quick repeat status rejects child quick required-check drift", async () => {
  const outputDir = await writeFixture({
    childRequiredCheckIds: [
      "source-mirror-external-preflight",
      "object-store-real-bucket-preflight"
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "required_child_quick_check_mismatch"), true);
      return true;
    }
  );
});

test("storage readiness quick repeat status rejects child quick required coverage drift", async () => {
  const outputDir = await writeFixture({
    childRequiredCoverage: {
      required: requiredQuickCheckIds(),
      present: [
        "source-mirror-external-preflight",
        "source-mirror-replay-server",
        "object-store-real-bucket-preflight",
        "materialization-scheduler-server"
      ],
      missing: ["incremental-persistence-semantics"]
    }
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "required_child_quick_coverage_missing"), true);
      return true;
    }
  );
});

test("storage readiness quick repeat status rejects stale repeat index tail", async () => {
  const outputDir = await writeFixture({ staleIndexTail: true });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "1"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "artifact_index_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick repeat status rejects observation artifacts when ready mode is required", async () => {
  const outputDir = await writeFixture({});

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-ready"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "readiness_mode_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness quick repeat core contract ignores volatile artifact paths", async () => {
  const outputDir = await writeFixture({});
  const latest = JSON.parse(await readFile(join(outputDir, "quick-repeat-latest.json"), "utf8"));
  const shifted = {
    ...latest,
    artifacts: {
      outputDir: "somewhere-else",
      reportPath: "somewhere-else/report.json",
      latestPath: "somewhere-else/latest.json",
      indexPath: "somewhere-else/index.jsonl"
    }
  };

  assert.deepEqual(coreContract(latest), coreContract(shifted));
});

async function writeFixture({
  durationMs = 1500,
  childRows = 2,
  childDistinct = 2,
  childRequiredCheckIds = requiredQuickCheckIds(),
  childRequiredCoverage = requiredCheckCoverage(childRequiredCheckIds),
  requireReady = false,
  requiredCheckIds = requiredQuickCheckIds(),
  staleIndexTail = false
}) {
  const outputDir = await mkdtemp(join(tmpdir(), "foundry-storage-readiness-quick-repeat-status-"));
  const generatedAt = "2026-06-28T00:00:00.000Z";
  const reportPath = join(outputDir, "storage-readiness-quick-repeat-2026-06-28T00-00-00-000Z.json");
  const latestPath = join(outputDir, "quick-repeat-latest.json");
  const indexPath = join(outputDir, "quick-repeat-index.jsonl");
  const report = {
    ok: true,
    kind: "storage_readiness_quick_repeat_gate",
    generatedAt,
    startedAt: "2026-06-27T23:59:58.500Z",
    finishedAt: "2026-06-28T00:00:00.000Z",
    durationMs,
    repeatCount: 2,
    intervalMs: 500,
    requireMinDurationMs: 500,
    requiredQuickCheckIds: requiredCheckIds,
    outputDir,
    strict: true,
    requireReady,
    runs: [
      run(1),
      run(2)
    ],
    repeatArtifacts: {
      statusIndexRows: childRows,
      statusDistinctIndexReportPaths: childDistinct,
      latestIndexReportPath: join(outputDir, "storage-readiness-quick-2026-06-28T00-00-00-000Z.json"),
      verified: true
    },
    status: {
      ok: true,
      summary: {
        quick: {
          requiredQuickCheckIds: childRequiredCheckIds,
          requiredCheckCoverage: childRequiredCoverage
        },
        checks: childQuickChecks()
      }
    },
    findings: [],
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath
    }
  };
  const indexRows = [
    JSON.stringify(indexRow(report)),
    ...(staleIndexTail ? [JSON.stringify({
      ...indexRow(report),
      reportPath: join(outputDir, "storage-readiness-quick-repeat-stale.json")
    })] : [])
  ].join("\n");

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(indexPath, `${indexRows}\n`);
  return outputDir;
}

function indexRow(report) {
  return {
    kind: "storage_readiness_quick_repeat_index",
    generatedAt: report.generatedAt,
    reportPath: report.artifacts.reportPath,
    ok: report.ok,
    repeatCount: report.repeatCount,
    durationMs: report.durationMs,
    intervalMs: report.intervalMs,
    requireMinDurationMs: report.requireMinDurationMs,
    requireReady: report.requireReady,
    requiredQuickCheckIds: report.requiredQuickCheckIds,
    statusIndexRows: report.repeatArtifacts.statusIndexRows,
    statusDistinctIndexReportPaths: report.repeatArtifacts.statusDistinctIndexReportPaths,
    findings: report.findings
  };
}

function requiredQuickCheckIds() {
  return [
    "source-mirror-external-preflight",
    "source-mirror-replay-server",
    "incremental-persistence-semantics",
    "object-store-real-bucket-preflight",
    "materialization-scheduler-server"
  ];
}

function requiredCheckCoverage(required = requiredQuickCheckIds()) {
  return {
    required,
    present: required,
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

function run(runNumber) {
  return {
    runNumber,
    ok: true,
    exitCode: 0,
    generatedAt: "2026-06-28T00:00:00.000Z",
    summary: {
      total: 2,
      ready: 0,
      notReady: 2,
      warning: 0,
      failed: 0
    },
    artifactReportPath: `storage-readiness-quick-run-${runNumber}.json`
  };
}
