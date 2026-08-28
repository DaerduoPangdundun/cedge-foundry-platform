import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildQueryPlanEvidenceCommandPlan,
  defaultQueryPlanEvidenceOptions,
  parseJsonOutput,
  parseQueryPlanEvidenceArgs,
  queryPlanEvidenceArtifactPaths,
  queryPlanEvidenceSeriesArtifactPaths,
  readPreviousQueryPlanEvidence,
  runQueryPlanEvidenceSeries,
  summarizeQueryPlanEvidenceSeries,
  summarizeQueryPlanEvidenceRun,
  writeQueryPlanEvidenceArtifacts,
  writeQueryPlanEvidenceSeriesArtifacts
} from "./run_foundry_platform_db_query_plan_evidence.mjs";

test("parseQueryPlanEvidenceArgs defaults to read-only status evidence", () => {
  const options = parseQueryPlanEvidenceArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.includeProbe, false);
  assert.equal(options.executeProbe, false);
  assert.equal(options.includeProductionReviewProbe, undefined);
  assert.equal(options.requiredProductionSizedQueries, defaultQueryPlanEvidenceOptions.requiredProductionSizedQueries);
  assert.equal(options.writeArtifacts, true);
  assert.equal(options.outputDir, defaultQueryPlanEvidenceOptions.outputDir);
  assert.equal(options.probeRows, defaultQueryPlanEvidenceOptions.probeRows);
  assert.equal(options.minActualRows, defaultQueryPlanEvidenceOptions.minActualRows);
  assert.equal(options.commandTimeoutMs, defaultQueryPlanEvidenceOptions.commandTimeoutMs);
  assert.equal(options.maxCommandOutputBytes, defaultQueryPlanEvidenceOptions.maxCommandOutputBytes);
  assert.equal(options.iterations, defaultQueryPlanEvidenceOptions.iterations);
  assert.equal(options.intervalMs, defaultQueryPlanEvidenceOptions.intervalMs);
  assert.equal(options.resumeStartedAt, undefined);
});

test("parseQueryPlanEvidenceArgs accepts explicit probe and artifact options", () => {
  const options = parseQueryPlanEvidenceArgs([
    "--strict",
    "--include-probe",
    "--yes",
    "--allow-seqscan",
    "--no-write",
    "--output-dir",
    "artifacts/custom-query-plan-evidence",
    "--probe-rows",
    "5000",
    "--min-actual-rows",
    "25",
    "--require-production-sized-queries",
    "3",
    "--command-timeout-ms",
    "120000",
    "--max-command-output-bytes",
    "4194304",
    "--iterations",
    "3",
    "--interval-ms",
    "250",
    "--resume-started-at",
    "2026-06-20T00:00:00.000Z"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.includeProbe, true);
  assert.equal(options.executeProbe, true);
  assert.equal(options.includeProductionReviewProbe, true);
  assert.equal(options.requiredProductionSizedQueries, 3);
  assert.equal(options.allowSeqscan, true);
  assert.equal(options.writeArtifacts, false);
  assert.equal(options.outputDir, "artifacts/custom-query-plan-evidence");
  assert.equal(options.probeRows, 5000);
  assert.equal(options.commandTimeoutMs, 120_000);
  assert.equal(options.maxCommandOutputBytes, 4_194_304);
  assert.equal(options.minActualRows, 25);
  assert.equal(options.iterations, 3);
  assert.equal(options.intervalMs, 250);
  assert.equal(options.resumeStartedAt, "2026-06-20T00:00:00.000Z");
});

test("buildQueryPlanEvidenceCommandPlan runs status only by default", () => {
  const plan = buildQueryPlanEvidenceCommandPlan(parseQueryPlanEvidenceArgs([]));

  assert.deepEqual(plan.map((command) => command.id), ["status"]);
  assert.deepEqual(plan[0].args, ["run", "db:query-plans:status"]);
});

test("buildQueryPlanEvidenceCommandPlan wires rollback-scoped probe and production-review proof only when requested", () => {
  const plan = buildQueryPlanEvidenceCommandPlan(parseQueryPlanEvidenceArgs([
    "--include-probe",
    "--yes",
    "--strict",
    "--probe-rows",
    "10000",
    "--min-actual-rows",
    "10",
    "--require-production-sized-queries",
    "2"
  ]));

  assert.deepEqual(plan.map((command) => command.id), ["status", "probe"]);
  assert.deepEqual(plan[0].args, ["run", "db:query-plans:status", "--", "--strict"]);
  assert.deepEqual(plan[1].args, [
    "run",
    "db:query-plans:probe",
    "--",
    "--yes",
    "--rows",
    "10000",
    "--min-actual-rows",
    "10",
    "--strict",
    "--include-production-review",
    "--production-min-rows",
    "10000",
    "--require-production-sized-queries",
    "2"
  ]);
});

test("buildQueryPlanEvidenceCommandPlan can skip production-review proof for isolated probe diagnostics", () => {
  const plan = buildQueryPlanEvidenceCommandPlan(parseQueryPlanEvidenceArgs([
    "--include-probe",
    "--yes",
    "--skip-production-review-probe",
    "--probe-rows",
    "5000"
  ]));

  assert.deepEqual(plan.map((command) => command.id), ["status", "probe"]);
  assert.equal(plan[1].args.includes("--include-production-review"), false);
  assert.deepEqual(plan[1].args, [
    "run",
    "db:query-plans:probe",
    "--",
    "--yes",
    "--rows",
    "5000",
    "--min-actual-rows",
    "10"
  ]);
});

test("buildQueryPlanEvidenceCommandPlan keeps strict off non-executing probe dry-runs", () => {
  const plan = buildQueryPlanEvidenceCommandPlan(parseQueryPlanEvidenceArgs([
    "--include-probe",
    "--strict"
  ]));

  assert.deepEqual(plan.map((command) => command.id), ["status", "probe"]);
  assert.deepEqual(plan[0].args, ["run", "db:query-plans:status", "--", "--strict"]);
  assert.equal(plan[1].args.includes("--yes"), false);
  assert.equal(plan[1].args.includes("--strict"), false);
  assert.equal(plan[1].args.includes("--include-production-review"), true);
});

test("parseJsonOutput ignores npm preface lines", () => {
  const parsed = parseJsonOutput([
    "> foundry-platform-app@0.1.0 db:query-plans:status",
    "> node tools/database/check_foundry_platform_db_query_plans.mjs",
    "",
    "{\"status\":\"ok\",\"summary\":{\"status\":\"ok\",\"checkedQueries\":37}}"
  ].join("\n"));

  assert.equal(parsed.status, "ok");
  assert.equal(parsed.summary.checkedQueries, 37);
});

test("summarizeQueryPlanEvidenceRun reports previous-evidence regressions", () => {
  const summary = summarizeQueryPlanEvidenceRun({
    commands: [{ id: "status" }, { id: "probe" }],
    results: [
      {
        id: "status",
        exitCode: 0,
        status: "ok",
        summary: {
          checkedQueries: 36,
          attentionQueries: 1
        }
      },
      {
        id: "probe",
        exitCode: 0,
        status: "ok",
        summary: {
          checkedQueries: 37,
          attentionQueries: 0,
          residualRows: 0,
          productionReviewStatus: "ok",
          productionReviewProductionSizedQueries: 36,
          productionReviewRequiredProductionSizedQueries: 1,
          productionReviewCoverageSatisfied: true
        }
      }
    ]
  }, {
    artifacts: {
      reportPath: "previous.json"
    },
    summary: {
      statusCheckedQueries: 37,
      statusAttentionQueries: 0,
      probeStatus: "ok",
      probeCheckedQueries: 37,
      probeAttentionQueries: 0
    }
  });

  assert.equal(summary.status, "attention");
  assert.equal(summary.statusCheckedQueries, 36);
  assert.equal(summary.statusAttentionQueries, 1);
  assert.equal(summary.probeStatus, "ok");
  assert.equal(summary.probeProductionReviewStatus, "ok");
  assert.equal(summary.probeProductionReviewProductionSizedQueries, 36);
  assert.equal(summary.probeProductionReviewRequiredProductionSizedQueries, 1);
  assert.equal(summary.probeProductionReviewCoverageSatisfied, true);
  assert.equal(summary.comparison.previousReportPath, "previous.json");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "query_plan_status_check_count_regressed",
    "query_plan_status_attention_regressed"
  ]);
});

test("summarizeQueryPlanEvidenceRun does not compare planned probe dry-runs with executed probe history", () => {
  const summary = summarizeQueryPlanEvidenceRun({
    commands: [{ id: "status" }, { id: "probe" }],
    results: [
      {
        id: "status",
        exitCode: 0,
        status: "ok",
        summary: {
          checkedQueries: 37,
          attentionQueries: 0
        }
      },
      {
        id: "probe",
        exitCode: 0,
        status: "planned",
        summary: {
          mode: "dry-run"
        }
      }
    ]
  }, {
    artifacts: {
      reportPath: "previous.json"
    },
    summary: {
      statusCheckedQueries: 37,
      statusAttentionQueries: 0,
      probeStatus: "ok",
      probeCheckedQueries: 37,
      probeAttentionQueries: 0
    }
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.probeStatus, "planned");
  assert.equal(summary.comparison.probeCheckedQueryDelta, undefined);
  assert.deepEqual(summary.findings, []);
});

test("writeQueryPlanEvidenceArtifacts writes report, latest pointer, and JSONL index", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-query-plan-evidence-"));
  try {
    const report = {
      checkedAt: "2026-06-20T00:00:00.000Z",
      strict: false,
      includeProbe: true,
      executeProbe: true,
      allowSeqscan: false,
      writeArtifacts: true,
      outputDir: dir,
      commandPlan: [],
      results: [],
      summary: {
        status: "ok",
        queryPlanStatus: "ok",
        statusCheckedQueries: 37,
        statusAttentionQueries: 0,
        probeStatus: "ok",
        probeCheckedQueries: 37,
        probeAttentionQueries: 0,
        probeResidualRows: 0,
        probeProductionReviewStatus: "ok",
        probeProductionReviewProductionSizedQueries: 36,
        probeProductionReviewRequiredProductionSizedQueries: 1,
        probeProductionReviewCoverageSatisfied: true,
        findings: []
      }
    };
    const written = await writeQueryPlanEvidenceArtifacts(report, { outputDir: dir });
    const paths = queryPlanEvidenceArtifactPaths(dir, report.checkedAt);
    const previous = await readPreviousQueryPlanEvidence(dir);
    const reportJson = JSON.parse(await readFile(paths.reportPath, "utf8"));
    const latestJson = JSON.parse(await readFile(paths.latestPath, "utf8"));
    const indexRows = (await readFile(paths.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));

    assert.equal(written.artifacts.reportPath, paths.reportPath);
    assert.equal(paths.indexPath.endsWith("index.jsonl"), true);
    assert.equal(reportJson.summary.status, "ok");
    assert.equal(latestJson.checkedAt, report.checkedAt);
    assert.equal(previous.summary.status, "ok");
    assert.equal(indexRows.length, 1);
    assert.equal(indexRows[0].statusCheckedQueries, 37);
    assert.equal(indexRows[0].probeStatus, "ok");
    assert.equal(indexRows[0].probeProductionReviewProductionSizedQueries, 36);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("summarizeQueryPlanEvidenceSeries reports non-ok snapshots and changing coverage", () => {
  const summary = summarizeQueryPlanEvidenceSeries([
    {
      iteration: 1,
      status: "ok",
      statusCheckedQueries: 37,
      statusAttentionQueries: 0,
      probeStatus: "ok",
      probeCheckedQueries: 37,
      probeAttentionQueries: 0,
      probeResidualRows: 0,
      probeProductionReviewStatus: "ok",
      probeProductionReviewProductionSizedQueries: 36,
      probeProductionReviewRequiredProductionSizedQueries: 1,
      probeProductionReviewCoverageSatisfied: true
    },
    {
      iteration: 2,
      status: "attention",
      statusCheckedQueries: 36,
      statusAttentionQueries: 1,
      probeStatus: "ok",
      probeCheckedQueries: 37,
      probeAttentionQueries: 0,
      probeResidualRows: 0,
      probeProductionReviewStatus: "ok",
      probeProductionReviewProductionSizedQueries: 36,
      probeProductionReviewRequiredProductionSizedQueries: 1,
      probeProductionReviewCoverageSatisfied: true
    }
  ]);

  assert.equal(summary.status, "attention");
  assert.equal(summary.iterations, 2);
  assert.equal(summary.okSnapshots, 1);
  assert.equal(summary.attentionSnapshots, 1);
  assert.equal(summary.statusCheckedQueriesMin, 36);
  assert.equal(summary.statusCheckedQueriesMax, 37);
  assert.equal(summary.statusAttentionQueriesMax, 1);
  assert.equal(summary.probeProductionReviewSnapshots, 2);
  assert.equal(summary.probeProductionReviewProductionSizedQueriesMin, 36);
  assert.equal(summary.probeProductionReviewProductionSizedQueriesMax, 36);
  assert.equal(summary.probeProductionReviewRequiredProductionSizedQueries, 1);
  assert.equal(summary.probeProductionReviewCoverageSatisfied, true);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "query_plan_evidence_series_snapshot_not_ok",
    "query_plan_evidence_series_status_check_count_changed",
    "query_plan_evidence_series_status_attention_present"
  ]);
});

test("writeQueryPlanEvidenceSeriesArtifacts writes report, latest pointer, and JSONL index", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-query-plan-evidence-series-"));
  try {
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:00:01.000Z",
      strict: true,
      includeProbe: true,
      executeProbe: true,
      allowSeqscan: false,
      writeArtifacts: true,
      outputDir: dir,
      iterations: 2,
      intervalMs: 0,
      snapshots: [
        {
          iteration: 1,
          checkedAt: "2026-06-20T00:00:00.000Z",
          status: "ok",
          statusCheckedQueries: 37,
          statusAttentionQueries: 0,
          probeStatus: "ok",
          probeCheckedQueries: 37,
          probeAttentionQueries: 0,
          probeResidualRows: 0,
          probeProductionReviewStatus: "ok",
          probeProductionReviewProductionSizedQueries: 36,
          probeProductionReviewRequiredProductionSizedQueries: 1,
          probeProductionReviewCoverageSatisfied: true
        },
        {
          iteration: 2,
          checkedAt: "2026-06-20T00:00:01.000Z",
          status: "ok",
          statusCheckedQueries: 37,
          statusAttentionQueries: 0,
          probeStatus: "ok",
          probeCheckedQueries: 37,
          probeAttentionQueries: 0,
          probeResidualRows: 0,
          probeProductionReviewStatus: "ok",
          probeProductionReviewProductionSizedQueries: 36,
          probeProductionReviewRequiredProductionSizedQueries: 1,
          probeProductionReviewCoverageSatisfied: true
        }
      ],
      summary: {
        status: "ok",
        iterations: 2,
        okSnapshots: 2,
        attentionSnapshots: 0,
        criticalSnapshots: 0,
        statusCheckedQueriesMin: 37,
        statusCheckedQueriesMax: 37,
        statusAttentionQueriesMax: 0,
        probeSnapshots: 2,
        probeCheckedQueriesMin: 37,
        probeCheckedQueriesMax: 37,
        probeAttentionQueriesMax: 0,
        probeResidualRowsMax: 0,
        probeProductionReviewSnapshots: 2,
        probeProductionReviewProductionSizedQueriesMin: 36,
        probeProductionReviewProductionSizedQueriesMax: 36,
        probeProductionReviewRequiredProductionSizedQueries: 1,
        probeProductionReviewCoverageSatisfied: true,
        findings: []
      }
    };
    const written = await writeQueryPlanEvidenceSeriesArtifacts(report, { outputDir: dir });
    const paths = queryPlanEvidenceSeriesArtifactPaths(dir, report.startedAt);
    const reportJson = JSON.parse(await readFile(paths.reportPath, "utf8"));
    const latestJson = JSON.parse(await readFile(paths.latestPath, "utf8"));
    const indexRows = (await readFile(paths.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));

    assert.equal(written.artifacts.reportPath, paths.reportPath);
    assert.equal(paths.indexPath.endsWith("series-index.jsonl"), true);
    assert.equal(reportJson.summary.status, "ok");
    assert.equal(latestJson.startedAt, report.startedAt);
    assert.equal(indexRows.length, 1);
    assert.equal(indexRows[0].iterations, 2);
    assert.equal(indexRows[0].probeSnapshots, 2);
    assert.equal(indexRows[0].probeProductionReviewSnapshots, 2);
    assert.equal(indexRows[0].probeProductionReviewProductionSizedQueriesMin, 36);
    assert.equal(indexRows[0].statusCheckedQueriesMin, 37);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function okQueryPlanEvidenceSnapshot(checkedAt = "2026-06-20T00:00:00.000Z") {
  return {
    checkedAt,
    strict: true,
    includeProbe: true,
    executeProbe: true,
    allowSeqscan: false,
    writeArtifacts: true,
    outputDir: "unused",
    commandPlan: [],
    results: [],
    summary: {
      status: "ok",
      queryPlanStatus: "ok",
      statusCheckedQueries: 37,
      statusAttentionQueries: 0,
      probeStatus: "ok",
      probeCheckedQueries: 37,
      probeAttentionQueries: 0,
      probeResidualRows: 0,
      probeProductionReviewStatus: "ok",
      probeProductionReviewProductionSizedQueries: 36,
      probeProductionReviewRequiredProductionSizedQueries: 1,
      probeProductionReviewCoverageSatisfied: true,
      findings: []
    }
  };
}

test("strict query-plan evidence series aborts immediately after the first non-ok snapshot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-query-plan-evidence-series-fail-fast-"));
  try {
    let calls = 0;
    const report = await runQueryPlanEvidenceSeries({
      ...parseQueryPlanEvidenceArgs([
        "--strict",
        "--include-probe",
        "--yes",
        "--iterations",
        "3",
        "--interval-ms",
        "0",
        "--output-dir",
        dir
      ]),
      runSnapshot: async (snapshotOptions) => {
        calls += 1;
        const snapshot = okQueryPlanEvidenceSnapshot(snapshotOptions.checkedAt);
        snapshot.summary.status = "attention";
        snapshot.summary.queryPlanStatus = "attention";
        return snapshot;
      }
    });
    const paths = queryPlanEvidenceSeriesArtifactPaths(dir, report.startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(calls, 1);
    assert.equal(report.snapshots.length, 1);
    assert.equal(report.abortedAtIteration, 1);
    assert.notEqual(report.summary.status, "ok");
    assert.deepEqual(progressRows.map((row) => row.event), [
      "series_started",
      "snapshot_started",
      "snapshot_completed",
      "series_aborted",
      "series_completed"
    ]);
    assert.equal(progressRows.find((row) => row.event === "series_aborted")?.reason, "strict_snapshot_not_ok");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runQueryPlanEvidenceSeries resumes successful completed snapshots from progress JSONL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-query-plan-evidence-series-resume-"));
  try {
    const startedAt = "2026-06-20T03:00:00.000Z";
    const options = parseQueryPlanEvidenceArgs([
      "--strict",
      "--include-probe",
      "--yes",
      "--iterations",
      "3",
      "--interval-ms",
      "0",
      "--output-dir",
      dir
    ]);
    let firstRunCalls = 0;
    await assert.rejects(
      () => runQueryPlanEvidenceSeries({
        ...options,
        startedAt,
        runSnapshot: async (snapshotOptions) => {
          firstRunCalls += 1;
          if (firstRunCalls > 1) {
            throw new Error("simulated query-plan evidence interruption");
          }
          return okQueryPlanEvidenceSnapshot(snapshotOptions.checkedAt);
        }
      }),
      /simulated query-plan evidence interruption/
    );

    let resumedCalls = 0;
    const report = await runQueryPlanEvidenceSeries({
      ...options,
      resumeStartedAt: startedAt,
      runSnapshot: async (snapshotOptions) => {
        resumedCalls += 1;
        return okQueryPlanEvidenceSnapshot(snapshotOptions.checkedAt);
      }
    });
    const paths = queryPlanEvidenceSeriesArtifactPaths(dir, startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(report.startedAt, startedAt);
    assert.equal(report.summary.status, "ok");
    assert.equal(report.summary.iterations, 3);
    assert.equal(firstRunCalls, 2);
    assert.equal(resumedCalls, 2);
    assert.equal(report.snapshots[0].iteration, 1);
    assert.equal(report.snapshots[0].resumed, true);
    assert.deepEqual(progressRows.map((row) => row.event), [
      "series_started",
      "snapshot_started",
      "snapshot_completed",
      "snapshot_started",
      "series_resumed",
      "snapshot_reused",
      "snapshot_started",
      "snapshot_completed",
      "snapshot_started",
      "snapshot_completed",
      "series_completed"
    ]);
    assert.deepEqual(progressRows.find((row) => row.event === "series_resumed")?.reusedIterations, [1]);
    assert.equal(progressRows.find((row) => row.event === "snapshot_reused")?.iteration, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runQueryPlanEvidenceSeries refuses to resume when the series command plan changed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-query-plan-evidence-series-resume-mismatch-"));
  try {
    const startedAt = "2026-06-20T03:30:00.000Z";
    const options = parseQueryPlanEvidenceArgs([
      "--include-probe",
      "--yes",
      "--iterations",
      "2",
      "--interval-ms",
      "0",
      "--output-dir",
      dir
    ]);
    let firstRunCalls = 0;
    await assert.rejects(
      () => runQueryPlanEvidenceSeries({
        ...options,
        startedAt,
        runSnapshot: async (snapshotOptions) => {
          firstRunCalls += 1;
          if (firstRunCalls > 1) {
            throw new Error("simulated query-plan evidence interruption");
          }
          return okQueryPlanEvidenceSnapshot(snapshotOptions.checkedAt);
        }
      }),
      /simulated query-plan evidence interruption/
    );

    await assert.rejects(
      () => runQueryPlanEvidenceSeries({
        ...options,
        strict: true,
        resumeStartedAt: startedAt,
        runSnapshot: async (snapshotOptions) => okQueryPlanEvidenceSnapshot(snapshotOptions.checkedAt)
      }),
      /query-plan evidence series resume manifest does not match command plan/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
