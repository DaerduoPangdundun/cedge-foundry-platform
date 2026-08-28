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

test("readScaleEvidenceStatus rejects future completed evidence as fresh", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-future-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T04:00:00.000Z",
      completedAt: "2026-06-20T04:01:00.000Z",
      strict: false,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands,
      results: [],
      summary: { status: "ok", findings: [] }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T00:00:00.000Z",
      requireCompletedWithinMs: 60 * 60 * 1000,
      clockSkewToleranceMs: 5 * 60 * 1000
    });
    assert.equal(status.status, "critical");
    assert.equal(status.requiredCompletedFreshnessStatus, "invalid_clock_skew");
    assert.equal(status.requiredCompleted.completedAgeMs, 0);
    assert.equal(status.requiredCompleted.completedFutureSkewMs, 4 * 60 * 60 * 1000 + 60 * 1000);
    assert.equal(status.clockSkewRunCount, 1);
    assert.equal(status.clockSkewCompliant, false);
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_clock_skew_detected",
      "scale_evidence_completed_run_clock_skew_detected"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus reports completed, running, and interrupted evidence runs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-status-"));
  try {
    const interruptedOptions = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--output-dir",
      dir
    ]);
    const interruptedCommands = buildScaleEvidenceCommandPlan(interruptedOptions);
    const interruptedReport = {
      startedAt: "2026-06-20T00:00:00.000Z",
      strict: false,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: interruptedOptions,
      runManifest: buildScaleEvidenceRunManifest(interruptedOptions, interruptedCommands),
      commandPlan: interruptedCommands
    };
    const interruptedPaths = await writeScaleEvidenceStartArtifacts(interruptedReport, { outputDir: dir });
    await appendScaleEvidenceProgress(interruptedReport, interruptedPaths, "command_started", {
      id: "benchmark-soak-series"
    });

    await runScaleEvidence({
      profile: "smoke",
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      startedAt: "2026-06-20T01:00:00.000Z",
      nowFn: () => "2026-06-20T01:00:01.000Z",
      runCommandFn: async (_command, args) => {
        const parsed = args.includes("db:retention:archive:probe")
          ? {
              plan: { familyIds: retentionArchiveProbeFamilyIds },
              summary: {
                status: "ok",
                fixtureFamilies: retentionArchiveProbeFamilyIds.length,
                expectedProbeRowsPerFamily: 5000,
                exportedProbeRows: retentionArchiveProbeFamilyIds.length * 5000,
                residualRows: 0
              }
            }
          : { summary: { status: "ok" } };
        return {
          exitCode: 0,
          stdout: JSON.stringify(parsed),
          stderr: "",
          parsed
        };
      }
    });

    const runningOptions = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--output-dir",
      dir
    ]);
    const runningCommands = buildScaleEvidenceCommandPlan(runningOptions);
    const runningReport = {
      startedAt: "2026-06-20T02:00:00.000Z",
      strict: false,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: runningOptions,
      runManifest: buildScaleEvidenceRunManifest(runningOptions, runningCommands),
      commandPlan: runningCommands
    };
    const runningPaths = await writeScaleEvidenceStartArtifacts(runningReport, { outputDir: dir });
    await appendScaleEvidenceProgress(runningReport, runningPaths, "command_started", {
      id: "query-plan-evidence-series"
    });
    await writeQueryPlanChildSeriesProgress(dir, "2026-06-20T02:05:00.000Z");

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      limit: 5,
      now: "2026-06-20T03:00:00.000Z"
    });

    assert.equal(status.status, "ok");
    assert.equal(status.latest.status, "ok");
    assert.equal(status.totalRuns, 3);
    assert.equal(status.completedRuns, 1);
    assert.equal(status.openRuns, 2);
    assert.equal(status.runningRuns, 1);
    assert.equal(status.interruptedRuns, 1);
    assert.equal(status.currentInterruptedRuns, 0);
    assert.equal(status.supersededInterruptedRuns, 1);
    assert.equal(status.incompleteRuns, 2);
    assert.equal(status.latestCompleted.lifecycle, "completed");
    assert.equal(status.latestCompleted.profile, "smoke");
    assert.equal(status.recentRuns[0].lifecycle, "running");
    assert.equal(status.recentRuns[0].lastCommandId, "query-plan-evidence-series");
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.lifecycle, "running");
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.iterations, 36);
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.startedSnapshots, 2);
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.completedSnapshots, 1);
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.lastSnapshotIteration, 2);
    assert.equal(status.recentRuns[1].lifecycle, "completed");
    assert.equal(status.recentRuns[2].lifecycle, "interrupted");
    assert.equal(status.recentRuns[2].lastCommandId, "benchmark-soak-series");
    assert.deepEqual(status.findings, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("markScaleEvidenceRunInterrupted closes an open run before stale timeout", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-mark-interrupted-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const startedAt = "2026-06-20T04:00:00.000Z";
    const report = {
      startedAt,
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest: buildScaleEvidenceRunManifest(options, commands),
      commandPlan: commands
    };
    const paths = await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await appendScaleEvidenceProgress(report, paths, "command_started", {
      id: "query-plan-evidence-series"
    });
    await writeQueryPlanChildSeriesProgress(dir, "2026-06-20T04:01:00.000Z");

    const parsed = parseScaleEvidenceInterruptionArgs([
      "--mark-interrupted",
      "--output-dir",
      dir,
      "--started-at",
      startedAt,
      "--reason",
      "operator cancelled"
    ]);
    const marked = await markScaleEvidenceRunInterrupted(parsed);
    assert.equal(marked.status, "interrupted");

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      limit: 1,
      now: "2026-06-20T04:05:00.000Z"
    });
    assert.equal(status.runningRuns, 0);
    assert.equal(status.interruptedRuns, 1);
    assert.equal(status.currentInterruptedRuns, 1);
    assert.equal(status.supersededInterruptedRuns, 0);
    assert.equal(status.recentRuns[0].lifecycle, "interrupted");
    assert.equal(status.recentRuns[0].interruptedReason, "operator cancelled");
    assert.equal(status.recentRuns[0].lastCommandId, "query-plan-evidence-series");
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.lifecycle, "interrupted");
    assert.equal(status.recentRuns[0].childSeries.queryPlanEvidence.interruptedReason, "operator cancelled");
    assert.equal(status.findings[0].code, "scale_evidence_run_interrupted");
    assert.equal(status.findings[0].interruptedReason, "operator cancelled");

    const markedAgain = await markScaleEvidenceRunInterrupted(parsed);
    assert.equal(markedAgain.status, "already_interrupted");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus reports stale and missing required completed evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-required-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:30:00.000Z",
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
        queryPlanProbeProductionReviewSnapshots: 3,
        queryPlanProbeProductionReviewProductionSizedQueriesMin: 36,
        queryPlanProbeProductionReviewProductionSizedQueriesMax: 36,
        queryPlanProbeProductionReviewRequiredProductionSizedQueries: 1,
        queryPlanProbeProductionReviewCoverageSatisfied: true,
        queryPlanIterations: 1,
        queryPlanProbeSnapshots: 1,
        productionReviewSnapshots: 2,
        productionReviewProductionSizedQueriesMax: 5,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        benchmarkIterations: 1,
        benchmarkTotalOperations: 500,
        benchmarkWorkerCountMin: 2,
        benchmarkWorkerCountMax: 2,
        benchmarkCleanupResidualRowsMax: 0,
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const staleStatus = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T03:00:00.000Z",
      requireCompletedWithinMs: 60_000,
      requireCompletedProfile: "smoke"
    });
    assert.equal(staleStatus.status, "attention");
    assert.equal(staleStatus.requiredCompletedFreshnessStatus, "stale");
    assert.equal(staleStatus.requiredCompletedRunStatus, "ok");
    assert.equal(staleStatus.requiredCompletedRunProfile, "smoke");
    assert.equal(staleStatus.requiredCompletedRunCompletedAgeMs, 9_000_000);
    assert.equal(staleStatus.requiredCompletedProfileContractStatus, "ok");
    assert.equal(staleStatus.requiredCompletedProfileContractFindingCount, 0);
    assert.equal(staleStatus.requiredCompletedActualEvidenceContractStatus, "ok");
    assert.equal(staleStatus.requiredCompletedActualEvidenceContractFindingCount, 0);
    assert.equal(staleStatus.requiredCompleted.profile, "smoke");
    assert.equal(staleStatus.requiredCompleted.completedAgeMs, 9_000_000);
    assert.equal(staleStatus.requiredCompleted.queryPlanProbeProductionReviewSnapshots, 3);
    assert.equal(staleStatus.requiredCompleted.queryPlanProbeProductionReviewProductionSizedQueriesMax, 36);
    assert.equal(staleStatus.requiredCompleted.queryPlanIterations, 1);
    assert.equal(staleStatus.requiredCompleted.queryPlanProbeSnapshots, 1);
    assert.equal(staleStatus.requiredCompleted.productionReviewSnapshots, 2);
    assert.equal(staleStatus.requiredCompleted.productionReviewProductionSizedQueriesMax, 5);
    assert.equal(staleStatus.requiredCompleted.benchmarkIterations, 1);
    assert.equal(staleStatus.requiredCompleted.benchmarkTotalOperations, 500);
    assert.equal(staleStatus.requiredCompleted.benchmarkWorkerCountMin, 2);
    assert.equal(staleStatus.requiredCompleted.benchmarkCleanupResidualRowsMax, 0);
    assert.deepEqual(staleStatus.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_stale"
    ]);

    const missingProfileStatus = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T03:00:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });
    assert.equal(missingProfileStatus.status, "attention");
    assert.equal(missingProfileStatus.requiredCompletedFreshnessStatus, "missing");
    assert.equal(missingProfileStatus.requiredCompletedRunStatus, undefined);
    assert.equal(missingProfileStatus.requiredCompletedProfileContractStatus, undefined);
    assert.equal(missingProfileStatus.requiredCompletedActualEvidenceContractStatus, undefined);
    assert.equal(missingProfileStatus.requiredCompleted, undefined);
    assert.deepEqual(missingProfileStatus.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_missing"
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence below the required profile contract", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-contract-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--output-dir",
      dir,
      "--query-plan-iterations",
      "1",
      "--query-plan-interval-ms",
      "0",
      "--query-plan-rows",
      "100",
      "--benchmark-iterations",
      "1",
      "--benchmark-interval-ms",
      "0",
      "--benchmark-batches",
      "2",
      "--benchmark-batch-size",
      "5",
      "--benchmark-concurrency",
      "2",
      "--min-series-total-operations",
      "50",
      "--min-worker-count",
      "2"
    ]);
    const commands = buildScaleEvidenceCommandPlan(options);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:05:00.000Z",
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
        findings: []
      }
    };
    await writeScaleEvidenceStartArtifacts(report, { outputDir: dir });
    await writeScaleEvidenceArtifacts(report, { outputDir: dir });

    const status = await readScaleEvidenceStatus({
      outputDir: dir,
      now: "2026-06-20T00:10:00.000Z",
      requireCompletedWithinMs: 86_400_000,
      requireCompletedProfile: "multi-hour"
    });

    assert.equal(status.status, "attention");
    assert.equal(status.requiredCompleted.profile, "multi-hour");
    assert.equal(status.requiredCompletedFreshnessStatus, "fresh");
    assert.equal(status.requiredCompletedRunStatus, "ok");
    assert.equal(status.requiredCompletedProfileContractStatus, "attention");
    assert.equal(status.requiredCompletedActualEvidenceContractStatus, undefined);
    assert.ok(status.requiredCompletedProfileContractFindingCount > 0);
    assert.equal(status.requiredCompletedProfileContract.status, "attention");
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_profile_contract"
    ]);
    assert.ok(status.requiredCompletedProfileContract.findings.some((finding) =>
      finding.field === "windows.queryPlans.iterations"
      && finding.expectedAtLeast === 36
      && finding.actual === 1
    ));
    assert.ok(status.requiredCompletedProfileContract.findings.some((finding) =>
      finding.field === "windows.benchmarkSoak.minSeriesTotalOperations"
      && finding.expectedAtLeast === 200000
      && finding.actual === 50
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects required profile evidence that skipped pre/post snapshots", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-snapshot-contract-status-"));
  try {
    const options = parseScaleEvidenceArgs([
      "--profile",
      "multi-hour",
      "--yes",
      "--strict",
      "--skip-pre-snapshot",
      "--skip-post-snapshot",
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
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_profile_contract"
    ]);
    assert.ok(status.requiredCompletedProfileContract.findings.some((finding) =>
      finding.field === "runManifest.commandIds"
      && finding.expectedIncludes === "pre-snapshot"
    ));
    assert.ok(status.requiredCompletedProfileContract.findings.some((finding) =>
      finding.field === "runManifest.commandIds"
      && finding.expectedIncludes === "post-snapshot"
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects required profile evidence with incomplete archive manifest families", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-archive-manifest-contract-status-"));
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
    const runManifest = buildScaleEvidenceRunManifest(options, commands);
    runManifest.windows.archiveProbe.familyIds = retentionArchiveProbeFamilyIds.slice(0, -1);
    const report = {
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options,
      runManifest,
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
    assert.deepEqual(status.findings.map((finding) => finding.code), [
      "scale_evidence_completed_run_below_profile_contract"
    ]);
    assert.ok(status.requiredCompletedProfileContract.findings.some((finding) =>
      finding.field === "windows.archiveProbe.familyIds"
      && finding.expectedIncludes === retentionArchiveProbeFamilyIds.at(-1)
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readScaleEvidenceStatus rejects completed evidence below actual evidence thresholds", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-actual-evidence-status-"));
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
        queryPlanIterations: 1,
        queryPlanProbeSnapshots: 1,
        productionReviewSnapshots: 2,
        productionReviewMissingExpectedIndexesMax: 0,
        productionReviewUnusedExpectedIndexesOnProductionTablesMax: 0,
        productionReviewStaleProductionTableStatisticsMax: 0,
        productionReviewSequentialScanPressureTablesMax: 0,
        productionReviewPlanAttentionQueriesMax: 0,
        productionReviewCriticalQueriesMax: 0,
        benchmarkIterations: 1,
        benchmarkTotalOperations: 50,
        benchmarkWorkerCountMin: 2,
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
      finding.field === "summary.queryPlanIterations"
      && finding.expectedAtLeast === 36
      && finding.actual === 1
    ));
    assert.ok(status.requiredCompletedActualEvidenceContract.findings.some((finding) =>
      finding.field === "summary.benchmarkTotalOperations"
      && finding.expectedAtLeast === 200000
      && finding.actual === 50
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
