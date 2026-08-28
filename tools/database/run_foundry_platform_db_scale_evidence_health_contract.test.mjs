import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  appendScaleEvidenceProgress,
  buildScaleEvidenceRunManifest as buildUnpinnedScaleEvidenceRunManifest,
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

const testSourceFingerprint = {
  algorithm: "sha256",
  contractVersion: 1,
  digest: "a".repeat(64),
  fileCount: 1,
  totalBytes: 1,
  paths: ["test"]
};

function buildScaleEvidenceRunManifest(options, commands, env = process.env) {
  return buildUnpinnedScaleEvidenceRunManifest(options, commands, env, testSourceFingerprint);
}

test("readScaleEvidenceStatus rejects completed evidence with unhealthy child windows", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-window-evidence-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        queryPlanIterations: 36,
        queryPlanOkSnapshots: 35,
        queryPlanAttentionSnapshots: 1,
        queryPlanCriticalSnapshots: 0,
        queryPlanProbeSnapshots: 36,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        benchmarkIterations: 36,
        benchmarkOkSnapshots: 35,
        benchmarkAttentionSnapshots: 0,
        benchmarkCriticalSnapshots: 1,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkCleanupResidualRowsMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompletedFreshnessStatus, "fresh");
    assert.equal(status.requiredCompletedRunStatus, "ok");
    assert.equal(status.requiredCompletedProfileContractStatus, "ok");
    assert.equal(status.requiredCompletedProfileContractFindingCount, 0);
    assert.equal(status.requiredCompletedActualEvidenceContractStatus, "attention");
    assert.ok(status.requiredCompletedActualEvidenceContractFindingCount > 0);
    assert.equal(status.requiredCompletedActualEvidenceContract.status, "attention");
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.queryPlanOkSnapshots"
      && finding.expectedAtLeast === 36
      && finding.actual === 35
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.queryPlanAttentionSnapshots"
      && finding.expectedAtMost === 0
      && finding.actual === 1
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.benchmarkOkSnapshots"
      && finding.expectedAtLeast === 36
      && finding.actual === 35
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.benchmarkCriticalSnapshots"
      && finding.expectedAtMost === 0
      && finding.actual === 1
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence when archive summary family coverage is false", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-archive-actual-coverage-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        archiveProbeFamilyCoverageSatisfied: false,
        archiveProbeMissingFamilyIds: [retentionArchiveProbeFamilyIds.at(-1)],
        archiveProbeUnexpectedFamilyIds: ["unexpected-retention-family"],
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkCleanupResidualRowsMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompletedActualEvidenceContract.status, "attention");
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_actual_evidence"
    ]);
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.archiveProbeFamilyCoverageSatisfied"
      && finding.expected === true
      && finding.actual === false
      && finding.archiveProbeMissingFamilyIds.includes(retentionArchiveProbeFamilyIds.at(-1))
      && finding.archiveProbeUnexpectedFamilyIds.includes("unexpected-retention-family")
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects unhealthy production review counters in completed evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-production-review-health-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 1,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 1,
        productionReviewCriticalQueriesMax: 0,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkCleanupResidualRowsMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "attention");
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_actual_evidence"
    ]);
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.productionReviewMissingExpectedIndexesMax"
      && finding.expectedAtMost === 0
      && finding.actual === 1
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.productionReviewPlanAttentionQueriesMax"
      && finding.expectedAtMost === 0
      && finding.actual === 1
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence with partition maintenance gaps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-partition-health-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        partitionParentRebuildFamiliesMax: 0,
        partitionChildPartitionsMax: 2,
        partitionStatementsMax: 10,
        partitionExecutedStatementsMax: 10,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkCleanupResidualRowsMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompletedActualEvidenceContract.status, "attention");
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.partitionChildPartitionsMax"
      && finding.expectedAtMost === 0
      && finding.actual === 2
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.partitionStatementsMax"
      && finding.expectedAtMost === 0
      && finding.actual === 10
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.partitionExecutedStatementsMax"
      && finding.expectedAtMost === 0
      && finding.actual === 10
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects a required completed run with non-ok status", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-required-run-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "critical",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 1,
        criticalChecks: 1,
        attentionChecks: 0,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        queryPlanProbeProductionReviewProductionSizedQueriesMax: 36,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkWorkerCountMax: 6,
        benchmarkCleanupResidualRowsMax: 0,
        findings: [{ severity: "critical", code: "child_status_critical" }]
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "critical");
    assert.equal(status.requiredCompleted.status, "critical");
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_required_completed_run_not_ok"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence below production review coverage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-production-review-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        productionReviewSnapshots: 2,
        productionReviewProductionSizedQueriesMax: 0,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour",
      requireCompletedMinProductionReviewSizedQueries: 1
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompleted.productionReviewProductionSizedQueriesMax, 0);
    assert.equal(status.requireCompletedMinProductionReviewSizedQueries, 1);
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_production_review_coverage"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence below query-plan probe production review coverage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-query-plan-probe-production-review-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        queryPlanProbeProductionReviewSnapshots: 1,
        queryPlanProbeProductionReviewProductionSizedQueriesMax: 0,
        queryPlanProbeProductionReviewRequiredProductionSizedQueries: 1,
        queryPlanProbeProductionReviewCoverageSatisfied: false,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour",
      requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: 1
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompleted.queryPlanProbeProductionReviewProductionSizedQueriesMax, 0);
    assert.equal(status.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries, 1);
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_query_plan_probe_production_review_coverage"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence with benchmark cleanup residual rows", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-benchmark-cleanup-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceArchiveProbeSummary,
        ...healthyScaleEvidencePartitionSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        benchmarkCleanupResidualRowsMax: 2,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour",
      requireCompletedMaxBenchmarkCleanupResidualRows: 0
    });

    assert.equal(status.status, "critical");
    assert.equal(status.requiredCompleted.benchmarkCleanupResidualRowsMax, 2);
    assert.equal(status.requireCompletedMaxBenchmarkCleanupResidualRows, 0);
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_benchmark_cleanup_residual_rows"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence with incomplete archive probe proof", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-archive-probe-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: {
        status: "ok",
        plannedChecks: commands.length,
        executedChecks: commands.length,
        failedChecks: 0,
        criticalChecks: 0,
        attentionChecks: 0,
        ...healthyScaleEvidenceProductionSeedSummary,
        ...healthyScaleEvidenceWindowSummary,
        queryPlanIterations: 36,
        queryPlanProbeSnapshots: 36,
        benchmarkIterations: 36,
        benchmarkTotalOperations: 200000,
        benchmarkWorkerCountMin: 6,
        benchmarkCleanupResidualRowsMax: 0,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        archiveProbeFamilies: retentionArchiveProbeFamilyIds.length - 1,
        archiveProbeExpectedFamilies: retentionArchiveProbeFamilyIds.length,
        archiveProbeExpectedRowsPerFamily: 5000,
        archiveProbeExportedRows: retentionArchiveProbeFamilyIds.length * 5000 - 1,
        archiveProbeResidualRows: 2,
        archiveProbeFamilyIds: sortedRetentionArchiveProbeFamilyIds.filter((familyId) => familyId !== retentionArchiveProbeFamilyIds.at(-1)),
        archiveProbeMissingFamilyIds: [retentionArchiveProbeFamilyIds.at(-1)],
        archiveProbeUnexpectedFamilyIds: [],
        archiveProbeFamilyCoverageSatisfied: false,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T01:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedMinArchiveProbeFamilies: retentionArchiveProbeFamilyIds.length,
      requireCompletedMinArchiveProbeRows: retentionArchiveProbeFamilyIds.length * 5000,
      requireCompletedMaxArchiveProbeResidualRows: 0
    });

    assert.equal(status.status, "critical");
    assert.equal(status.requiredCompleted.archiveProbeFamilies, retentionArchiveProbeFamilyIds.length - 1);
    assert.equal(status.requiredCompleted.archiveProbeResidualRows, 2);
    assert.equal(status.requireCompletedMinArchiveProbeFamilies, retentionArchiveProbeFamilyIds.length);
    assert.equal(status.requireCompletedMinArchiveProbeRows, retentionArchiveProbeFamilyIds.length * 5000);
    assert.equal(status.requireCompletedMaxArchiveProbeResidualRows, 0);
    assert.ok(status.findings.some((finding) =>
      finding.code === "scale_evidence_completed_run_archive_probe_family_coverage"
      && finding.archiveProbeMissingFamilyIds.includes(retentionArchiveProbeFamilyIds.at(-1))
    ));
    assert.ok(status.findings.some((finding) =>
      finding.code === "scale_evidence_completed_run_archive_probe_exported_rows"
    ));
    assert.ok(status.findings.some((finding) =>
      finding.code === "scale_evidence_completed_run_archive_probe_residual_rows"
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus reports a missing artifact directory", async () => {
  const dir = join(tmpdir(), `foundry-scale-missing-${Date.now()}`);
  await rm(dir, { recursive: true, force: true });

  const status = await readScaleEvidenceStatus({ outputDir: dir });

  assert.equal(status.status, "missing");
  assert.equal(status.totalRuns, 0);
  assert.equal(status.findings[0].code, "scale_evidence_artifacts_missing");
});
