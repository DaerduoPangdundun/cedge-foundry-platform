import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  appendScaleEvidenceProgress,
  assertScaleEvidenceIsolation,
  buildScaleEvidenceRunManifest,
  buildScaleEvidenceSourceFingerprint,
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
  scaleEvidenceCommandLimits,
  scaleEvidenceProfiles,
  scaleEvidenceSourceFingerprintPaths,
  scaleEvidenceArtifactPaths,
  markScaleEvidenceRunInterrupted,
  summarizeScaleEvidenceRun,
  writeScaleEvidenceArtifacts,
  writeScaleEvidenceStartArtifacts
} from "./run_foundry_platform_db_scale_evidence.mjs";
import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";

const sortedRetentionArchiveProbeFamilyIds = [...retentionArchiveProbeFamilyIds].sort();
const testSourceFingerprint = {
  algorithm: "sha256",
  contractVersion: 1,
  digest: "a".repeat(64),
  fileCount: 1,
  totalBytes: 1,
  paths: ["test"]
};
const testSourceFingerprintFn = async () => testSourceFingerprint;

const healthyScaleEvidenceProductionSeedSummary = {
  queryPlanProductionSeedSnapshots: 1,
  queryPlanProductionSeedInsertedRows: 2500004,
  queryPlanProductionSeedResidualRowsBeforeCleanup: 2500004,
  queryPlanProductionSeedCleanupResidualRows: 0,
  queryPlanProductionSeedReviewStatus: "ok",
  queryPlanProductionSeedReviewProductionSizedQueries: 21,
  queryPlanProductionSeedReviewRequiredProductionSizedQueries: 1,
  queryPlanProductionSeedReviewCoverageSatisfied: true,
  queryPlanProductionSeedReviewAttentionQueries: 0,
  queryPlanProductionSeedReviewCriticalQueries: 0,
  queryPlanProductionSeedReviewMissingExpectedIndexes: 0,
  queryPlanProductionSeedReviewPlanAttentionQueries: 0
};

const healthyScaleEvidenceArchiveProbeSummary = {
  archiveProbeFamilies: retentionArchiveProbeFamilyIds.length,
  archiveProbeExpectedFamilies: retentionArchiveProbeFamilyIds.length,
  archiveProbeExpectedRowsPerFamily: 5000,
  archiveProbeExportedRows: retentionArchiveProbeFamilyIds.length * 5000,
  archiveProbeResidualRows: 0,
  archiveProbeFamilyIds: sortedRetentionArchiveProbeFamilyIds,
  archiveProbeMissingFamilyIds: [],
  archiveProbeUnexpectedFamilyIds: [],
  archiveProbeFamilyCoverageSatisfied: true
};

const healthyScaleEvidencePartitionSummary = {
  partitionParentRebuildFamiliesMax: 0,
  partitionChildPartitionsMax: 0,
  partitionStatementsMax: 0,
  partitionExecutedStatementsMax: 0
};

const healthyScaleEvidenceWindowSummary = {
  queryPlanOkSnapshots: 36,
  queryPlanAttentionSnapshots: 0,
  queryPlanCriticalSnapshots: 0,
  benchmarkOkSnapshots: 36,
  benchmarkAttentionSnapshots: 0,
  benchmarkCriticalSnapshots: 0
};

test("parseScaleEvidenceArgs defaults to a dry-run production-duration evidence plan", () => {
  const options = parseScaleEvidenceArgs([]);

  assert.equal(options.execute, false);
  assert.equal(options.profile, defaultScaleEvidenceOptions.profile);
  assert.equal(options.strict, false);
  assert.equal(options.writeArtifacts, false);
  assert.equal(options.childCommandGraceMs, defaultScaleEvidenceOptions.childCommandGraceMs);
  assert.equal(options.maxCommandOutputBytes, defaultScaleEvidenceOptions.maxCommandOutputBytes);
  assert.equal(options.outputDir, defaultScaleEvidenceOptions.outputDir);
  assert.equal(options.skipPreSnapshot, false);
  assert.equal(options.skipPostSnapshot, false);
  assert.equal(options.databaseOnlySnapshots, false);
  assert.equal(options.maintainPhysicalStorage, false);
  assert.equal(options.reclaimEmptyStorage, false);
  assert.equal(options.compactStorage, false);
  assert.equal(options.reindexStorage, false);
  assert.equal(options.skipQueryPlanProbe, false);
  assert.equal(estimateScaleEvidenceScheduleDelayMs(options), 6_600_000);
  assert.equal(options.queryPlanIterations, defaultScaleEvidenceOptions.queryPlanIterations);
  assert.equal(options.queryPlanIntervalMs, defaultScaleEvidenceOptions.queryPlanIntervalMs);
  assert.equal(options.queryPlanProductionReviewRequiredQueries, defaultScaleEvidenceOptions.queryPlanProductionReviewRequiredQueries);
  assert.equal(options.benchmarkIterations, defaultScaleEvidenceOptions.benchmarkIterations);
  assert.equal(options.benchmarkIntervalMs, defaultScaleEvidenceOptions.benchmarkIntervalMs);
  assert.equal(options.skipArchiveProbe, false);
  assert.equal(options.archiveRows, defaultScaleEvidenceOptions.archiveRows);
  assert.equal(options.archiveLimitRows, defaultScaleEvidenceOptions.archiveLimitRows);
  assert.equal(options.minSeriesTotalOperations, defaultScaleEvidenceOptions.minSeriesTotalOperations);
  assert.ok(scaleEvidenceProfiles.review);
});

test("parseScaleEvidenceArgs accepts execution, skips, and separate series thresholds", () => {
  const options = parseScaleEvidenceArgs([
    "--yes",
    "--strict",
    "--no-write",
    "--output-dir",
    "artifacts/custom-scale-evidence",
    "--skip-pre-snapshot",
    "--skip-query-plan-probe",
    "--query-plan-iterations",
    "5",
    "--query-plan-interval-ms",
    "1000",
    "--query-plan-rows",
    "20000",
    "--query-plan-require-production-sized-queries",
    "3",
    "--benchmark-iterations",
    "7",
    "--benchmark-interval-ms",
    "2000",
    "--benchmark-batches",
    "30",
    "--benchmark-batch-size",
    "60",
    "--benchmark-concurrency",
    "8",
    "--archive-rows",
    "6000",
    "--archive-limit",
    "5500",
    "--min-series-total-operations",
    "250000"
  ]);

  assert.equal(options.execute, true);
  assert.equal(options.strict, true);
  assert.equal(options.writeArtifacts, false);
  assert.equal(options.outputDir, "artifacts/custom-scale-evidence");
  assert.equal(options.skipPreSnapshot, true);
  assert.equal(options.skipQueryPlanProbe, true);
  assert.equal(options.queryPlanIterations, 5);
  assert.equal(options.queryPlanIntervalMs, 1000);
  assert.equal(options.queryPlanProbeRows, 20000);
  assert.equal(options.queryPlanProductionReviewRequiredQueries, 3);
  assert.equal(options.benchmarkIterations, 7);
  assert.equal(options.benchmarkIntervalMs, 2000);
  assert.equal(options.benchmarkBatches, 30);
  assert.equal(options.benchmarkBatchSize, 60);
  assert.equal(options.benchmarkConcurrency, 8);
  assert.equal(options.archiveRows, 6000);
  assert.equal(options.archiveLimitRows, 5500);
  assert.equal(options.minSeriesTotalOperations, 250000);
});

test("parseScaleEvidenceArgs writes artifacts by default only when executing", () => {
  assert.equal(parseScaleEvidenceArgs(["--yes"]).writeArtifacts, true);
  assert.equal(parseScaleEvidenceArgs(["--yes", "--no-write"]).writeArtifacts, false);
  assert.equal(parseScaleEvidenceArgs(["--output-dir", "artifacts/planned-scale-evidence"]).writeArtifacts, false);
});

test("parseScaleEvidenceArgs accepts an explicit resume timestamp", () => {
  const options = parseScaleEvidenceArgs([
    "--profile",
    "multi-hour",
    "--yes",
    "--strict",
    "--resume-started-at",
    "2026-06-20T00:00:00.000Z"
  ]);

  assert.equal(options.profile, "multi-hour");
  assert.equal(options.execute, true);
  assert.equal(options.strict, true);
  assert.equal(options.writeArtifacts, true);
  assert.equal(options.resumeStartedAt, "2026-06-20T00:00:00.000Z");
});

test("parseScaleEvidenceStatusArgs accepts status directory and stale thresholds", () => {
  const options = parseScaleEvidenceStatusArgs([
    "--status",
    "--strict",
    "--output-dir",
    "artifacts/custom-scale-evidence",
    "--limit",
    "10",
    "--stale-grace-ms",
    "120000",
    "--stale-after-ms",
    "600000",
    "--clock-skew-tolerance-minutes",
    "7",
    "--require-completed-within-ms",
    "3600000",
    "--require-completed-profile",
    "multi-hour",
    "--require-completed-min-query-plan-probe-production-review-sized-queries",
    "4",
    "--require-completed-max-benchmark-cleanup-residual-rows",
    "0",
    "--require-completed-min-archive-probe-families",
    "16",
    "--require-completed-min-archive-probe-rows",
    "80000",
    "--require-completed-max-archive-probe-residual-rows",
    "0",
    "--require-completed-min-production-review-sized-queries",
    "2"
  ]);

  assert.equal(options.status, true);
  assert.equal(options.strict, true);
  assert.equal(options.outputDir, "artifacts/custom-scale-evidence");
  assert.equal(options.limit, 10);
  assert.equal(options.staleGraceMs, 120000);
  assert.equal(options.staleAfterMs, 600000);
  assert.equal(options.clockSkewToleranceMs, 7 * 60 * 1000);
  assert.equal(options.requireCompletedWithinMs, 3600000);
  assert.equal(options.requireCompletedProfile, "multi-hour");
  assert.equal(options.requireCompletedMinQueryPlanIterations, 36);
  assert.equal(options.requireCompletedMinQueryPlanIntervalMs, 300000);
  assert.equal(options.requireCompletedMinQueryPlanRows, 10000);
  assert.equal(options.requireCompletedMinQueryPlanActualRows, 10);
  assert.equal(options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries, 4);
  assert.equal(options.requireCompletedMinBenchmarkIterations, 36);
  assert.equal(options.requireCompletedMinBenchmarkIntervalMs, 300000);
  assert.equal(options.requireCompletedMinBenchmarkBatches, 24);
  assert.equal(options.requireCompletedMinBenchmarkBatchSize, 50);
  assert.equal(options.requireCompletedMinBenchmarkConcurrency, 6);
  assert.equal(options.requireCompletedMinSeriesTotalOperations, 200000);
  assert.equal(options.requireCompletedMinWorkerCount, 6);
  assert.equal(options.requireCompletedMaxBenchmarkCleanupResidualRows, 0);
  assert.equal(options.requireCompletedMinArchiveProbeFamilies, 16);
  assert.equal(options.requireCompletedMinArchiveProbeRows, 80000);
  assert.equal(options.requireCompletedMaxArchiveProbeResidualRows, 0);
  assert.equal(options.requireCompletedMinProductionReviewSizedQueries, 2);
});

test("parseScaleEvidenceArgs applies scale evidence profiles before explicit overrides", () => {
  const smoke = parseScaleEvidenceArgs(["--profile", "smoke", "--yes"]);
  assert.equal(smoke.profile, "smoke");
  assert.equal(smoke.queryPlanIterations, 1);
  assert.equal(smoke.queryPlanIntervalMs, 0);
  assert.equal(smoke.queryPlanProbeRows, 100);
  assert.equal(smoke.benchmarkIterations, 1);
  assert.equal(smoke.benchmarkBatches, 2);
  assert.equal(smoke.benchmarkBatchSize, 5);
  assert.equal(smoke.benchmarkConcurrency, 2);
  assert.equal(smoke.minSeriesTotalOperations, 50);

  const multiHour = parseScaleEvidenceArgs(["--profile", "multi-hour"]);
  assert.equal(multiHour.profile, "multi-hour");
  assert.equal(multiHour.queryPlanIterations, 36);
  assert.equal(multiHour.benchmarkIterations, 36);
  assert.equal(multiHour.queryPlanIntervalMs, 300000);
  assert.equal(multiHour.benchmarkIntervalMs, 300000);
  assert.equal(multiHour.minSeriesTotalOperations, 200000);

  const overridden = parseScaleEvidenceArgs([
    "--profile",
    "smoke",
    "--query-plan-iterations",
    "3",
    "--benchmark-batches",
    "4"
  ]);
  assert.equal(overridden.queryPlanIterations, 3);
  assert.equal(overridden.benchmarkBatches, 4);
});

test("parseScaleEvidenceArgs rejects unsupported profiles", () => {
  assert.throws(
    () => parseScaleEvidenceArgs(["--profile", "tiny"]),
    /unsupported scale evidence profile: tiny/
  );
});

test("describeScaleEvidenceDatabaseTarget redacts configured database URLs", () => {
  const target = describeScaleEvidenceDatabaseTarget({
    FOUNDRY_DATABASE_URL: "postgres://admin:secret-password@db.internal:5432/foundry?sslmode=require"
  });

  assert.equal(target.source, "FOUNDRY_DATABASE_URL");
  assert.equal(target.configured, true);
  assert.equal(target.redacted, true);
  assert.equal(target.protocol, "postgres");
  assert.equal(target.host, "db.internal");
  assert.equal(target.port, "5432");
  assert.equal(target.database, "foundry");
  assert.equal(target.sslmode, "require");
  assert.equal(JSON.stringify(target).includes("secret-password"), false);
});

test("buildScaleEvidenceRunManifest records long-window intent without secrets", () => {
  const options = parseScaleEvidenceArgs([
    "--profile",
    "multi-hour",
    "--yes",
    "--strict",
    "--output-dir",
    "artifacts/scale-evidence-manifest"
  ]);
  const commands = buildScaleEvidenceCommandPlan(options);
  const manifest = buildScaleEvidenceRunManifest(options, commands, {
    DATABASE_URL: "postgresql://runner:hidden@warehouse.local/foundry_ci"
  });

  assert.equal(manifest.profile, "multi-hour");
  assert.equal(manifest.execute, true);
  assert.equal(manifest.strict, true);
  assert.equal(manifest.commandCount, 6);
  assert.deepEqual(manifest.commandIds, [
    "pre-snapshot",
    "query-plan-evidence-series",
    "query-plan-production-seed",
    "retention-archive-probe",
    "benchmark-soak-series",
    "post-snapshot"
  ]);
  assert.equal(manifest.estimatedScheduleDelayMs, 21_000_000);
  assert.equal(manifest.windows.queryPlans.iterations, 36);
  assert.equal(manifest.windows.queryPlans.productionReviewProof, true);
  assert.equal(manifest.windows.queryPlans.requiredProductionSizedQueries, 1);
  assert.equal(manifest.windows.queryPlans.productionSeedProof, true);
  assert.equal(manifest.windows.queryPlans.productionSeedRows, 100000);
  assert.equal(manifest.windows.queryPlans.productionSeedCleanupProof, true);
  assert.equal(manifest.windows.archiveProbe.enabled, true);
  assert.equal(manifest.windows.archiveProbe.familyCount, retentionArchiveProbeFamilyIds.length);
  assert.equal(manifest.windows.archiveProbe.rows, 5000);
  assert.equal(manifest.windows.archiveProbe.minExportedRows, retentionArchiveProbeFamilyIds.length * 5000);
  assert.equal(manifest.windows.archiveProbe.maxResidualRows, 0);
  assert.equal(manifest.windows.benchmarkSoak.iterations, 36);
  assert.equal(manifest.windows.benchmarkSoak.minSeriesTotalOperations, 200000);
  assert.equal(manifest.windows.benchmarkSoak.cleanupProof, true);
  assert.equal(manifest.windows.benchmarkSoak.maxCleanupResidualRows, 0);
  assert.equal(manifest.databaseTarget.source, "DATABASE_URL");
  assert.equal(manifest.databaseTarget.host, "warehouse.local");
  assert.equal(manifest.databaseTarget.database, "foundry_ci");
  assert.equal(JSON.stringify(manifest).includes("hidden"), false);
  assert.match(manifest.artifacts.root, /artifacts[\\/]scale-evidence-manifest$/);
  assert.match(manifest.artifacts.archiveProbe, /artifacts[\\/]scale-evidence-manifest[\\/]archive-probe$/);
});

test("buildScaleEvidenceCommandPlan wires snapshots, query-plan evidence, and benchmark soak series", () => {
  const options = parseScaleEvidenceArgs([
    "--yes",
    "--strict",
    "--output-dir",
    "artifacts/scale-evidence-test",
    "--query-plan-iterations",
    "3",
    "--benchmark-iterations",
    "4",
    "--benchmark-batches",
    "24",
    "--benchmark-batch-size",
    "50",
    "--benchmark-concurrency",
    "6",
    "--archive-rows",
    "6000",
    "--archive-limit",
    "5500"
  ]);
  const plan = buildScaleEvidenceCommandPlan(options);
  const ids = plan.map((command) => command.id);

  assert.deepEqual(ids, [
    "pre-snapshot",
    "query-plan-evidence-series",
    "query-plan-production-seed",
    "retention-archive-probe",
    "benchmark-soak-series",
    "post-snapshot"
  ]);
  assert.doesNotMatch(plan.find((command) => command.id === "pre-snapshot")?.args.join(" "), /--strict/);
  assert.match(plan.find((command) => command.id === "query-plan-evidence-series")?.args.join(" "), /--iterations 3/);
  assert.match(plan.find((command) => command.id === "query-plan-evidence-series")?.args.join(" "), /--include-probe --yes --probe-rows 10000/);
  assert.match(plan.find((command) => command.id === "query-plan-evidence-series")?.args.join(" "), /--require-production-sized-queries 1/);
  assert.match(plan.find((command) => command.id === "query-plan-production-seed")?.args.join(" "), /--cleanup-after --rows 100000 --production-min-rows 100000/);
  assert.match(plan.find((command) => command.id === "retention-archive-probe")?.args.join(" "), /db:retention:archive:probe -- --yes --strict --rows 6000 --limit 5500/);
  assert.match(plan.find((command) => command.id === "retention-archive-probe")?.args.join(" "), /artifacts[\\/]scale-evidence-test[\\/]archive-probe/);
  assert.match(plan.find((command) => command.id === "benchmark-soak-series")?.args.join(" "), /--yes --strict --iterations 4/);
  assert.match(plan.find((command) => command.id === "benchmark-soak-series")?.args.join(" "), /--batches 24 --batch-size 50 --concurrency 6/);
  assert.match(plan.find((command) => command.id === "post-snapshot")?.args.join(" "), /artifacts[\\/]scale-evidence-test[\\/]snapshots/);
  assert.match(plan.find((command) => command.id === "post-snapshot")?.args.join(" "), /--strict/);
});

test("database-only scale evidence snapshots exclude unrelated host and production protection gates", () => {
  const options = parseScaleEvidenceArgs([
    "--yes",
    "--strict",
    "--database-only-snapshots"
  ]);
  const plan = buildScaleEvidenceCommandPlan(options);
  const preSnapshotArgs = plan.find((command) => command.id === "pre-snapshot")?.args.join(" ") ?? "";
  const postSnapshotArgs = plan.find((command) => command.id === "post-snapshot")?.args.join(" ") ?? "";

  assert.equal(options.databaseOnlySnapshots, true);
  assert.match(preSnapshotArgs, /--skip-docker/);
  assert.match(preSnapshotArgs, /--skip-backup/);
  assert.match(postSnapshotArgs, /--skip-docker/);
  assert.match(postSnapshotArgs, /--skip-backup/);
  assert.doesNotMatch(preSnapshotArgs, /--strict/);
  assert.match(postSnapshotArgs, /--strict/);
});

test("scale evidence forwards the destructive-size seed only after explicit isolated-database acknowledgement", () => {
  const unacknowledged = buildScaleEvidenceCommandPlan(parseScaleEvidenceArgs(["--yes"]));
  const acknowledged = buildScaleEvidenceCommandPlan(parseScaleEvidenceArgs(["--yes", "--isolated-database"]));
  const seedArgs = (plan) => plan.find((command) => command.id === "query-plan-production-seed")?.args.join(" ") ?? "";
  assert.doesNotMatch(seedArgs(unacknowledged), /--isolated-database/u);
  assert.match(seedArgs(acknowledged), /--yes --isolated-database --cleanup-after/u);
  assert.throws(
    () => assertScaleEvidenceIsolation(parseScaleEvidenceArgs(["--yes"])),
    /requires --isolated-database/u
  );
  assert.doesNotThrow(() => assertScaleEvidenceIsolation(parseScaleEvidenceArgs([
    "--yes",
    "--skip-query-plan-production-seed"
  ])));
});

test("scaleEvidenceCommandLimits preserve multi-hour windows while bounding stalled children", () => {
  const options = parseScaleEvidenceArgs(["--profile", "multi-hour", "--yes"]);
  const commands = buildScaleEvidenceCommandPlan(options);
  const queryPlans = commands.find((command) => command.id === "query-plan-evidence-series");
  const benchmark = commands.find((command) => command.id === "benchmark-soak-series");
  const snapshot = commands.find((command) => command.id === "pre-snapshot");

  assert.equal(
    scaleEvidenceCommandLimits(options, queryPlans).timeoutMs,
    options.queryPlanIterations * options.queryPlanIntervalMs + options.childCommandGraceMs
  );
  assert.equal(
    scaleEvidenceCommandLimits(options, benchmark).timeoutMs,
    options.benchmarkIterations * options.benchmarkIntervalMs + options.childCommandGraceMs
  );
  assert.equal(scaleEvidenceCommandLimits(options, snapshot).timeoutMs, options.childCommandGraceMs);
  assert.equal(scaleEvidenceCommandLimits(options, queryPlans).maxOutputBytes, options.maxCommandOutputBytes);
});

test("buildScaleEvidenceCommandPlan honors skip flags and no-write child artifacts", () => {
  const options = parseScaleEvidenceArgs([
    "--no-write",
    "--skip-post-snapshot",
    "--skip-benchmark-soak",
    "--skip-archive-probe",
    "--skip-query-plan-probe",
    "--skip-query-plan-production-seed"
  ]);
  const plan = buildScaleEvidenceCommandPlan(options);
  const ids = plan.map((command) => command.id);
  const queryPlanArgs = plan.find((command) => command.id === "query-plan-evidence-series")?.args.join(" ") ?? "";

  assert.deepEqual(ids, ["pre-snapshot", "query-plan-evidence-series"]);
  assert.equal(queryPlanArgs.includes("--include-probe"), false);
  assert.equal(queryPlanArgs.includes("--require-production-sized-queries"), false);
  assert.equal(queryPlanArgs.includes("--no-write"), true);
});

test("buildScaleEvidenceCommandPlan adds exact-empty reclaim only when explicitly requested", () => {
  const options = parseScaleEvidenceArgs([
    "--profile",
    "smoke",
    "--yes",
    "--strict",
    "--reclaim-empty-storage"
  ]);
  const plan = buildScaleEvidenceCommandPlan(options);
  const reclaim = plan.find((command) => command.id === "empty-storage-reclaim");

  assert.equal(options.reclaimEmptyStorage, true);
  assert.deepEqual(reclaim?.args, ["run", "db:storage:reclaim-empty", "--", "--yes", "--strict"]);
  assert.ok(plan.findIndex((command) => command.id === "empty-storage-reclaim")
    < plan.findIndex((command) => command.id === "post-snapshot"));
});

test("buildScaleEvidenceCommandPlan adds the explicit physical-storage maintenance sequence", () => {
  const options = parseScaleEvidenceArgs([
    "--profile",
    "smoke",
    "--yes",
    "--strict",
    "--maintain-physical-storage"
  ]);
  const plan = buildScaleEvidenceCommandPlan(options);
  const physicalIds = plan
    .map((command) => command.id)
    .filter((id) => [
      "empty-storage-reclaim",
      "non-empty-storage-compaction",
      "index-storage-rebuild"
    ].includes(id));

  assert.equal(options.maintainPhysicalStorage, true);
  assert.equal(options.reclaimEmptyStorage, true);
  assert.equal(options.compactStorage, true);
  assert.equal(options.reindexStorage, true);
  assert.deepEqual(physicalIds, [
    "empty-storage-reclaim",
    "non-empty-storage-compaction",
    "index-storage-rebuild"
  ]);
  assert.deepEqual(
    plan.find((command) => command.id === "non-empty-storage-compaction")?.args,
    ["run", "db:storage:compact", "--", "--yes", "--strict"]
  );
  assert.deepEqual(
    plan.find((command) => command.id === "index-storage-rebuild")?.args,
    ["run", "db:storage:reindex", "--", "--yes", "--strict"]
  );
  assert.ok(plan.findIndex((command) => command.id === "index-storage-rebuild")
    < plan.findIndex((command) => command.id === "post-snapshot"));
});

test("buildScaleEvidenceCommandPlan keeps dry-run child commands copy-safe", () => {
  const plan = buildScaleEvidenceCommandPlan(parseScaleEvidenceArgs(["--profile", "smoke"]));
  const queryPlanArgs = plan.find((command) => command.id === "query-plan-evidence-series")?.args.join(" ") ?? "";
  const archiveProbeArgs = plan.find((command) => command.id === "retention-archive-probe")?.args.join(" ") ?? "";
  const benchmarkArgs = plan.find((command) => command.id === "benchmark-soak-series")?.args.join(" ") ?? "";

  assert.equal(queryPlanArgs.includes("--include-probe"), true);
  assert.equal(queryPlanArgs.includes("--yes"), false);
  assert.equal(queryPlanArgs.includes("--require-production-sized-queries 1"), true);
  assert.equal(archiveProbeArgs.includes("--yes"), false);
  assert.equal(archiveProbeArgs.includes("--rows 5000 --limit 5000"), true);
  assert.equal(benchmarkArgs.includes("--yes"), false);
  assert.equal(benchmarkArgs.includes("--no-write"), true);
});

test("runScaleEvidence applies profile defaults in dry-run mode without writing artifacts", async () => {
  const report = await runScaleEvidence({
    profile: "smoke",
    startedAt: "2026-06-20T00:00:00.000Z"
  });
  const queryPlanArgs = report.commandPlan
    .find((command) => command.id === "query-plan-evidence-series")
    ?.args.join(" ") ?? "";
  const benchmarkArgs = report.commandPlan
    .find((command) => command.id === "benchmark-soak-series")
    ?.args.join(" ") ?? "";

  assert.equal(report.summary.status, "planned");
  assert.equal(report.writeArtifacts, false);
  assert.equal(report.runManifest.profile, "smoke");
  assert.equal(report.runManifest.estimatedScheduleDelayMs, 0);
  assert.equal(report.runManifest.databaseTarget.redacted, true);
  assert.match(queryPlanArgs, /--iterations 1/);
  assert.match(queryPlanArgs, /--probe-rows 100/);
  assert.match(queryPlanArgs, /--require-production-sized-queries 1/);
  assert.match(benchmarkArgs, /--iterations 1/);
  assert.match(benchmarkArgs, /--batches 2 --batch-size 5 --concurrency 2/);
});

test("buildScaleEvidenceSourceFingerprint changes when pinned content changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-fingerprint-"));
  try {
    await mkdir(join(dir, "source"));
    await writeFile(join(dir, "source", "schema.sql"), "select 1;\n", "utf8");
    const first = await buildScaleEvidenceSourceFingerprint({
      repositoryRoot: dir,
      sourcePaths: ["source"]
    });
    await writeFile(join(dir, "source", "schema.sql"), "select 2;\n", "utf8");
    const second = await buildScaleEvidenceSourceFingerprint({
      repositoryRoot: dir,
      sourcePaths: ["source"]
    });

    assert.equal(first.algorithm, "sha256");
    assert.equal(first.contractVersion, 1);
    assert.match(first.digest, /^[a-f0-9]{64}$/);
    assert.notEqual(first.digest, second.digest);
    assert.equal(first.fileCount, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scale evidence source fingerprint covers the complete API backend and storage tooling", () => {
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("apps/api/src"), true);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("apps/api/schema/baseline"), true);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("tools/database"), true);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("tools/storage"), true);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("package-lock.json"), true);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("apps/api/src/data_connection"), false);
  assert.equal(scaleEvidenceSourceFingerprintPaths.includes("apps/api/src/core/persistence/postgres"), false);
});

test("runScaleEvidence writes start manifest and progress artifacts during execution", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-progress-"));
  try {
    const startedAt = "2026-06-20T01:00:00.000Z";
    const report = await runScaleEvidence({
      profile: "smoke",
      execute: true,
      strict: true,
      writeArtifacts: true,
      outputDir: dir,
      startedAt,
      runCommandFn: async (_command, args) => {
        const summary = args.includes("db:query-plans:evidence")
          ? {
              status: "ok",
              probeStatus: "ok",
              probeCheckedQueries: 37,
              probeAttentionQueries: 0,
              probeResidualRows: 0,
              probeProductionReviewStatus: "ok",
              probeProductionReviewProductionSizedQueries: 36,
              probeProductionReviewRequiredProductionSizedQueries: 1,
              probeProductionReviewCoverageSatisfied: true
            }
          : args.includes("db:query-plans:production-seed")
            ? {
                status: "ok",
                insertedRows: 25004,
                residualRowsBeforeCleanup: 25004,
                cleanupAfterSeedResidualRows: 0,
                residualRows: 0,
                productionReviewStatus: "ok",
                productionReviewProductionSizedQueries: 21,
                productionReviewRequiredProductionSizedQueries: 1,
                productionReviewCoverageSatisfied: true,
                productionReviewAttentionQueries: 0,
                productionReviewCriticalQueries: 0
              }
          : args.includes("db:retention:archive:probe")
            ? {
                status: "ok",
                fixtureFamilies: retentionArchiveProbeFamilyIds.length,
                expectedProbeRowsPerFamily: 5000,
                exportedProbeRows: retentionArchiveProbeFamilyIds.length * 5000,
                residualRows: 0
              }
          : { status: "ok" };
        const parsed = args.includes("db:retention:archive:probe")
          ? { plan: { familyIds: retentionArchiveProbeFamilyIds }, summary }
          : { summary };
        return {
          exitCode: 0,
          stdout: JSON.stringify(parsed),
          stderr: "",
          parsed
        };
      }
    });
    const paths = scaleEvidenceArtifactPaths(dir, startedAt);
    const manifestJson = JSON.parse(await readFile(paths.manifestPath, "utf8"));
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    const indexRows = (await readFile(paths.indexPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(report.summary.status, "ok");
    assert.equal(report.artifacts.manifestPath, paths.manifestPath);
    assert.equal(report.artifacts.progressPath, paths.progressPath);
    assert.equal(manifestJson.runManifest.profile, "smoke");
    assert.deepEqual(manifestJson.runManifest.commandIds, [
      "pre-snapshot",
      "query-plan-evidence-series",
      "query-plan-production-seed",
      "retention-archive-probe",
      "benchmark-soak-series",
      "post-snapshot"
    ]);
    assert.deepEqual(progressRows.map((row) => row.event), [
      "run_started",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "run_completed"
    ]);
    assert.equal(progressRows[1].id, "pre-snapshot");
    assert.equal(progressRows[2].status, "ok");
    assert.equal(progressRows[4].summary.probeProductionReviewProductionSizedQueries, 36);
    assert.equal(progressRows[6].summary.insertedRows, 25004);
    assert.equal(progressRows[8].summary.fixtureFamilies, retentionArchiveProbeFamilyIds.length);
    assert.equal(report.summary.queryPlanProbeProductionReviewSnapshots, 1);
    assert.equal(report.summary.queryPlanProbeProductionReviewProductionSizedQueriesMax, 36);
    assert.equal(report.summary.queryPlanProductionSeedInsertedRows, 25004);
    assert.equal(report.summary.queryPlanProductionSeedCleanupResidualRows, 0);
    assert.equal(report.summary.archiveProbeFamilies, retentionArchiveProbeFamilyIds.length);
    assert.equal(report.summary.archiveProbeExportedRows, retentionArchiveProbeFamilyIds.length * 5000);
    assert.equal(report.summary.archiveProbeResidualRows, 0);
    assert.equal(progressRows.at(-1).status, "ok");
    assert.equal(indexRows[0].manifestPath, paths.manifestPath);
    assert.equal(indexRows[0].progressPath, paths.progressPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runScaleEvidence resumes successful completed child evidence from progress JSONL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-resume-"));
  try {
    const startedAt = "2026-06-20T02:00:00.000Z";
    const initialOptions = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(initialOptions);
    const initialReport = {
      startedAt,
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: initialOptions,
      runManifest: buildScaleEvidenceRunManifest(initialOptions, commands, process.env, testSourceFingerprint),
      commandPlan: commands,
      results: [],
      summary: undefined
    };
    const paths = await writeScaleEvidenceStartArtifacts(initialReport, { outputDir: dir });
    const preSnapshot = commands[0];
    await appendScaleEvidenceProgress(initialReport, paths, "command_started", {
      id: preSnapshot.id,
      description: preSnapshot.description,
      command: preSnapshot.command,
      args: preSnapshot.args
    });
    await appendScaleEvidenceProgress(initialReport, paths, "command_completed", {
      id: preSnapshot.id,
      exitCode: 0,
      status: "ok",
      summary: { status: "ok" }
    });

    const calls = [];
    const report = await runScaleEvidence({
      profile: "smoke",
      execute: true,
      strict: true,
      writeArtifacts: true,
      outputDir: dir,
      resumeStartedAt: startedAt,
      sourceFingerprintFn: testSourceFingerprintFn,
      runCommandFn: async (command, args) => {
        calls.push([command, ...args].join(" "));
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
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(report.startedAt, startedAt);
    assert.equal(report.summary.status, "ok");
    assert.equal(report.summary.executedChecks, 6);
    assert.equal(report.results[0].id, "pre-snapshot");
    assert.equal(report.results[0].resumed, true);
    assert.equal(calls.length, 5);
    assert.match(calls[0], /db:query-plans:evidence/);
    assert.match(calls[1], /db:query-plans:production-seed/);
    assert.match(calls[2], /db:retention:archive:probe/);
    assert.deepEqual(progressRows.map((row) => row.event), [
      "run_started",
      "command_started",
      "command_completed",
      "run_resumed",
      "command_reused",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "command_started",
      "command_completed",
      "run_completed"
    ]);
    assert.deepEqual(progressRows.find((row) => row.event === "run_resumed")?.reusedCommandIds, [
      "pre-snapshot"
    ]);
    assert.equal(progressRows.find((row) => row.event === "command_reused")?.id, "pre-snapshot");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runScaleEvidence refuses to resume when the manifest command plan changed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-resume-mismatch-"));
  try {
    const startedAt = "2026-06-20T02:30:00.000Z";
    const initialOptions = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(initialOptions);
    const initialReport = {
      startedAt,
      strict: false,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: initialOptions,
      runManifest: buildScaleEvidenceRunManifest(initialOptions, commands, process.env, testSourceFingerprint),
      commandPlan: commands,
      results: [],
      summary: undefined
    };
    await writeScaleEvidenceStartArtifacts(initialReport, { outputDir: dir });

    await assert.rejects(
      () => runScaleEvidence({
        profile: "smoke",
        execute: true,
        strict: true,
        writeArtifacts: true,
        outputDir: dir,
        resumeStartedAt: startedAt,
        sourceFingerprintFn: testSourceFingerprintFn,
        runCommandFn: async () => ({
          exitCode: 0,
          stdout: "{\"summary\":{\"status\":\"ok\"}}",
          stderr: "",
          parsed: { summary: { status: "ok" } }
        })
      }),
      /scale evidence resume manifest does not match command plan/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runScaleEvidence stops and reports critical evidence when pinned source drifts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-source-drift-"));
  try {
    const changedFingerprint = { ...testSourceFingerprint, digest: "b".repeat(64) };
    const fingerprints = [testSourceFingerprint, changedFingerprint];
    const calls = [];
    const report = await runScaleEvidence({
      profile: "smoke",
      execute: true,
      strict: true,
      writeArtifacts: true,
      outputDir: dir,
      startedAt: "2026-06-20T03:00:00.000Z",
      sourceFingerprintFn: async () => fingerprints.shift() ?? changedFingerprint,
      runCommandFn: async (command, args) => {
        calls.push([command, ...args].join(" "));
        return {
          exitCode: 0,
          stdout: "{\"summary\":{\"status\":\"ok\"}}",
          stderr: "",
          parsed: { summary: { status: "ok" } }
        };
      }
    });
    const paths = scaleEvidenceArtifactPaths(dir, report.startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(calls.length, 1);
    assert.equal(report.summary.status, "critical");
    assert.equal(report.summary.executedChecks, 1);
    assert.equal(report.sourceIntegrity.status, "critical");
    assert.equal(report.sourceIntegrity.expected.digest, "a".repeat(64));
    assert.equal(report.sourceIntegrity.observed.digest, "b".repeat(64));
    assert.equal(report.results[0].status, "critical");
    assert.equal(progressRows.some((row) => row.event === "source_drift_detected"), true);
    assert.equal(progressRows.at(-1).sourceIntegrityStatus, "critical");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scale evidence wires a live source guard into every running child command", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-live-source-guard-"));
  try {
    const changedFingerprint = { ...testSourceFingerprint, digest: "c".repeat(64) };
    const fingerprints = [testSourceFingerprint, changedFingerprint, changedFingerprint];
    let observedGuardIntervalMs;
    const report = await runScaleEvidence({
      profile: "smoke",
      execute: true,
      strict: true,
      writeArtifacts: true,
      outputDir: dir,
      startedAt: "2026-06-20T03:05:00.000Z",
      sourceFingerprintFn: async () => fingerprints.shift() ?? changedFingerprint,
      runCommandFn: async (_command, _args, limits) => {
        observedGuardIntervalMs = limits.guardIntervalMs;
        await assert.rejects(limits.guardFn, /source or schema changed while pre-snapshot was running/);
        return {
          exitCode: 1,
          stdout: "",
          stderr: "",
          guardFailed: true,
          guardError: "scale evidence source or schema changed while pre-snapshot was running"
        };
      }
    });

    assert.equal(observedGuardIntervalMs, 60_000);
    assert.equal(report.results.length, 1);
    assert.equal(report.sourceIntegrity.status, "critical");
    assert.equal(report.sourceIntegrity.observed.digest, changedFingerprint.digest);
    assert.equal(report.summary.status, "critical");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("strict scale evidence aborts after the first gating child failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-strict-fail-fast-"));
  try {
    const calls = [];
    const report = await runScaleEvidence({
      profile: "smoke",
      execute: true,
      strict: true,
      writeArtifacts: true,
      outputDir: dir,
      startedAt: "2026-06-20T03:15:00.000Z",
      sourceFingerprintFn: testSourceFingerprintFn,
      runCommandFn: async (_command, args) => {
        calls.push(args.join(" "));
        const preSnapshot = args.includes("db:scale:snapshot") && !args.includes("--strict");
        const summary = preSnapshot
          ? { status: "attention" }
          : { status: "critical", findings: [{ severity: "critical", code: "synthetic_failure" }] };
        return {
          exitCode: preSnapshot ? 0 : 1,
          stdout: JSON.stringify({ summary }),
          stderr: "",
          parsed: { summary }
        };
      }
    });
    const paths = scaleEvidenceArtifactPaths(dir, report.startedAt);
    const progressRows = (await readFile(paths.progressPath, "utf8"))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

    assert.equal(calls.length, 2);
    assert.equal(report.results[0].id, "pre-snapshot");
    assert.equal(report.results[0].status, "attention");
    assert.equal(report.results[1].id, "query-plan-evidence-series");
    assert.equal(report.results[1].status, "critical");
    assert.equal(report.summary.status, "critical");
    assert.equal(progressRows.filter((row) => row.event === "run_aborted").length, 1);
    assert.equal(progressRows.find((row) => row.event === "run_aborted")?.reason, "strict_child_not_ok");
    assert.equal(progressRows.find((row) => row.event === "run_aborted")?.id, "query-plan-evidence-series");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runScaleEvidence refuses to resume when pinned source changed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-scale-resume-source-drift-"));
  try {
    const startedAt = "2026-06-20T03:30:00.000Z";
    const initialOptions = parseScaleEvidenceArgs([
      "--profile",
      "smoke",
      "--yes",
      "--strict",
      "--output-dir",
      dir
    ]);
    const commands = buildScaleEvidenceCommandPlan(initialOptions);
    const initialReport = {
      startedAt,
      strict: true,
      execute: true,
      writeArtifacts: true,
      outputDir: dir,
      options: initialOptions,
      runManifest: buildScaleEvidenceRunManifest(initialOptions, commands, process.env, testSourceFingerprint),
      commandPlan: commands,
      results: [],
      summary: undefined
    };
    await writeScaleEvidenceStartArtifacts(initialReport, { outputDir: dir });

    await assert.rejects(
      () => runScaleEvidence({
        profile: "smoke",
        execute: true,
        strict: true,
        writeArtifacts: true,
        outputDir: dir,
        resumeStartedAt: startedAt,
        sourceFingerprintFn: async () => ({ ...testSourceFingerprint, digest: "b".repeat(64) }),
        runCommandFn: async () => {
          throw new Error("command must not run after source drift");
        }
      }),
      /source fingerprint does not match current source and schema/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
