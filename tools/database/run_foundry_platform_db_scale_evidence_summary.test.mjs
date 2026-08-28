import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  appendScaleEvidenceProgress,
  buildScaleEvidenceRunManifest,
  buildScaleEvidenceCommandPlan,
  defaultScaleEvidenceOptions,
  describeScaleEvidenceDatabaseTarget,
  estimateScaleEvidenceScheduleDelayMs,
  parseJsonOutput,
  parseScaleEvidenceArgs,
  parseScaleEvidenceInterruptionArgs,
  parseScaleEvidenceStatusArgs,
  readScaleEvidenceStatus,
  runScaleEvidence,
  scaleEvidenceProfiles,
  scaleEvidenceArtifactPaths,
  markScaleEvidenceRunInterrupted,
  summarizeScaleEvidenceRun,
  writeScaleEvidenceArtifacts,
  writeScaleEvidenceStartArtifacts
} from "./run_foundry_platform_db_scale_evidence.mjs";
import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";

import {
  healthyScaleEvidenceArchiveProbeSummary,
  healthyScaleEvidencePartitionSummary,
  healthyScaleEvidenceProductionSeedSummary,
  healthyScaleEvidenceWindowSummary,
  sortedRetentionArchiveProbeFamilyIds,
  writeQueryPlanChildSeriesProgress
} from "./run_foundry_platform_db_scale_evidence.test_support.mjs";

test("parseJsonOutput ignores npm preface lines", () => {
  const parsed = parseJsonOutput([
    "> foundry-platform-app@0.1.0 db:scale:snapshot",
    "> node tools/database/run_foundry_platform_db_scale_snapshot.mjs",
    "",
    "{\"summary\":{\"status\":\"ok\"}}"
  ].join("\n"));

  assert.equal(parsed.summary.status, "ok");
});

test("summarizeScaleEvidenceRun reports planned dry-run evidence", () => {
  const commands = buildScaleEvidenceCommandPlan(parseScaleEvidenceArgs([]));
  const summary = summarizeScaleEvidenceRun({ execute: false, commands, results: [] });

  assert.equal(summary.status, "planned");
  assert.equal(summary.plannedChecks, 6);
  assert.equal(summary.executedChecks, 0);
  assert.deepEqual(summary.findings, []);
});

test("summarizeScaleEvidenceRun aggregates query-plan and benchmark evidence", () => {
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "query-plan-evidence-series" }, { id: "retention-archive-probe" }, { id: "benchmark-soak-series" }],
    results: [
      {
        id: "query-plan-evidence-series",
        exitCode: 0,
        status: "ok",
        summary: {
          iterations: 3,
          okSnapshots: 3,
          attentionSnapshots: 0,
          criticalSnapshots: 0,
          probeSnapshots: 3,
          probeResidualRowsMax: 0,
          probeProductionReviewSnapshots: 3,
          probeProductionReviewProductionSizedQueriesMin: 36,
          probeProductionReviewProductionSizedQueriesMax: 36,
          probeProductionReviewRequiredProductionSizedQueries: 1,
          probeProductionReviewCoverageSatisfied: true
        }
      },
      {
        id: "retention-archive-probe",
        exitCode: 0,
        status: "ok",
        summary: {
          planFamilyIds: retentionArchiveProbeFamilyIds,
          fixtureFamilies: retentionArchiveProbeFamilyIds.length,
          expectedProbeRowsPerFamily: 5000,
          exportedProbeRows: retentionArchiveProbeFamilyIds.length * 5000,
          residualRows: 0
        }
      },
      {
        id: "benchmark-soak-series",
        exitCode: 0,
        status: "ok",
        summary: {
          iterations: 2,
          okSnapshots: 2,
          attentionSnapshots: 0,
          criticalSnapshots: 0,
          totalOperations: 12000,
          workerCountMin: 6,
          workerCountMax: 8,
          operationsPerSecondMin: 500,
          operationsPerSecondMax: 900,
          cleanupResidualRowsMax: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.queryPlanIterations, 3);
  assert.equal(summary.queryPlanOkSnapshots, 3);
  assert.equal(summary.queryPlanAttentionSnapshots, 0);
  assert.equal(summary.queryPlanCriticalSnapshots, 0);
  assert.equal(summary.queryPlanProbeSnapshots, 3);
  assert.equal(summary.queryPlanProbeProductionReviewSnapshots, 3);
  assert.equal(summary.queryPlanProbeProductionReviewProductionSizedQueriesMin, 36);
  assert.equal(summary.queryPlanProbeProductionReviewProductionSizedQueriesMax, 36);
  assert.equal(summary.queryPlanProbeProductionReviewRequiredProductionSizedQueries, 1);
  assert.equal(summary.queryPlanProbeProductionReviewCoverageSatisfied, true);
  assert.equal(summary.archiveProbeFamilies, retentionArchiveProbeFamilyIds.length);
  assert.equal(summary.archiveProbeExpectedFamilies, retentionArchiveProbeFamilyIds.length);
  assert.equal(summary.archiveProbeExpectedRowsPerFamily, 5000);
  assert.equal(summary.archiveProbeExportedRows, retentionArchiveProbeFamilyIds.length * 5000);
  assert.equal(summary.archiveProbeResidualRows, 0);
  assert.deepEqual(summary.archiveProbeFamilyIds, sortedRetentionArchiveProbeFamilyIds);
  assert.deepEqual(summary.archiveProbeMissingFamilyIds, []);
  assert.deepEqual(summary.archiveProbeUnexpectedFamilyIds, []);
  assert.equal(summary.archiveProbeFamilyCoverageSatisfied, true);
  assert.equal(summary.benchmarkIterations, 2);
  assert.equal(summary.benchmarkOkSnapshots, 2);
  assert.equal(summary.benchmarkAttentionSnapshots, 0);
  assert.equal(summary.benchmarkCriticalSnapshots, 0);
  assert.equal(summary.benchmarkTotalOperations, 12000);
  assert.equal(summary.benchmarkWorkerCountMin, 6);
  assert.equal(summary.benchmarkWorkerCountMax, 8);
  assert.equal(summary.benchmarkCleanupResidualRowsMax, 0);
});

test("summarizeScaleEvidenceRun reports missing and unexpected archive probe families", () => {
  const missingFamilyId = retentionArchiveProbeFamilyIds.at(-1);
  const expectedPresentFamilyIds = retentionArchiveProbeFamilyIds.slice(0, -1);
  const unexpectedFamilyId = "unexpected-retention-family";
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "retention-archive-probe" }],
    results: [
      {
        id: "retention-archive-probe",
        exitCode: 0,
        status: "ok",
        summary: {
          planFamilyIds: [...expectedPresentFamilyIds, unexpectedFamilyId],
          fixtureFamilies: retentionArchiveProbeFamilyIds.length,
          expectedProbeRowsPerFamily: 5000,
          exportedProbeRows: retentionArchiveProbeFamilyIds.length * 5000,
          residualRows: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.archiveProbeMissingFamilyIds, [missingFamilyId]);
  assert.deepEqual(summary.archiveProbeUnexpectedFamilyIds, [unexpectedFamilyId]);
  assert.equal(summary.archiveProbeFamilyCoverageSatisfied, false);
  assert.ok(summary.findings.some((finding) =>
    finding.code === "scale_evidence_archive_probe_family_coverage"
  ));
});

test("summarizeScaleEvidenceRun aggregates single-snapshot child evidence", () => {
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "query-plan-evidence-series" }, { id: "benchmark-soak-series" }],
    results: [
      {
        id: "query-plan-evidence-series",
        exitCode: 0,
        status: "ok",
        summary: {
          probeStatus: "ok",
          probeCheckedQueries: 37,
          probeResidualRows: 0,
          probeProductionReviewStatus: "ok",
          probeProductionReviewProductionSizedQueries: 36,
          probeProductionReviewRequiredProductionSizedQueries: 1,
          probeProductionReviewCoverageSatisfied: true
        }
      },
      {
        id: "benchmark-soak-series",
        exitCode: 0,
        status: "ok",
        summary: {
          totalOperations: 52,
          workerCount: 2,
          operationsPerSecond: 250,
          cleanupResidualRows: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.queryPlanIterations, 1);
  assert.equal(summary.queryPlanProbeSnapshots, 1);
  assert.equal(summary.queryPlanProbeResidualRowsMax, 0);
  assert.equal(summary.queryPlanProbeProductionReviewSnapshots, 1);
  assert.equal(summary.queryPlanProbeProductionReviewProductionSizedQueriesMin, 36);
  assert.equal(summary.queryPlanProbeProductionReviewProductionSizedQueriesMax, 36);
  assert.equal(summary.queryPlanProbeProductionReviewCoverageSatisfied, true);
  assert.equal(summary.benchmarkIterations, 1);
  assert.equal(summary.benchmarkTotalOperations, 52);
  assert.equal(summary.benchmarkWorkerCountMin, 2);
  assert.equal(summary.benchmarkWorkerCountMax, 2);
  assert.equal(summary.benchmarkOperationsPerSecondMin, 250);
  assert.equal(summary.benchmarkOperationsPerSecondMax, 250);
  assert.equal(summary.benchmarkCleanupResidualRowsMax, 0);
});

test("summarizeScaleEvidenceRun aggregates snapshot production review evidence", () => {
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "pre-snapshot" }, { id: "post-snapshot" }],
    results: [
      {
        id: "pre-snapshot",
        exitCode: 0,
        status: "ok",
        summary: {
          productionReviewStatus: "ok",
          productionReviewProductionSizedQueries: 2,
          productionReviewMissingExpectedIndexes: 0,
          productionReviewUnusedExpectedIndexesOnProductionTables: 0,
          productionReviewStaleProductionTableStatistics: 1,
          productionReviewSequentialScanPressureTables: 0,
          productionReviewPlanAttentionQueries: 0,
          productionReviewCriticalQueries: 0,
          partitionParentRebuildFamilies: 0,
          partitionChildPartitions: 0,
          partitionStatements: 0
        }
      },
      {
        id: "post-snapshot",
        exitCode: 0,
        status: "ok",
        summary: {
          productionReviewStatus: "ok",
          productionReviewProductionSizedQueries: 5,
          productionReviewMissingExpectedIndexes: 1,
          productionReviewUnusedExpectedIndexesOnProductionTables: 2,
          productionReviewStaleProductionTableStatistics: 0,
          productionReviewSequentialScanPressureTables: 3,
          productionReviewPlanAttentionQueries: 4,
          productionReviewCriticalQueries: 0,
          partitionParentRebuildFamilies: 1,
          partitionChildPartitions: 2,
          partitionStatements: 10,
          partitionExecutedStatements: 8
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.productionReviewSnapshots, 2);
  assert.deepEqual(summary.productionReviewSnapshotStatuses, {
    "pre-snapshot": "ok",
    "post-snapshot": "ok"
  });
  assert.equal(summary.productionReviewProductionSizedQueriesMax, 5);
  assert.equal(summary.productionReviewMissingExpectedIndexesMax, 1);
  assert.equal(summary.productionReviewUnusedExpectedIndexesOnProductionTablesMax, 2);
  assert.equal(summary.productionReviewStaleProductionTableStatisticsMax, 1);
  assert.equal(summary.productionReviewSequentialScanPressureTablesMax, 3);
  assert.equal(summary.productionReviewPlanAttentionQueriesMax, 4);
  assert.equal(summary.partitionParentRebuildFamiliesMax, 1);
  assert.equal(summary.partitionChildPartitionsMax, 2);
  assert.equal(summary.partitionStatementsMax, 10);
  assert.equal(summary.partitionExecutedStatementsMax, 8);
});

test("summarizeScaleEvidenceRun reports command and status failures", () => {
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "pre-snapshot" }, { id: "benchmark-soak-series" }],
    results: [
      { id: "pre-snapshot", exitCode: 0, status: "unknown" },
      { id: "benchmark-soak-series", exitCode: 1, status: "critical" }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.failedChecks, 1);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "scale_evidence_json_missing",
    "scale_evidence_status_not_ok",
    "scale_evidence_command_failed",
    "scale_evidence_status_critical"
  ]);
});

test("summarizeScaleEvidenceRun records pre-run posture without overriding a green post-run gate", () => {
  const summary = summarizeScaleEvidenceRun({
    execute: true,
    commands: [{ id: "pre-snapshot" }, { id: "post-snapshot" }],
    results: [
      { id: "pre-snapshot", exitCode: 1, status: "attention", summary: {} },
      { id: "post-snapshot", exitCode: 0, status: "ok", summary: {} }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.failedChecks, 0);
  assert.equal(summary.preSnapshotStatus, "attention");
  assert.deepEqual(summary.findings, []);
  assert.deepEqual(summary.baselineFindings.map((finding) => finding.code), [
    "scale_evidence_pre_snapshot_not_ok"
  ]);
});

test("writeScaleEvidenceArtifacts writes report, latest pointer, and JSONL index", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-evidence-"));
  try {
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:05:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: { profile: "smoke" },
      runManifest: {
        profile: "smoke",
        estimatedScheduleDelayMs: 0,
        databaseTarget: {
          source: "not_configured",
          configured: false,
          redacted: true
        }
      },
      commandPlan: [],
      results: [],
      summary: {
        status: "ok",
        plannedChecks: 0,
        executedChecks: 0,
        failedChecks: 0,
        childStatuses: {},
        productionReviewSnapshots: 2,
        productionReviewProductionSizedQueriesMax: 4,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        queryPlanIterations: 3,
        queryPlanProbeSnapshots: 3,
        queryPlanProbeProductionReviewSnapshots: 3,
        queryPlanProbeProductionReviewProductionSizedQueriesMin: 36,
        queryPlanProbeProductionReviewProductionSizedQueriesMax: 36,
        queryPlanProbeProductionReviewRequiredProductionSizedQueries: 1,
        queryPlanProbeProductionReviewCoverageSatisfied: true,
        benchmarkIterations: 2,
        benchmarkTotalOperations: 12000,
        benchmarkWorkerCountMin: 6,
        benchmarkWorkerCountMax: 8,
        benchmarkCleanupResidualRowsMax: 0,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        findings: []
      }
    };
    const written = await writeScaleEvidenceArtifacts(report, { outputDir: dir });
    const paths = scaleEvidenceArtifactPaths(dir, report.startedAt);
    const reportJson = JSON.parse(await readFile(paths.reportPath, "utf8"));
    const latestJson = JSON.parse(await readFile(paths.latestPath, "utf8"));
    const indexRows = (await readFile(paths.indexPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));

    assert.equal(written.artifacts.reportPath, paths.reportPath);
    assert.equal(paths.indexPath.endsWith("index.jsonl"), true);
    assert.equal(reportJson.summary.status, "ok");
    assert.equal(latestJson.startedAt, report.startedAt);
    assert.equal(indexRows.length, 1);
    assert.equal(indexRows[0].status, "ok");
    assert.equal(indexRows[0].profile, "smoke");
    assert.equal(indexRows[0].estimatedScheduleDelayMs, 0);
    assert.equal(indexRows[0].databaseTargetSource, "not_configured");
    assert.equal(latestJson.summary.productionReviewSnapshots, 2);
    assert.equal(indexRows[0].productionReviewProductionSizedQueriesMax, 4);
    assert.equal(indexRows[0].queryPlanIterations, 3);
    assert.equal(indexRows[0].queryPlanOkSnapshots, 36);
    assert.equal(indexRows[0].queryPlanAttentionSnapshots, 0);
    assert.equal(indexRows[0].queryPlanCriticalSnapshots, 0);
    assert.equal(indexRows[0].queryPlanProbeProductionReviewSnapshots, 3);
    assert.equal(indexRows[0].queryPlanProbeProductionReviewProductionSizedQueriesMax, 36);
    assert.equal(indexRows[0].benchmarkOkSnapshots, 36);
    assert.equal(indexRows[0].benchmarkAttentionSnapshots, 0);
    assert.equal(indexRows[0].benchmarkCriticalSnapshots, 0);
    assert.equal(indexRows[0].benchmarkTotalOperations, 12000);
    assert.equal(indexRows[0].benchmarkWorkerCountMin, 6);
    assert.equal(indexRows[0].benchmarkWorkerCountMax, 8);
    assert.equal(indexRows[0].archiveProbeFamilies, retentionArchiveProbeFamilyIds.length);
    assert.equal(indexRows[0].archiveProbeExportedRows, retentionArchiveProbeFamilyIds.length * 5000);
    assert.equal(indexRows[0].archiveProbeResidualRows, 0);
    assert.deepEqual(indexRows[0].archiveProbeFamilyIds, sortedRetentionArchiveProbeFamilyIds);
    assert.deepEqual(indexRows[0].archiveProbeMissingFamilyIds, []);
    assert.deepEqual(indexRows[0].archiveProbeUnexpectedFamilyIds, []);
    assert.equal(indexRows[0].partitionParentRebuildFamiliesMax, 0);
    assert.equal(indexRows[0].partitionChildPartitionsMax, 0);
    assert.equal(indexRows[0].partitionStatementsMax, 0);
    assert.equal(indexRows[0].partitionExecutedStatementsMax, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
