import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { testInternals } from "./check_storage_readiness_monitor_status.mjs";

const execFileAsync = promisify(execFile);
const { coreContract, parseArgs } = testInternals;

test("storage readiness monitor status parses monitor thresholds", () => {
  assert.deepEqual(parseArgs([
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--min-repeat-index-rows", "1",
    "--min-repeat-distinct-index-report-paths", "1",
    "--min-child-quick-index-rows", "2",
    "--min-child-quick-distinct-index-report-paths", "2",
    "--require-min-duration-ms", "250",
    "--strict"
  ]), {
    minChildQuickDistinctIndexReportPaths: 2,
    minChildQuickIndexRows: 2,
    minDistinctIndexReportPaths: 1,
    minIndexRows: 1,
    minRepeatDistinctIndexReportPaths: 1,
    minRepeatIndexRows: 1,
    outputDir: "artifacts/storage-readiness-quick",
    requireArtifactIndex: true,
    requireMinDurationMs: 250,
    requireReady: false,
    requiredChildQuickChecks: [],
    strict: true
  });

  assert.equal(parseArgs(["--require-ready"]).requireArtifactIndex, true);
  assert.deepEqual(parseArgs([
    "--require-child-quick-check", "source",
    "--require-child-quick-check", "object"
  ]).requiredChildQuickChecks, ["source", "object"]);
});

test("storage readiness monitor status accepts verified monitor artifacts", async () => {
  const outputDir = await writeFixture({});

  const { stdout } = await execFileAsync(process.execPath, [
    "tools/storage/check_storage_readiness_monitor_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    "--min-repeat-index-rows", "1",
    "--min-repeat-distinct-index-report-paths", "1",
    "--min-child-quick-index-rows", "2",
    "--min-child-quick-distinct-index-report-paths", "2",
    "--require-min-duration-ms", "250"
  ]);
  const result = JSON.parse(stdout);

  assert.equal(result.ok, true);
  assert.equal(result.summary.monitor.ok, true);
  assert.deepEqual(result.summary.repeat.requiredQuickCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.repeat.childQuickRequiredCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.repeat.childQuickRequiredCheckCoverage, requiredCheckCoverage());
  assert.deepEqual(result.summary.status.requiredQuickCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.status.childQuickRequiredCheckIds, requiredQuickCheckIds());
  assert.deepEqual(result.summary.status.childQuickRequiredCheckCoverage, requiredCheckCoverage());
  assert.deepEqual(result.summary.repeat.childQuickChecks, childQuickChecks());
  assert.deepEqual(result.summary.status.childQuickChecks, childQuickChecks());
  assert.equal(result.summary.repeat.childQuickIndexRows, 2);
  assert.equal(result.summary.status.artifactIndexRows, 1);
  assert.equal(result.summary.artifacts.verified, true);
  assert.deepEqual(result.findings, []);
});

test("storage readiness monitor status rejects required child quick check drift", async () => {
  const outputDir = await writeFixture({
    repeatRequiredCheckIds: ["source-mirror-external-preflight"],
    statusRequiredCheckIds: requiredQuickCheckIds()
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_monitor_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--require-child-quick-check", "source-mirror-external-preflight",
      "--require-child-quick-check", "incremental-persistence-semantics"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "required_child_quick_check_mismatch"), true);
      assert.equal(result.findings.some((finding) => finding.code === "required_child_quick_check_missing"), true);
      return true;
    }
  );
});

test("storage readiness monitor status rejects child quick required-check drift", async () => {
  const outputDir = await writeFixture({
    repeatChildRequiredCheckIds: requiredQuickCheckIds(),
    statusChildRequiredCheckIds: [
      "source-mirror-external-preflight",
      "object-store-real-bucket-preflight"
    ]
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_monitor_status.mjs",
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

test("storage readiness monitor status rejects child quick required coverage drift", async () => {
  const outputDir = await writeFixture({
    repeatChildRequiredCoverage: {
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
      "tools/storage/check_storage_readiness_monitor_status.mjs",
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

test("storage readiness monitor status rejects stale monitor index tail", async () => {
  const outputDir = await writeFixture({ staleIndexTail: true });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_monitor_status.mjs",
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

test("storage readiness monitor status rejects threshold gaps", async () => {
  const outputDir = await writeFixture({
    repeatDurationMs: 100,
    childRows: 1,
    repeatIndexRows: 0
  });

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_monitor_status.mjs",
      "--output-dir", outputDir,
      "--strict",
      "--min-repeat-index-rows", "1",
      "--min-child-quick-index-rows", "2",
      "--require-min-duration-ms", "250"
    ]),
    (error) => {
      const result = JSON.parse(error.stdout);
      assert.equal(result.ok, false);
      assert.equal(result.findings.some((finding) => finding.code === "duration_below_minimum"), true);
      assert.equal(result.findings.some((finding) => finding.code === "child_quick_artifacts_not_verified"), true);
      assert.equal(result.findings.some((finding) => finding.code === "repeat_artifacts_not_verified"), true);
      return true;
    }
  );
});

test("storage readiness monitor status rejects observation artifacts when ready mode is required", async () => {
  const outputDir = await writeFixture({});

  await assert.rejects(
    execFileAsync(process.execPath, [
      "tools/storage/check_storage_readiness_monitor_status.mjs",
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

test("storage readiness monitor core contract ignores volatile artifact paths", async () => {
  const outputDir = await writeFixture({});
  const latest = JSON.parse(await readFile(join(outputDir, "monitor-latest.json"), "utf8"));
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
  requireReady = false,
  staleIndexTail = false,
  repeatDurationMs = 1200,
  childRows = 2,
  repeatIndexRows = 1,
  repeatRequiredCheckIds = requiredQuickCheckIds(),
  repeatChildRequiredCheckIds = requiredQuickCheckIds(),
  repeatChildRequiredCoverage = requiredCheckCoverage(repeatChildRequiredCheckIds),
  statusRequiredCheckIds = requiredQuickCheckIds(),
  statusChildRequiredCheckIds = requiredQuickCheckIds(),
  statusChildRequiredCoverage = requiredCheckCoverage(statusChildRequiredCheckIds)
}) {
  const outputDir = await mkdtemp(join(tmpdir(), "foundry-storage-readiness-monitor-status-"));
  const generatedAt = "2026-06-28T00:00:00.000Z";
  const reportPath = join(outputDir, "storage-readiness-monitor-2026-06-28T00-00-00-000Z.json");
  const latestPath = join(outputDir, "monitor-latest.json");
  const indexPath = join(outputDir, "monitor-index.jsonl");
  const report = {
    ok: true,
    kind: "storage_readiness_monitor_gate",
    generatedAt,
    outputDir,
    strict: true,
    repeatCount: 2,
    intervalMs: 250,
    requireMinDurationMs: 250,
    requireReady,
    repeat: {
      ok: true,
      exitCode: 0,
      durationMs: repeatDurationMs,
      repeatCount: 2,
      requiredQuickCheckIds: repeatRequiredCheckIds,
      childQuickRequiredCheckIds: repeatChildRequiredCheckIds,
      childQuickRequiredCheckCoverage: repeatChildRequiredCoverage,
      childQuickChecks: childQuickChecks(),
      findings: [],
      artifacts: {
        reportPath: join(outputDir, "storage-readiness-quick-repeat-2026-06-28T00-00-00-000Z.json"),
        latestPath: join(outputDir, "quick-repeat-latest.json"),
        indexPath: join(outputDir, "quick-repeat-index.jsonl")
      },
      childQuickArtifacts: {
        verified: true,
        statusIndexRows: childRows,
        statusDistinctIndexReportPaths: childRows
      }
    },
    status: {
      ok: true,
      exitCode: 0,
      findings: [],
      artifacts: {
        verified: true,
        indexRows: repeatIndexRows,
        distinctIndexReportPaths: repeatIndexRows
      },
      childQuickArtifacts: {
        verified: true,
        statusIndexRows: childRows,
        statusDistinctIndexReportPaths: childRows
      },
      repeat: {
        requiredQuickCheckIds: statusRequiredCheckIds,
        childQuickRequiredCheckIds: statusChildRequiredCheckIds,
        childQuickRequiredCheckCoverage: statusChildRequiredCoverage
      },
      childQuickChecks: childQuickChecks()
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
      reportPath: join(outputDir, "storage-readiness-monitor-stale.json")
    })] : [])
  ].join("\n");

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(indexPath, `${indexRows}\n`);
  return outputDir;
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

function indexRow(report) {
  return {
    kind: "storage_readiness_monitor_index",
    generatedAt: report.generatedAt,
    reportPath: report.artifacts.reportPath,
    ok: report.ok,
    repeatCount: report.repeatCount,
    intervalMs: report.intervalMs,
    requireMinDurationMs: report.requireMinDurationMs,
    requireReady: report.requireReady,
    repeatDurationMs: report.repeat.durationMs,
    repeatRequiredQuickCheckIds: report.repeat.requiredQuickCheckIds,
    repeatChildQuickRequiredCheckIds: report.repeat.childQuickRequiredCheckIds,
    repeatChildQuickRequiredCheckCoverage: report.repeat.childQuickRequiredCheckCoverage,
    repeatChildQuickIndexRows: report.repeat.childQuickArtifacts.statusIndexRows,
    repeatChildQuickDistinctIndexReportPaths: report.repeat.childQuickArtifacts.statusDistinctIndexReportPaths,
    statusArtifactIndexRows: report.status.artifacts.indexRows,
    statusArtifactDistinctIndexReportPaths: report.status.artifacts.distinctIndexReportPaths,
    statusRequiredQuickCheckIds: report.status.repeat.requiredQuickCheckIds,
    statusChildQuickRequiredCheckIds: report.status.repeat.childQuickRequiredCheckIds,
    statusChildQuickRequiredCheckCoverage: report.status.repeat.childQuickRequiredCheckCoverage,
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
