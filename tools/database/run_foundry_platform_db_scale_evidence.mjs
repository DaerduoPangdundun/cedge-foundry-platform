import { createHash } from "node:crypto";
import { appendFile, lstat, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES,
  DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
  runBoundedChildCommand
} from "./bounded_child_process.mjs";

import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

export const defaultScaleEvidenceOptions = {
  profile: "review",
  outputDir: "artifacts/db-scale-evidence",
  queryPlanIterations: 12,
  queryPlanIntervalMs: 300_000,
  queryPlanProbeRows: 10_000,
  queryPlanMinActualRows: 10,
  queryPlanProductionReviewRequiredQueries: 1,
  queryPlanProductionSeedRows: 100_000,
  queryPlanProductionSeedMinRows: 100_000,
  benchmarkIterations: 12,
  benchmarkIntervalMs: 300_000,
  benchmarkProfile: "mixed-object-file",
  benchmarkBatches: 24,
  benchmarkBatchSize: 50,
  benchmarkConcurrency: 6,
  benchmarkNamespace: "postgres-benchmark-soak",
  benchmarkOrganizationId: "benchmark",
  benchmarkSpaceId: "postgres",
  archiveRows: 5_000,
  archiveLimitRows: 5_000,
  minOperationsPerSecond: 100,
  minTotalOperations: 100,
  minSeriesTotalOperations: 100_000,
  minWorkerCount: 6,
  childCommandGraceMs: 30 * 60 * 1_000,
  maxCommandOutputBytes: DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES
};

export const scaleEvidenceProfiles = {
  smoke: {
    queryPlanIterations: 1,
    queryPlanIntervalMs: 0,
    queryPlanProbeRows: 100,
    queryPlanMinActualRows: 10,
    queryPlanProductionSeedRows: 1_000,
    queryPlanProductionSeedMinRows: 1_000,
    benchmarkIterations: 1,
    benchmarkIntervalMs: 0,
    benchmarkBatches: 2,
    benchmarkBatchSize: 5,
    benchmarkConcurrency: 2,
    minOperationsPerSecond: 1,
    minTotalOperations: 50,
    minSeriesTotalOperations: 50,
    minWorkerCount: 2
  },
  review: {},
  "multi-hour": {
    queryPlanIterations: 36,
    queryPlanIntervalMs: 300_000,
    benchmarkIterations: 36,
    benchmarkIntervalMs: 300_000,
    minSeriesTotalOperations: 200_000
  }
};

export const scaleEvidenceSourceFingerprintPaths = [
  "apps/api/schema/baseline",
  "apps/api/src",
  "packages/shared/src",
  "tools/database",
  "tools/storage",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "apps/api/package.json",
  "apps/api/tsconfig.json"
];

const scaleEvidenceRepositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const maxScaleEvidenceFingerprintFiles = 20_000;
const maxScaleEvidenceFingerprintFileBytes = 64 * 1024 * 1024;
const maxScaleEvidenceFingerprintTotalBytes = 1024 * 1024 * 1024;

async function collectScaleEvidenceFingerprintFiles(root, sourcePath, files) {
  const absolutePath = resolve(root, sourcePath);
  const metadata = await lstat(absolutePath);
  if (metadata.isSymbolicLink()) {
    throw new Error(`scale evidence source fingerprint refuses symbolic link: ${sourcePath}`);
  }
  if (metadata.isFile()) {
    files.push(absolutePath);
    return;
  }
  if (!metadata.isDirectory()) {
    throw new Error(`scale evidence source fingerprint requires regular files or directories: ${sourcePath}`);
  }
  const entries = await readdir(absolutePath, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const childPath = join(absolutePath, entry.name);
    const repositoryPath = relative(root, childPath).replaceAll("\\", "/");
    if (entry.isSymbolicLink()) {
      throw new Error(`scale evidence source fingerprint refuses symbolic link: ${repositoryPath}`);
    }
    if (entry.isDirectory()) {
      await collectScaleEvidenceFingerprintFiles(root, repositoryPath, files);
    } else if (entry.isFile()) {
      files.push(childPath);
    } else {
      throw new Error(`scale evidence source fingerprint requires regular files: ${repositoryPath}`);
    }
    if (files.length > maxScaleEvidenceFingerprintFiles) {
      throw new Error(`scale evidence source fingerprint exceeds ${maxScaleEvidenceFingerprintFiles} files`);
    }
  }
}

export async function buildScaleEvidenceSourceFingerprint(options = {}) {
  const root = resolve(options.repositoryRoot ?? scaleEvidenceRepositoryRoot);
  const sourcePaths = options.sourcePaths ?? scaleEvidenceSourceFingerprintPaths;
  const files = [];
  for (const sourcePath of sourcePaths) {
    await collectScaleEvidenceFingerprintFiles(root, sourcePath, files);
  }
  files.sort((left, right) => relative(root, left).localeCompare(relative(root, right)));
  if (!files.length) throw new Error("scale evidence source fingerprint has no files");

  const hash = createHash("sha256");
  hash.update("foundry-scale-evidence-source-v1\0");
  let totalBytes = 0;
  for (const file of files) {
    const repositoryPath = relative(root, file).replaceAll("\\", "/");
    if (repositoryPath.startsWith("../") || repositoryPath === "..") {
      throw new Error(`scale evidence source fingerprint escaped repository root: ${repositoryPath}`);
    }
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink()) {
      throw new Error(`scale evidence source fingerprint requires a regular file: ${repositoryPath}`);
    }
    if (before.size > maxScaleEvidenceFingerprintFileBytes) {
      throw new Error(`scale evidence source fingerprint file exceeds byte budget: ${repositoryPath}`);
    }
    totalBytes += before.size;
    if (totalBytes > maxScaleEvidenceFingerprintTotalBytes) {
      throw new Error(`scale evidence source fingerprint exceeds ${maxScaleEvidenceFingerprintTotalBytes} bytes`);
    }
    const contents = await readFile(file);
    const after = await lstat(file);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || contents.byteLength !== after.size) {
      throw new Error(`scale evidence source changed while fingerprinting: ${repositoryPath}`);
    }
    hash.update(repositoryPath);
    hash.update("\0");
    hash.update(String(contents.byteLength));
    hash.update("\0");
    hash.update(contents);
    hash.update("\0");
  }
  return {
    algorithm: "sha256",
    contractVersion: 1,
    digest: hash.digest("hex"),
    fileCount: files.length,
    totalBytes,
    paths: [...sourcePaths]
  };
}

function printHelp() {
  console.log([
    "Foundry PostgreSQL scale evidence run",
    "",
    "Usage:",
    "  npm run db:scale:evidence",
    "  npm run db:scale:evidence -- --yes --strict",
    "  npm run db:scale:evidence -- --profile smoke --yes --strict",
    "  npm run db:scale:evidence -- --profile multi-hour --yes --strict",
    "  npm run db:scale:evidence -- --profile multi-hour --yes --strict --database-only-snapshots",
    "  npm run db:scale:evidence -- --profile multi-hour --yes --strict --resume-started-at 2026-06-20T00:00:00.000Z",
    "  npm run db:scale:evidence -- --yes --strict --query-plan-iterations 12 --benchmark-iterations 12 --interval-ms 300000",
    "  npm run db:scale:evidence -- --yes --strict --benchmark-batches 24 --benchmark-batch-size 50 --benchmark-concurrency 6",
    "  npm run db:scale:evidence -- --yes --strict --archive-rows 5000 --archive-limit 5000",
    "  npm run db:scale:evidence -- --profile smoke --yes --strict --maintain-physical-storage",
    "  npm run db:scale:evidence -- --yes --output-dir artifacts/db-scale-evidence",
    "  npm run db:scale:evidence -- --no-write",
    "  npm run db:scale:evidence:status",
    "  npm run db:scale:evidence:status -- --strict",
    "  npm run db:scale:evidence:status -- --stale-grace-ms 1800000",
    "  npm run db:scale:evidence:status -- --stale-after-ms 7200000",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-within-ms 86400000",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-min-query-plan-iterations 36 --require-completed-min-series-total-operations 200000",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-min-query-plan-probe-production-review-sized-queries 1",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-min-query-plan-production-seed-rows 100000",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-min-production-review-sized-queries 1",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-max-benchmark-cleanup-residual-rows 0",
    "  npm run db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-min-archive-probe-families 17 --require-completed-min-archive-probe-rows 85000 --require-completed-max-archive-probe-residual-rows 0",
    "  npm run db:scale:evidence -- --mark-interrupted --started-at 2026-06-20T00:00:00.000Z",
    "  npm run db:scale:evidence:help",
    "  npm run db:scale:evidence:test",
    "",
    "Behavior:",
    "  Defaults to dry-run and prints the composed production-duration evidence plan.",
    "  Profiles: smoke is a one-window live proof, review is the default scheduled review window, multi-hour is a 36-window long soak.",
    "  With --yes, runs a pre snapshot, query-plan evidence series, archive/export probe, benchmark soak series, and post snapshot.",
    "  --database-only-snapshots keeps isolated-database evidence scoped to PostgreSQL by omitting host Docker and production backup checks from its pre/post snapshots; those remain separate operational gates.",
    "  --isolated-database is required before the persistent production-sized seed is allowed; it is an explicit assertion that the target is a disposable evidence database, not production.",
    "  Query-plan evidence includes the rollback-scoped high-cardinality probe, production-review fixture proof, and cleanup-after production seed proof unless their skip flags are supplied.",
    "  Archive/export probe covers every non-core retention family, records exported probe rows, and must leave zero residual rows.",
    "  Benchmark soak writes only in the benchmark tenant and namespace and delegates cleanup proof to db:benchmark:soak.",
    "  --maintain-physical-storage explicitly runs empty reclaim, heap/TOAST compaction, and B-tree/GIN rebuild before the post snapshot; it is never implicit.",
    "  --reclaim-empty-storage, --compact-storage, and --reindex-storage remain available as granular opt-ins.",
    "  Execution pins a SHA-256 fingerprint of storage source, schema, tooling, manifests, and lockfiles, and verifies it after every top-level evidence command.",
    "  Source drift stops the run immediately and makes the evidence critical; an unpinned or mismatched run cannot be resumed.",
    "  Execution writes a start manifest, progress JSONL, unified report, latest.json, and index.jsonl so long-horizon evidence can be reviewed even after interrupted runs.",
    "  Use --resume-started-at with the original output directory and command options to reuse successful command_completed progress rows and run only missing child evidence when its source fingerprint still matches.",
    "  Every child command has a schedule-aware deadline and a shared stdout/stderr byte budget.",
    "  Use --mark-interrupted --started-at <ISO> to explicitly close an open run after a manual stop.",
    "  Use --status to summarize latest, completed, running, and interrupted scale evidence artifacts without touching PostgreSQL.",
    "  Status also surfaces nested query-plan evidence and benchmark soak series progress when child artifacts exist.",
    "  Status treats open runs as running until startedAt + estimated scheduled delay + stale grace; --stale-after-ms can override that deadline.",
    "  Status can require recent completed evidence with --require-completed-within-ms and optional --require-completed-profile.",
    "  Required completed evidence must also meet the selected profile's minimum windows, intervals, query-plan probe production-review proof, production seed proof, archive/export proof, benchmark thresholds, zero cleanup residual rows, and optional production-data review coverage unless stricter --require-completed-min-* values are supplied.",
    "",
    "Exit codes:",
    "  0  Evidence plan or run completed. With --strict, every child evidence summary stayed ok/ready/planned/noop.",
    "  1  With --strict, one or more child commands failed, lacked JSON evidence, or reported critical/attention findings.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL when --yes is supplied."
  ].join("\n"));
}

export function parseScaleEvidenceStatusArgs(args) {
  const requireCompletedProfile = stringArg(args, "--require-completed-profile", undefined);
  const profileMinimums = scaleEvidenceProfileMinimums(requireCompletedProfile);
  return {
    status: args.includes("--status"),
    strict: args.includes("--strict"),
    outputDir: stringArg(args, "--output-dir", defaultScaleEvidenceOptions.outputDir),
    limit: positiveIntegerArg(args, "--limit", 5, 100),
    staleGraceMs: nonNegativeIntegerArg(args, "--stale-grace-ms", 1_800_000, 604_800_000),
    staleAfterMs: optionalNonNegativeIntegerArg(args, "--stale-after-ms", 604_800_000),
    clockSkewToleranceMs: positiveIntegerArg(
      args,
      "--clock-skew-tolerance-minutes",
      DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS / 60_000,
      60
    ) * 60_000,
    requireCompletedWithinMs: optionalNonNegativeIntegerArg(args, "--require-completed-within-ms", 31_536_000_000),
    requireCompletedProfile,
    requireCompletedMinQueryPlanIterations: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-iterations",
      profileMinimums?.queryPlanIterations,
      10_000
    ),
    requireCompletedMinQueryPlanIntervalMs: nonNegativeIntegerArg(
      args,
      "--require-completed-min-query-plan-interval-ms",
      profileMinimums?.queryPlanIntervalMs,
      86_400_000
    ),
    requireCompletedMinQueryPlanRows: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-rows",
      profileMinimums?.queryPlanProbeRows,
      100_000
    ),
    requireCompletedMinQueryPlanActualRows: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-actual-rows",
      profileMinimums?.queryPlanMinActualRows,
      100_000
    ),
    requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-probe-production-review-sized-queries",
      profileMinimums?.queryPlanProductionReviewRequiredQueries,
      10_000
    ),
    requireCompletedMinQueryPlanProductionSeedRows: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-production-seed-rows",
      profileMinimums?.queryPlanProductionSeedRows,
      1_000_000
    ),
    requireCompletedMinQueryPlanProductionSeedReviewSizedQueries: positiveIntegerArg(
      args,
      "--require-completed-min-query-plan-production-seed-review-sized-queries",
      profileMinimums?.queryPlanProductionReviewRequiredQueries,
      10_000
    ),
    requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows: nonNegativeIntegerArg(
      args,
      "--require-completed-max-query-plan-production-seed-cleanup-residual-rows",
      profileMinimums?.queryPlanProductionSeedCleanupResidualRowsMax,
      1_000_000_000
    ),
    requireCompletedMinBenchmarkIterations: positiveIntegerArg(
      args,
      "--require-completed-min-benchmark-iterations",
      profileMinimums?.benchmarkIterations,
      10_000
    ),
    requireCompletedMinBenchmarkIntervalMs: nonNegativeIntegerArg(
      args,
      "--require-completed-min-benchmark-interval-ms",
      profileMinimums?.benchmarkIntervalMs,
      86_400_000
    ),
    requireCompletedMinBenchmarkBatches: positiveIntegerArg(
      args,
      "--require-completed-min-benchmark-batches",
      profileMinimums?.benchmarkBatches,
      10_000
    ),
    requireCompletedMinBenchmarkBatchSize: positiveIntegerArg(
      args,
      "--require-completed-min-benchmark-batch-size",
      profileMinimums?.benchmarkBatchSize,
      100_000
    ),
    requireCompletedMinBenchmarkConcurrency: positiveIntegerArg(
      args,
      "--require-completed-min-benchmark-concurrency",
      profileMinimums?.benchmarkConcurrency,
      256
    ),
    requireCompletedMinSeriesTotalOperations: positiveIntegerArg(
      args,
      "--require-completed-min-series-total-operations",
      profileMinimums?.minSeriesTotalOperations,
      1_000_000_000
    ),
    requireCompletedMinWorkerCount: positiveIntegerArg(
      args,
      "--require-completed-min-worker-count",
      profileMinimums?.minWorkerCount,
      10_000
    ),
    requireCompletedMaxBenchmarkCleanupResidualRows: nonNegativeIntegerArg(
      args,
      "--require-completed-max-benchmark-cleanup-residual-rows",
      profileMinimums?.benchmarkCleanupResidualRowsMax,
      1_000_000_000
    ),
    requireCompletedMinArchiveProbeFamilies: positiveIntegerArg(
      args,
      "--require-completed-min-archive-probe-families",
      profileMinimums?.archiveProbeFamilies,
      10_000
    ),
    requireCompletedMinArchiveProbeRows: positiveIntegerArg(
      args,
      "--require-completed-min-archive-probe-rows",
      profileMinimums?.archiveProbeExportedRows,
      1_000_000_000
    ),
    requireCompletedMaxArchiveProbeResidualRows: nonNegativeIntegerArg(
      args,
      "--require-completed-max-archive-probe-residual-rows",
      profileMinimums?.archiveProbeResidualRowsMax,
      1_000_000_000
    ),
    requireCompletedMinProductionReviewSizedQueries: nonNegativeIntegerArg(
      args,
      "--require-completed-min-production-review-sized-queries",
      undefined,
      10_000
    )
  };
}

export function parseScaleEvidenceInterruptionArgs(args) {
  return {
    markInterrupted: args.includes("--mark-interrupted"),
    strict: args.includes("--strict"),
    outputDir: stringArg(args, "--output-dir", defaultScaleEvidenceOptions.outputDir),
    startedAt: stringArg(args, "--started-at", stringArg(args, "--resume-started-at", undefined)),
    reason: stringArg(args, "--reason", "manual stop")
  };
}

function scaleEvidenceProfileOptions(profile) {
  const selected = scaleEvidenceProfiles[profile];
  if (!selected) {
    throw new Error(`unsupported scale evidence profile: ${profile}`);
  }
  return {
    ...defaultScaleEvidenceOptions,
    ...selected,
    profile
  };
}

export function scaleEvidenceProfileMinimums(profile) {
  if (!profile || !scaleEvidenceProfiles[profile]) return undefined;
  const options = scaleEvidenceProfileOptions(profile);
  return {
    profile,
    queryPlanIterations: options.queryPlanIterations,
    queryPlanIntervalMs: options.queryPlanIntervalMs,
    queryPlanProbeRows: options.queryPlanProbeRows,
    queryPlanMinActualRows: options.queryPlanMinActualRows,
    queryPlanProductionReviewRequiredQueries: options.queryPlanProductionReviewRequiredQueries,
    queryPlanProductionSeedRows: options.queryPlanProductionSeedRows,
    queryPlanProductionSeedMinRows: options.queryPlanProductionSeedMinRows,
    queryPlanProductionSeedCleanupResidualRowsMax: 0,
    benchmarkIterations: options.benchmarkIterations,
    benchmarkIntervalMs: options.benchmarkIntervalMs,
    benchmarkBatches: options.benchmarkBatches,
    benchmarkBatchSize: options.benchmarkBatchSize,
    benchmarkConcurrency: options.benchmarkConcurrency,
    minSeriesTotalOperations: options.minSeriesTotalOperations,
    minWorkerCount: options.minWorkerCount,
    benchmarkCleanupResidualRowsMax: 0,
    archiveProbeFamilies: retentionArchiveProbeFamilyIds.length,
    archiveProbeExportedRows: options.archiveRows * retentionArchiveProbeFamilyIds.length,
    archiveProbeResidualRowsMax: 0
  };
}

function configuredDatabaseUrl(env = process.env) {
  if (typeof env.FOUNDRY_DATABASE_URL === "string" && env.FOUNDRY_DATABASE_URL.trim()) {
    return { source: "FOUNDRY_DATABASE_URL", value: env.FOUNDRY_DATABASE_URL.trim() };
  }
  if (typeof env.DATABASE_URL === "string" && env.DATABASE_URL.trim()) {
    return { source: "DATABASE_URL", value: env.DATABASE_URL.trim() };
  }
  return undefined;
}

export function describeScaleEvidenceDatabaseTarget(env = process.env) {
  const configured = configuredDatabaseUrl(env);
  if (!configured) {
    return {
      source: "not_configured",
      configured: false,
      redacted: true
    };
  }
  try {
    const url = new URL(configured.value);
    return {
      source: configured.source,
      configured: true,
      redacted: true,
      protocol: url.protocol.replace(/:$/, ""),
      host: url.hostname,
      port: url.port || undefined,
      database: url.pathname.replace(/^\/+/, "") || undefined,
      sslmode: url.searchParams.get("sslmode") || undefined
    };
  } catch {
    return {
      source: configured.source,
      configured: true,
      redacted: true,
      parseError: "invalid_url"
    };
  }
}

function estimateSeriesScheduleDelayMs(iterations, intervalMs) {
  const safeIterations = Math.max(0, Number(iterations) || 0);
  const safeIntervalMs = Math.max(0, Number(intervalMs) || 0);
  return Math.max(0, safeIterations - 1) * safeIntervalMs;
}

export function estimateScaleEvidenceScheduleDelayMs(options) {
  return estimateSeriesScheduleDelayMs(options.queryPlanIterations, options.queryPlanIntervalMs)
    + estimateSeriesScheduleDelayMs(options.benchmarkIterations, options.benchmarkIntervalMs);
}

export function buildScaleEvidenceRunManifest(options, commands, env = process.env, sourceFingerprint) {
  const estimatedScheduleDelayMs = estimateScaleEvidenceScheduleDelayMs(options);
  const artifactsRoot = resolve(options.outputDir ?? defaultScaleEvidenceOptions.outputDir);
  return {
    profile: options.profile,
    execute: Boolean(options.execute),
    strict: Boolean(options.strict),
    writeArtifacts: Boolean(options.writeArtifacts),
    snapshotScope: options.databaseOnlySnapshots ? "database_only" : "database_and_host",
    estimatedScheduleDelayMs,
    estimatedScheduleDelayMinutes: Math.round((estimatedScheduleDelayMs / 60_000) * 100) / 100,
    databaseTarget: describeScaleEvidenceDatabaseTarget(env),
    commandCount: commands.length,
    commandIds: commands.map((command) => command.id),
    sourceFingerprint,
    artifacts: {
      enabled: Boolean(options.writeArtifacts),
      root: artifactsRoot,
      snapshots: join(artifactsRoot, "snapshots"),
      queryPlans: join(artifactsRoot, "query-plans"),
      archiveProbe: join(artifactsRoot, "archive-probe"),
      benchmarkSoak: join(artifactsRoot, "benchmark-soak")
    },
    windows: {
      queryPlans: {
        enabled: !options.skipQueryPlans,
        iterations: options.queryPlanIterations,
        intervalMs: options.queryPlanIntervalMs,
        highCardinalityProbe: !options.skipQueryPlanProbe,
        probeRows: options.queryPlanProbeRows,
        minActualRows: options.queryPlanMinActualRows,
        productionReviewProof: !options.skipQueryPlanProbe,
        requiredProductionSizedQueries: options.queryPlanProductionReviewRequiredQueries,
        productionSeedProof: !options.skipQueryPlanProductionSeed,
        productionSeedRows: options.queryPlanProductionSeedRows,
        productionSeedMinRows: options.queryPlanProductionSeedMinRows,
        productionSeedCleanupProof: !options.skipQueryPlanProductionSeed,
        productionSeedMaxCleanupResidualRows: 0,
        allowSeqscan: Boolean(options.allowSeqscan)
      },
      archiveProbe: {
        enabled: !options.skipArchiveProbe,
        familyCount: retentionArchiveProbeFamilyIds.length,
        familyIds: retentionArchiveProbeFamilyIds,
        rows: options.archiveRows,
        limitRows: options.archiveLimitRows,
        minExportedRows: Math.min(options.archiveRows, options.archiveLimitRows) * retentionArchiveProbeFamilyIds.length,
        maxResidualRows: 0
      },
      benchmarkSoak: {
        enabled: !options.skipBenchmarkSoak,
        iterations: options.benchmarkIterations,
        intervalMs: options.benchmarkIntervalMs,
        profile: options.benchmarkProfile,
        batches: options.benchmarkBatches,
        batchSize: options.benchmarkBatchSize,
        concurrency: options.benchmarkConcurrency,
        namespace: options.benchmarkNamespace,
        organizationId: options.benchmarkOrganizationId,
        spaceId: options.benchmarkSpaceId,
        minOperationsPerSecond: options.minOperationsPerSecond,
        minTotalOperations: options.minTotalOperations,
        minSeriesTotalOperations: options.minSeriesTotalOperations,
        minWorkerCount: options.minWorkerCount,
        cleanupProof: !options.skipBenchmarkSoak,
        maxCleanupResidualRows: 0
      }
    }
  };
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

function numberArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(value, max) : fallback;
}

function nonNegativeIntegerArg(args, name, fallback, max = 86_400_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function optionalNonNegativeIntegerArg(args, name, max = 86_400_000) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : undefined;
}

export function parseScaleEvidenceArgs(args) {
  const profile = stringArg(args, "--profile", defaultScaleEvidenceOptions.profile);
  const profileOptions = scaleEvidenceProfileOptions(profile);
  const intervalMs = nonNegativeIntegerArg(args, "--interval-ms", profileOptions.queryPlanIntervalMs);
  const execute = args.includes("--yes");
  const maintainPhysicalStorage = args.includes("--maintain-physical-storage");
  return {
    profile,
    execute,
    strict: args.includes("--strict"),
    writeArtifacts: execute && !args.includes("--no-write"),
    outputDir: stringArg(args, "--output-dir", profileOptions.outputDir),
    resumeStartedAt: stringArg(args, "--resume-started-at", undefined),
    skipPreSnapshot: args.includes("--skip-pre-snapshot"),
    skipPostSnapshot: args.includes("--skip-post-snapshot"),
    databaseOnlySnapshots: args.includes("--database-only-snapshots"),
    isolatedDatabase: args.includes("--isolated-database"),
    skipQueryPlans: args.includes("--skip-query-plans"),
    skipQueryPlanProbe: args.includes("--skip-query-plan-probe"),
    skipQueryPlanProductionSeed: args.includes("--skip-query-plan-production-seed"),
    skipArchiveProbe: args.includes("--skip-archive-probe"),
    skipBenchmarkSoak: args.includes("--skip-benchmark-soak"),
    maintainPhysicalStorage,
    reclaimEmptyStorage: maintainPhysicalStorage || args.includes("--reclaim-empty-storage"),
    compactStorage: maintainPhysicalStorage || args.includes("--compact-storage"),
    reindexStorage: maintainPhysicalStorage || args.includes("--reindex-storage"),
    allowSeqscan: args.includes("--allow-seqscan"),
    queryPlanIterations: positiveIntegerArg(
      args,
      "--query-plan-iterations",
      profileOptions.queryPlanIterations,
      10_000
    ),
    queryPlanIntervalMs: nonNegativeIntegerArg(args, "--query-plan-interval-ms", intervalMs),
    queryPlanProbeRows: positiveIntegerArg(
      args,
      "--query-plan-rows",
      profileOptions.queryPlanProbeRows,
      100_000
    ),
    queryPlanMinActualRows: positiveIntegerArg(
      args,
      "--query-plan-min-actual-rows",
      profileOptions.queryPlanMinActualRows,
      100_000
    ),
    queryPlanProductionReviewRequiredQueries: positiveIntegerArg(
      args,
      "--query-plan-require-production-sized-queries",
      profileOptions.queryPlanProductionReviewRequiredQueries,
      1_000
    ),
    queryPlanProductionSeedRows: positiveIntegerArg(
      args,
      "--query-plan-production-seed-rows",
      profileOptions.queryPlanProductionSeedRows,
      1_000_000
    ),
    queryPlanProductionSeedMinRows: positiveIntegerArg(
      args,
      "--query-plan-production-seed-min-rows",
      profileOptions.queryPlanProductionSeedMinRows,
      1_000_000
    ),
    benchmarkIterations: positiveIntegerArg(
      args,
      "--benchmark-iterations",
      profileOptions.benchmarkIterations,
      10_000
    ),
    benchmarkIntervalMs: nonNegativeIntegerArg(args, "--benchmark-interval-ms", intervalMs),
    benchmarkProfile: stringArg(args, "--benchmark-profile", profileOptions.benchmarkProfile),
    benchmarkBatches: positiveIntegerArg(args, "--benchmark-batches", profileOptions.benchmarkBatches, 10_000),
    benchmarkBatchSize: positiveIntegerArg(
      args,
      "--benchmark-batch-size",
      profileOptions.benchmarkBatchSize,
      100_000
    ),
    benchmarkConcurrency: positiveIntegerArg(
      args,
      "--benchmark-concurrency",
      profileOptions.benchmarkConcurrency,
      256
    ),
    benchmarkNamespace: stringArg(args, "--benchmark-namespace", profileOptions.benchmarkNamespace),
    benchmarkOrganizationId: stringArg(
      args,
      "--benchmark-organization-id",
      profileOptions.benchmarkOrganizationId
    ),
    benchmarkSpaceId: stringArg(args, "--benchmark-space-id", profileOptions.benchmarkSpaceId),
    archiveRows: positiveIntegerArg(args, "--archive-rows", profileOptions.archiveRows, 1_000_000),
    archiveLimitRows: positiveIntegerArg(args, "--archive-limit", profileOptions.archiveLimitRows, 1_000_000),
    minOperationsPerSecond: numberArg(
      args,
      "--min-ops-per-second",
      profileOptions.minOperationsPerSecond
    ),
    minTotalOperations: positiveIntegerArg(
      args,
      "--min-total-operations",
      profileOptions.minTotalOperations,
      100_000_000
    ),
    minSeriesTotalOperations: positiveIntegerArg(
      args,
      "--min-series-total-operations",
      profileOptions.minSeriesTotalOperations,
      1_000_000_000
    ),
    minWorkerCount: positiveIntegerArg(args, "--min-worker-count", profileOptions.minWorkerCount, 10_000),
    childCommandGraceMs: positiveIntegerArg(
      args,
      "--child-command-grace-ms",
      profileOptions.childCommandGraceMs,
      24 * 60 * 60 * 1_000
    ),
    maxCommandOutputBytes: positiveIntegerArg(
      args,
      "--max-command-output-bytes",
      profileOptions.maxCommandOutputBytes,
      256 * 1024 * 1024
    )
  };
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function npmRunArgs(script, forwardedArgs = []) {
  return ["run", script, ...(forwardedArgs.length ? ["--", ...forwardedArgs] : [])];
}

function evidenceCommand(id, description, script, args = []) {
  return {
    id,
    description,
    command: npmExecutable(),
    args: npmRunArgs(script, args)
  };
}

function childOutputDir(options, name) {
  return join(options.outputDir, name);
}

function artifactArgs(options, name) {
  return options.writeArtifacts
    ? ["--output-dir", childOutputDir(options, name)]
    : ["--no-write"];
}

function snapshotArgs(options, snapshotOptions = {}) {
  const strict = snapshotOptions.strict ?? options.strict;
  return [
    ...(strict ? ["--strict"] : []),
    ...(options.databaseOnlySnapshots ? ["--skip-docker", "--skip-backup"] : []),
    ...artifactArgs(options, "snapshots")
  ];
}

function queryPlanEvidenceArgs(options) {
  const args = [
    "--iterations",
    String(options.queryPlanIterations),
    "--interval-ms",
    String(options.queryPlanIntervalMs),
    ...artifactArgs(options, "query-plans")
  ];
  if (options.strict) args.push("--strict");
  if (options.allowSeqscan) args.push("--allow-seqscan");
  if (!options.skipQueryPlanProbe) {
    args.push("--include-probe");
    if (options.execute) args.push("--yes");
    args.push(
      "--probe-rows",
      String(options.queryPlanProbeRows),
      "--min-actual-rows",
      String(options.queryPlanMinActualRows),
      "--require-production-sized-queries",
      String(options.queryPlanProductionReviewRequiredQueries)
    );
  }
  return args;
}

function queryPlanProductionSeedArgs(options) {
  return [
    ...(options.execute ? ["--yes"] : []),
    ...(options.isolatedDatabase ? ["--isolated-database"] : []),
    "--cleanup-after",
    "--rows",
    String(options.queryPlanProductionSeedRows),
    "--production-min-rows",
    String(options.queryPlanProductionSeedMinRows),
    "--require-production-sized-queries",
    String(options.queryPlanProductionReviewRequiredQueries),
    ...(options.allowSeqscan ? ["--allow-seqscan"] : [])
  ];
}

function benchmarkSoakArgs(options) {
  return [
    ...(options.execute ? ["--yes"] : []),
    ...(options.strict ? ["--strict"] : []),
    "--iterations",
    String(options.benchmarkIterations),
    "--interval-ms",
    String(options.benchmarkIntervalMs),
    "--profile",
    options.benchmarkProfile,
    "--batches",
    String(options.benchmarkBatches),
    "--batch-size",
    String(options.benchmarkBatchSize),
    "--concurrency",
    String(options.benchmarkConcurrency),
    "--namespace",
    options.benchmarkNamespace,
    "--organization-id",
    options.benchmarkOrganizationId,
    "--space-id",
    options.benchmarkSpaceId,
    "--min-ops-per-second",
    String(options.minOperationsPerSecond),
    "--min-total-operations",
    String(options.minTotalOperations),
    "--min-series-total-operations",
    String(options.minSeriesTotalOperations),
    "--min-worker-count",
    String(options.minWorkerCount),
    ...artifactArgs(options, "benchmark-soak")
  ];
}

function archiveProbeArgs(options) {
  return [
    ...(options.execute ? ["--yes"] : []),
    ...(options.strict ? ["--strict"] : []),
    "--rows",
    String(options.archiveRows),
    "--limit",
    String(options.archiveLimitRows),
    ...(options.writeArtifacts ? ["--output-dir", childOutputDir(options, "archive-probe")] : [])
  ];
}

export function assertScaleEvidenceIsolation(options) {
  if (options.execute && !options.skipQueryPlanProductionSeed && !options.isolatedDatabase) {
    throw new Error("executing production-sized scale evidence requires --isolated-database unless the persistent seed is explicitly skipped");
  }
}

export function buildScaleEvidenceCommandPlan(options) {
  const commands = [];
  if (!options.skipPreSnapshot) {
    commands.push(evidenceCommand(
      "pre-snapshot",
      "non-gating pre-run lightweight storage posture",
      "db:scale:snapshot",
      snapshotArgs(options, { strict: false })
    ));
  }
  if (!options.skipQueryPlans) {
    commands.push(evidenceCommand(
      "query-plan-evidence-series",
      "production-duration query-plan status and high-cardinality probe evidence with production-review proof",
      "db:query-plans:evidence",
      queryPlanEvidenceArgs(options)
    ));
    if (!options.skipQueryPlanProductionSeed) {
      commands.push(evidenceCommand(
        "query-plan-production-seed",
        "persistent production-sized query-plan proof with same-run cleanup",
        "db:query-plans:production-seed",
        queryPlanProductionSeedArgs(options)
      ));
    }
  }
  if (!options.skipArchiveProbe) {
    commands.push(evidenceCommand(
      "retention-archive-probe",
      "full non-core retention archive/export proof with zero residual rows",
      "db:retention:archive:probe",
      archiveProbeArgs(options)
    ));
  }
  if (!options.skipBenchmarkSoak) {
    commands.push(evidenceCommand(
      "benchmark-soak-series",
      "production-duration mixed object/file write soak with cleanup proof",
      "db:benchmark:soak",
      benchmarkSoakArgs(options)
    ));
  }
  if (options.reclaimEmptyStorage) {
    commands.push(evidenceCommand(
      "empty-storage-reclaim",
      "explicit exact-empty physical storage reclaim after scale fixtures",
      "db:storage:reclaim-empty",
      [
        ...(options.execute ? ["--yes"] : []),
        ...(options.strict ? ["--strict"] : [])
      ]
    ));
  }
  if (options.compactStorage) {
    commands.push(evidenceCommand(
      "non-empty-storage-compaction",
      "explicit proven heap and TOAST physical storage compaction after scale fixtures",
      "db:storage:compact",
      [
        ...(options.execute ? ["--yes"] : []),
        ...(options.strict ? ["--strict"] : [])
      ]
    ));
  }
  if (options.reindexStorage) {
    commands.push(evidenceCommand(
      "index-storage-rebuild",
      "explicit proven B-tree and GIN deleted-page rebuild after scale fixtures",
      "db:storage:reindex",
      [
        ...(options.execute ? ["--yes"] : []),
        ...(options.strict ? ["--strict"] : [])
      ]
    ));
  }
  if (!options.skipPostSnapshot) {
    commands.push(evidenceCommand("post-snapshot", "post-run lightweight storage posture", "db:scale:snapshot", snapshotArgs(options)));
  }
  return commands;
}

export function parseJsonOutput(output) {
  const lines = String(output ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().startsWith("{"));
  if (start < 0) return undefined;
  return JSON.parse(lines.slice(start).join("\n"));
}

async function runCommand(command, args, options = {}) {
  return await runBoundedChildCommand(command, args, {
    ...options,
    parseOutput: parseJsonOutput
  });
}

export function scaleEvidenceCommandLimits(options, command) {
  const scheduledDelayMs = command.id === "query-plan-evidence-series"
    ? options.queryPlanIterations * options.queryPlanIntervalMs
    : command.id === "benchmark-soak-series"
      ? options.benchmarkIterations * options.benchmarkIntervalMs
      : 0;
  return {
    timeoutMs: Math.max(
      DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
      scheduledDelayMs + options.childCommandGraceMs
    ),
    maxOutputBytes: options.maxCommandOutputBytes
  };
}

function statusOf(parsed) {
  return parsed?.summary?.status ?? parsed?.status ?? parsed?.summary?.readinessStatus ?? "unknown";
}

function numberField(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortedUniqueStrings(values) {
  return [...new Set(
    (Array.isArray(values) ? values : [])
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim())
  )].sort();
}

function missingStrings(expected, actual) {
  const actualSet = new Set(actual);
  return expected.filter((value) => !actualSet.has(value));
}

function compactSummary(parsed) {
  if (!parsed) return undefined;
  const summary = parsed.summary ?? {};
  return {
    status: statusOf(parsed),
    planFamilyIds: Array.isArray(parsed.plan?.familyIds) ? parsed.plan.familyIds : undefined,
    iterations: summary.iterations,
    okSnapshots: summary.okSnapshots,
    attentionSnapshots: summary.attentionSnapshots,
    criticalSnapshots: summary.criticalSnapshots,
    childStatuses: summary.childStatuses,
    productionReviewStatus: summary.productionReviewStatus,
    productionReviewCheckedQueries: summary.productionReviewCheckedQueries,
    productionReviewProductionSizedQueries: summary.productionReviewProductionSizedQueries,
    productionReviewRequiredProductionSizedQueries: summary.productionReviewRequiredProductionSizedQueries,
    productionReviewCoverageSatisfied: summary.productionReviewCoverageSatisfied,
    productionReviewAttentionQueries: summary.productionReviewAttentionQueries,
    productionReviewCriticalQueries: summary.productionReviewCriticalQueries,
    productionReviewPlanAttentionQueries: summary.productionReviewPlanAttentionQueries,
    productionReviewMissingExpectedIndexes: summary.productionReviewMissingExpectedIndexes,
    productionReviewUnusedExpectedIndexesOnProductionTables: summary.productionReviewUnusedExpectedIndexesOnProductionTables,
    productionReviewStaleProductionTableStatistics: summary.productionReviewStaleProductionTableStatistics,
    productionReviewSequentialScanPressureTables: summary.productionReviewSequentialScanPressureTables,
    insertedRows: summary.insertedRows,
    residualRowsBeforeCleanup: summary.residualRowsBeforeCleanup,
    cleanupAfterSeedRows: summary.cleanupAfterSeedRows,
    cleanupAfterSeedResidualRows: summary.cleanupAfterSeedResidualRows,
    reclaimedLeafTables: summary.reclaimedLeafTables,
    failedLeafTables: summary.failedLeafTables,
    reclaimedBytes: summary.reclaimedBytes,
    residualRows: summary.residualRows,
    statusCheckedQueries: summary.statusCheckedQueries,
    statusAttentionQueries: summary.statusAttentionQueries,
    probeStatus: summary.probeStatus,
    probeCheckedQueries: summary.probeCheckedQueries,
    probeAttentionQueries: summary.probeAttentionQueries,
    probeResidualRows: summary.probeResidualRows,
    probeProductionReviewStatus: summary.probeProductionReviewStatus,
    probeProductionReviewProductionSizedQueries: summary.probeProductionReviewProductionSizedQueries,
    probeProductionReviewRequiredProductionSizedQueries: summary.probeProductionReviewRequiredProductionSizedQueries,
    probeProductionReviewCoverageSatisfied: summary.probeProductionReviewCoverageSatisfied,
    statusCheckedQueriesMin: summary.statusCheckedQueriesMin,
    statusCheckedQueriesMax: summary.statusCheckedQueriesMax,
    statusAttentionQueriesMax: summary.statusAttentionQueriesMax,
    probeSnapshots: summary.probeSnapshots,
    probeCheckedQueriesMin: summary.probeCheckedQueriesMin,
    probeCheckedQueriesMax: summary.probeCheckedQueriesMax,
    probeAttentionQueriesMax: summary.probeAttentionQueriesMax,
    probeResidualRowsMax: summary.probeResidualRowsMax,
    probeProductionReviewSnapshots: summary.probeProductionReviewSnapshots,
    probeProductionReviewProductionSizedQueriesMin: summary.probeProductionReviewProductionSizedQueriesMin,
    probeProductionReviewProductionSizedQueriesMax: summary.probeProductionReviewProductionSizedQueriesMax,
    totalOperations: summary.totalOperations,
    workerCount: summary.workerCount,
    workerCountMin: summary.workerCountMin,
    workerCountMax: summary.workerCountMax,
    operationsPerSecond: summary.operationsPerSecond,
    operationsPerSecondMin: summary.operationsPerSecondMin,
    operationsPerSecondMax: summary.operationsPerSecondMax,
    operationsPerSecondAverage: summary.operationsPerSecondAverage,
    cleanupResidualRows: summary.cleanupResidualRows,
    cleanupResidualRowsMax: summary.cleanupResidualRowsMax,
    fixtureFamilies: summary.fixtureFamilies,
    expectedProbeRowsPerFamily: summary.expectedProbeRowsPerFamily,
    exportedProbeRows: summary.exportedProbeRows,
    residualRows: summary.residualRows,
    findings: summary.findings
  };
}

function productionReviewSnapshots(results) {
  return results
    .filter((result) => result.id === "pre-snapshot" || result.id === "post-snapshot")
    .filter((result) => result.summary?.productionReviewStatus);
}

function maxSummaryField(results, field) {
  return results.reduce((max, result) => Math.max(max, numberField(result.summary?.[field])), 0);
}

function okSnapshotCount(summary, fallbackIterations) {
  const okSnapshots = numberField(summary.okSnapshots);
  if (okSnapshots > 0) return okSnapshots;
  return summary.status === "ok" ? fallbackIterations : 0;
}

function compactCommandResult(command, result) {
  return {
    id: command.id,
    description: command.description,
    command: command.command,
    args: command.args,
    exitCode: result.exitCode,
    status: statusOf(result.parsed),
    summary: compactSummary(result.parsed),
    timedOut: result.timedOut,
    outputLimitExceeded: result.outputLimitExceeded,
    parseError: result.parseError,
    error: result.error
  };
}

function addFinding(findings, severity, code, message, evidenceId) {
  findings.push({ severity, code, message, evidenceId });
}

const okEvidenceStatuses = new Set(["ok", "ready", "noop", "planned"]);
const scaleEvidenceSourceGuardIntervalMs = 60_000;

export function summarizeScaleEvidenceRun(run) {
  const findings = [];
  const baselineFindings = [];
  if (!run.execute) {
    return {
      status: "planned",
      execute: false,
      plannedChecks: run.commands.length,
      executedChecks: 0,
      failedChecks: 0,
      childStatuses: {},
      findings: []
    };
  }

  const hasPostSnapshot = run.results.some((result) => result.id === "post-snapshot");
  for (const result of run.results) {
    const nonGatingBaseline = result.id === "pre-snapshot"
      && hasPostSnapshot
      && !result.parseError
      && result.status !== "unknown";
    if (result.timedOut) {
      addFinding(findings, "critical", "scale_evidence_command_timeout", "scale evidence child command exceeded its schedule-aware deadline", result.id);
    }
    if (result.outputLimitExceeded) {
      addFinding(findings, "critical", "scale_evidence_command_output_limit", "scale evidence child command exceeded its stdout/stderr byte budget", result.id);
    }
    if (result.exitCode !== 0 && !nonGatingBaseline) {
      addFinding(findings, "critical", "scale_evidence_command_failed", "scale evidence child command returned a non-zero exit code", result.id);
    }
    if (result.parseError) {
      addFinding(findings, "critical", "scale_evidence_json_parse_failed", "scale evidence child command did not return parseable JSON", result.id);
    }
    if (!result.parseError && result.status === "unknown") {
      addFinding(findings, "critical", "scale_evidence_json_missing", "scale evidence child command did not return JSON evidence", result.id);
    }
    if (result.status === "critical") {
      addFinding(
        nonGatingBaseline ? baselineFindings : findings,
        nonGatingBaseline ? "baseline" : "critical",
        nonGatingBaseline ? "scale_evidence_pre_snapshot_critical" : "scale_evidence_status_critical",
        nonGatingBaseline
          ? "pre-run baseline reported critical posture; post-run snapshot remains the strict outcome gate"
          : "scale evidence child command reported critical status",
        result.id
      );
    } else if (!okEvidenceStatuses.has(result.status)) {
      addFinding(
        nonGatingBaseline ? baselineFindings : findings,
        nonGatingBaseline ? "baseline" : "attention",
        nonGatingBaseline ? "scale_evidence_pre_snapshot_not_ok" : "scale_evidence_status_not_ok",
        nonGatingBaseline
          ? "pre-run baseline reported non-ok posture; post-run snapshot remains the strict outcome gate"
          : "scale evidence child command reported non-ok status",
        result.id
      );
    }
  }

  const queryPlan = run.results.find((result) => result.id === "query-plan-evidence-series")?.summary ?? {};
  const productionSeed = run.results.find((result) => result.id === "query-plan-production-seed")?.summary ?? {};
  const archiveProbe = run.results.find((result) => result.id === "retention-archive-probe")?.summary ?? {};
  const benchmark = run.results.find((result) => result.id === "benchmark-soak-series")?.summary ?? {};
  const hasQueryPlanEvidence = run.results.some((result) => result.id === "query-plan-evidence-series");
  const hasProductionSeedEvidence = run.results.some((result) => result.id === "query-plan-production-seed");
  const hasArchiveProbeEvidence = run.results.some((result) => result.id === "retention-archive-probe");
  const hasBenchmarkEvidence = run.results.some((result) => result.id === "benchmark-soak-series");
  const queryPlanProbeSnapshots = numberField(queryPlan.probeSnapshots)
    || (queryPlan.probeStatus && queryPlan.probeStatus !== "skipped" ? 1 : 0);
  const queryPlanIterations = numberField(queryPlan.iterations) || (hasQueryPlanEvidence ? 1 : 0);
  const queryPlanOkSnapshots = okSnapshotCount(queryPlan, queryPlanIterations);
  const queryPlanAttentionSnapshots = numberField(queryPlan.attentionSnapshots);
  const queryPlanCriticalSnapshots = numberField(queryPlan.criticalSnapshots);
  const queryPlanProbeResidualRowsMax = numberField(queryPlan.probeResidualRowsMax ?? queryPlan.probeResidualRows);
  const queryPlanProbeProductionReviewSnapshots = numberField(queryPlan.probeProductionReviewSnapshots)
    || (queryPlan.probeProductionReviewStatus && queryPlan.probeProductionReviewStatus !== "skipped" ? 1 : 0);
  const queryPlanProbeProductionReviewProductionSizedQueriesMin = numberField(
    queryPlan.probeProductionReviewProductionSizedQueriesMin
      ?? queryPlan.probeProductionReviewProductionSizedQueries
  );
  const queryPlanProbeProductionReviewProductionSizedQueriesMax = numberField(
    queryPlan.probeProductionReviewProductionSizedQueriesMax
      ?? queryPlan.probeProductionReviewProductionSizedQueries
  );
  const benchmarkIterations = numberField(benchmark.iterations) || (hasBenchmarkEvidence ? 1 : 0);
  const benchmarkOkSnapshots = okSnapshotCount(benchmark, benchmarkIterations);
  const benchmarkAttentionSnapshots = numberField(benchmark.attentionSnapshots);
  const benchmarkCriticalSnapshots = numberField(benchmark.criticalSnapshots);
  const benchmarkCleanupResidualRowsMax = numberField(benchmark.cleanupResidualRowsMax ?? benchmark.cleanupResidualRows);
  const archiveProbeFamilyIds = sortedUniqueStrings(archiveProbe.planFamilyIds);
  const archiveProbeFamilies = numberField(archiveProbe.fixtureFamilies);
  const archiveProbeExpectedRowsPerFamily = numberField(archiveProbe.expectedProbeRowsPerFamily);
  const archiveProbeExportedRows = numberField(archiveProbe.exportedProbeRows);
  const archiveProbeResidualRows = numberField(archiveProbe.residualRows);
  const expectedArchiveProbeFamilyIds = sortedUniqueStrings(retentionArchiveProbeFamilyIds);
  const archiveProbeMissingFamilyIds = hasArchiveProbeEvidence
    ? missingStrings(expectedArchiveProbeFamilyIds, archiveProbeFamilyIds)
    : [];
  const archiveProbeUnexpectedFamilyIds = hasArchiveProbeEvidence
    ? missingStrings(archiveProbeFamilyIds, expectedArchiveProbeFamilyIds)
    : [];
  const archiveProbeFamilyCoverageSatisfied = hasArchiveProbeEvidence
    ? archiveProbeMissingFamilyIds.length === 0
      && archiveProbeUnexpectedFamilyIds.length === 0
      && archiveProbeFamilyIds.length === expectedArchiveProbeFamilyIds.length
    : undefined;
  if (hasArchiveProbeEvidence && archiveProbeFamilyCoverageSatisfied !== true) {
    addFinding(
      findings,
      "critical",
      "scale_evidence_archive_probe_family_coverage",
      "scale evidence archive probe did not cover every non-core retention family",
      "retention-archive-probe"
    );
  }
  if (hasArchiveProbeEvidence && archiveProbeFamilies !== expectedArchiveProbeFamilyIds.length) {
    addFinding(
      findings,
      "critical",
      "scale_evidence_archive_probe_fixture_family_count",
      "scale evidence archive probe fixture family count did not match the watched non-core families",
      "retention-archive-probe"
    );
  }
  if (
    hasArchiveProbeEvidence
    && (archiveProbeExpectedRowsPerFamily <= 0
      || archiveProbeExportedRows < archiveProbeFamilies * archiveProbeExpectedRowsPerFamily)
  ) {
    addFinding(
      findings,
      "critical",
      "scale_evidence_archive_probe_exported_rows",
      "scale evidence archive probe did not export the expected probe rows",
      "retention-archive-probe"
    );
  }
  if (hasArchiveProbeEvidence && archiveProbeResidualRows !== 0) {
    addFinding(
      findings,
      "critical",
      "scale_evidence_archive_probe_residual_rows",
      "scale evidence archive probe left residual rows",
      "retention-archive-probe"
    );
  }
  const snapshotProductionReviews = productionReviewSnapshots(run.results);
  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";

  return {
    status,
    execute: true,
    plannedChecks: run.commands.length,
    executedChecks: run.results.length,
    failedChecks: run.results.filter((result) =>
      result.exitCode !== 0
      && !(result.id === "pre-snapshot" && hasPostSnapshot && !result.parseError && result.status !== "unknown")
    ).length,
    attentionChecks: findings.filter((finding) => finding.severity === "attention").length,
    criticalChecks: findings.filter((finding) => finding.severity === "critical").length,
    childStatuses: Object.fromEntries(run.results.map((result) => [result.id, result.status])),
    preSnapshotStatus: run.results.find((result) => result.id === "pre-snapshot")?.status,
    baselineFindings,
    queryPlanIterations,
    queryPlanOkSnapshots,
    queryPlanAttentionSnapshots,
    queryPlanCriticalSnapshots,
    queryPlanProbeSnapshots,
    queryPlanProbeResidualRowsMax,
    queryPlanProbeProductionReviewSnapshots,
    queryPlanProbeProductionReviewProductionSizedQueriesMin,
    queryPlanProbeProductionReviewProductionSizedQueriesMax,
    queryPlanProbeProductionReviewRequiredProductionSizedQueries: numberField(queryPlan.probeProductionReviewRequiredProductionSizedQueries),
    queryPlanProbeProductionReviewCoverageSatisfied: queryPlanProbeProductionReviewSnapshots > 0
      ? queryPlan.probeProductionReviewCoverageSatisfied !== false
      : undefined,
    queryPlanProductionSeedSnapshots: productionSeed.productionReviewStatus ? 1 : 0,
    queryPlanProductionSeedInsertedRows: numberField(productionSeed.insertedRows),
    queryPlanProductionSeedResidualRowsBeforeCleanup: numberField(
      productionSeed.residualRowsBeforeCleanup ?? productionSeed.residualRows
    ),
    queryPlanProductionSeedCleanupResidualRows: numberField(
      productionSeed.cleanupAfterSeedResidualRows ?? (hasProductionSeedEvidence ? productionSeed.residualRows : undefined)
    ),
    queryPlanProductionSeedReviewStatus: productionSeed.productionReviewStatus,
    queryPlanProductionSeedReviewProductionSizedQueries: numberField(productionSeed.productionReviewProductionSizedQueries),
    queryPlanProductionSeedReviewRequiredProductionSizedQueries: numberField(
      productionSeed.productionReviewRequiredProductionSizedQueries
    ),
    queryPlanProductionSeedReviewCoverageSatisfied: hasProductionSeedEvidence
      ? productionSeed.productionReviewCoverageSatisfied !== false
      : undefined,
    queryPlanProductionSeedReviewAttentionQueries: numberField(productionSeed.productionReviewAttentionQueries),
    queryPlanProductionSeedReviewCriticalQueries: numberField(productionSeed.productionReviewCriticalQueries),
    queryPlanProductionSeedReviewMissingExpectedIndexes: numberField(productionSeed.productionReviewMissingExpectedIndexes),
    queryPlanProductionSeedReviewPlanAttentionQueries: numberField(productionSeed.productionReviewPlanAttentionQueries),
    productionReviewSnapshots: snapshotProductionReviews.length,
    productionReviewSnapshotStatuses: Object.fromEntries(snapshotProductionReviews.map((result) => [
      result.id,
      result.summary.productionReviewStatus
    ])),
    productionReviewProductionSizedQueriesMax: maxSummaryField(snapshotProductionReviews, "productionReviewProductionSizedQueries"),
    productionReviewMissingExpectedIndexesMax: maxSummaryField(snapshotProductionReviews, "productionReviewMissingExpectedIndexes"),
    productionReviewUnusedExpectedIndexesOnProductionTablesMax: maxSummaryField(snapshotProductionReviews, "productionReviewUnusedExpectedIndexesOnProductionTables"),
    productionReviewStaleProductionTableStatisticsMax: maxSummaryField(snapshotProductionReviews, "productionReviewStaleProductionTableStatistics"),
    productionReviewSequentialScanPressureTablesMax: maxSummaryField(snapshotProductionReviews, "productionReviewSequentialScanPressureTables"),
    productionReviewPlanAttentionQueriesMax: maxSummaryField(snapshotProductionReviews, "productionReviewPlanAttentionQueries"),
    productionReviewCriticalQueriesMax: maxSummaryField(snapshotProductionReviews, "productionReviewCriticalQueries"),
    partitionParentRebuildFamiliesMax: maxSummaryField(snapshotProductionReviews, "partitionParentRebuildFamilies"),
    partitionChildPartitionsMax: maxSummaryField(snapshotProductionReviews, "partitionChildPartitions"),
    partitionStatementsMax: maxSummaryField(snapshotProductionReviews, "partitionStatements"),
    partitionExecutedStatementsMax: maxSummaryField(snapshotProductionReviews, "partitionExecutedStatements"),
    benchmarkIterations,
    benchmarkOkSnapshots,
    benchmarkAttentionSnapshots,
    benchmarkCriticalSnapshots,
    benchmarkTotalOperations: numberField(benchmark.totalOperations),
    benchmarkWorkerCountMin: numberField(benchmark.workerCountMin ?? benchmark.workerCount),
    benchmarkWorkerCountMax: numberField(benchmark.workerCountMax ?? benchmark.workerCount),
    benchmarkOperationsPerSecondMin: benchmark.operationsPerSecondMin ?? benchmark.operationsPerSecond,
    benchmarkOperationsPerSecondMax: benchmark.operationsPerSecondMax ?? benchmark.operationsPerSecond,
    benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies,
    archiveProbeExpectedFamilies: expectedArchiveProbeFamilyIds.length,
    archiveProbeExpectedRowsPerFamily,
    archiveProbeExportedRows,
    archiveProbeResidualRows,
    archiveProbeFamilyIds,
    archiveProbeMissingFamilyIds,
    archiveProbeUnexpectedFamilyIds,
    archiveProbeFamilyCoverageSatisfied,
    findings
  };
}

function safeTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, "-");
}

export function scaleEvidenceArtifactPaths(outputDir, startedAt) {
  const resolvedOutputDir = resolve(outputDir);
  const fileName = `${safeTimestamp(startedAt)}-scale-evidence.json`;
  const progressName = `${safeTimestamp(startedAt)}-scale-evidence-progress.jsonl`;
  const manifestName = `${safeTimestamp(startedAt)}-scale-evidence-manifest.json`;
  return {
    outputDir: resolvedOutputDir,
    reportPath: join(resolvedOutputDir, fileName),
    manifestPath: join(resolvedOutputDir, manifestName),
    progressPath: join(resolvedOutputDir, progressName),
    indexPath: join(resolvedOutputDir, "index.jsonl"),
    latestPath: join(resolvedOutputDir, "latest.json")
  };
}

function indexRowForReport(report) {
  return {
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    status: report.summary.status,
    profile: report.runManifest?.profile ?? report.options?.profile,
    estimatedScheduleDelayMs: report.runManifest?.estimatedScheduleDelayMs,
    databaseTargetSource: report.runManifest?.databaseTarget?.source,
    databaseTargetHost: report.runManifest?.databaseTarget?.host,
    databaseTargetDatabase: report.runManifest?.databaseTarget?.database,
    sourceFingerprintDigest: report.runManifest?.sourceFingerprint?.digest,
    sourceIntegrityStatus: report.sourceIntegrity?.status,
    plannedChecks: report.summary.plannedChecks,
    executedChecks: report.summary.executedChecks,
    failedChecks: report.summary.failedChecks,
    childStatuses: report.summary.childStatuses,
    queryPlanIterations: report.summary.queryPlanIterations,
    queryPlanOkSnapshots: report.summary.queryPlanOkSnapshots,
    queryPlanAttentionSnapshots: report.summary.queryPlanAttentionSnapshots,
    queryPlanCriticalSnapshots: report.summary.queryPlanCriticalSnapshots,
    queryPlanProbeSnapshots: report.summary.queryPlanProbeSnapshots,
    queryPlanProbeProductionReviewSnapshots: report.summary.queryPlanProbeProductionReviewSnapshots,
    queryPlanProbeProductionReviewProductionSizedQueriesMin: report.summary.queryPlanProbeProductionReviewProductionSizedQueriesMin,
    queryPlanProbeProductionReviewProductionSizedQueriesMax: report.summary.queryPlanProbeProductionReviewProductionSizedQueriesMax,
    queryPlanProbeProductionReviewRequiredProductionSizedQueries: report.summary.queryPlanProbeProductionReviewRequiredProductionSizedQueries,
    queryPlanProbeProductionReviewCoverageSatisfied: report.summary.queryPlanProbeProductionReviewCoverageSatisfied,
    queryPlanProductionSeedSnapshots: report.summary.queryPlanProductionSeedSnapshots,
    queryPlanProductionSeedInsertedRows: report.summary.queryPlanProductionSeedInsertedRows,
    queryPlanProductionSeedCleanupResidualRows: report.summary.queryPlanProductionSeedCleanupResidualRows,
    queryPlanProductionSeedReviewProductionSizedQueries: report.summary.queryPlanProductionSeedReviewProductionSizedQueries,
    queryPlanProductionSeedReviewCoverageSatisfied: report.summary.queryPlanProductionSeedReviewCoverageSatisfied,
    queryPlanProductionSeedReviewCriticalQueries: report.summary.queryPlanProductionSeedReviewCriticalQueries,
    productionReviewSnapshots: report.summary.productionReviewSnapshots,
    productionReviewProductionSizedQueriesMax: report.summary.productionReviewProductionSizedQueriesMax,
    productionReviewMissingExpectedIndexesMax: report.summary.productionReviewMissingExpectedIndexesMax,
    productionReviewUnusedExpectedIndexesOnProductionTablesMax: report.summary.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
    productionReviewStaleProductionTableStatisticsMax: report.summary.productionReviewStaleProductionTableStatisticsMax,
    productionReviewSequentialScanPressureTablesMax: report.summary.productionReviewSequentialScanPressureTablesMax,
    productionReviewPlanAttentionQueriesMax: report.summary.productionReviewPlanAttentionQueriesMax,
    productionReviewCriticalQueriesMax: report.summary.productionReviewCriticalQueriesMax,
    partitionParentRebuildFamiliesMax: report.summary.partitionParentRebuildFamiliesMax,
    partitionChildPartitionsMax: report.summary.partitionChildPartitionsMax,
    partitionStatementsMax: report.summary.partitionStatementsMax,
    partitionExecutedStatementsMax: report.summary.partitionExecutedStatementsMax,
    benchmarkIterations: report.summary.benchmarkIterations,
    benchmarkOkSnapshots: report.summary.benchmarkOkSnapshots,
    benchmarkAttentionSnapshots: report.summary.benchmarkAttentionSnapshots,
    benchmarkCriticalSnapshots: report.summary.benchmarkCriticalSnapshots,
    benchmarkTotalOperations: report.summary.benchmarkTotalOperations,
    benchmarkWorkerCountMin: report.summary.benchmarkWorkerCountMin,
    benchmarkWorkerCountMax: report.summary.benchmarkWorkerCountMax,
    benchmarkCleanupResidualRowsMax: report.summary.benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies: report.summary.archiveProbeFamilies,
    archiveProbeExpectedFamilies: report.summary.archiveProbeExpectedFamilies,
    archiveProbeExpectedRowsPerFamily: report.summary.archiveProbeExpectedRowsPerFamily,
    archiveProbeExportedRows: report.summary.archiveProbeExportedRows,
    archiveProbeResidualRows: report.summary.archiveProbeResidualRows,
    archiveProbeFamilyIds: report.summary.archiveProbeFamilyIds,
    archiveProbeMissingFamilyIds: report.summary.archiveProbeMissingFamilyIds,
    archiveProbeUnexpectedFamilyIds: report.summary.archiveProbeUnexpectedFamilyIds,
    archiveProbeFamilyCoverageSatisfied: report.summary.archiveProbeFamilyCoverageSatisfied,
    reportPath: report.artifacts?.reportPath,
    manifestPath: report.artifacts?.manifestPath,
    progressPath: report.artifacts?.progressPath
  };
}

function progressRow(report, event, detail = {}) {
  return {
    eventAt: new Date().toISOString(),
    runStartedAt: report.startedAt,
    profile: report.runManifest?.profile ?? report.options?.profile,
    event,
    ...detail
  };
}

export async function writeScaleEvidenceStartArtifacts(report, options = {}) {
  const paths = scaleEvidenceArtifactPaths(options.outputDir ?? defaultScaleEvidenceOptions.outputDir, report.startedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const manifest = {
    startedAt: report.startedAt,
    strict: report.strict,
    execute: report.execute,
    writeArtifacts: report.writeArtifacts,
    outputDir: report.outputDir,
    runManifest: report.runManifest,
    commandPlan: report.commandPlan
  };
  await writeFile(paths.manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  await appendFile(paths.progressPath, `${JSON.stringify(progressRow(report, "run_started", {
    commandCount: report.commandPlan.length,
    manifestPath: paths.manifestPath,
    sourceFingerprintDigest: report.runManifest?.sourceFingerprint?.digest
  }))}\n`, "utf8");
  return paths;
}

export async function appendScaleEvidenceProgress(report, paths, event, detail = {}) {
  await appendFile(paths.progressPath, `${JSON.stringify(progressRow(report, event, detail))}\n`, "utf8");
}

async function readJsonFileIfPresent(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

async function fileExists(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function readJsonlFileIfPresent(file) {
  let source;
  try {
    source = await readFile(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { rows: [], parseErrors: [] };
    throw error;
  }
  const rows = [];
  const parseErrors = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch (error) {
      parseErrors.push({
        line: index + 1,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return { rows, parseErrors };
}

function commandPlanSignature(command) {
  return JSON.stringify({
    id: command.id,
    command: command.command,
    args: command.args
  });
}

function scaleEvidenceSourceFingerprintsMatch(expected, observed) {
  return Boolean(
    expected?.digest
    && observed?.digest
    && expected.algorithm === observed.algorithm
    && expected.contractVersion === observed.contractVersion
    && expected.digest === observed.digest
  );
}

function assertScaleEvidenceResumeManifest(report, manifest, commands) {
  const expectedIds = commands.map((command) => command.id);
  const manifestIds = manifest?.runManifest?.commandIds ?? manifest?.commandPlan?.map((command) => command.id);
  if (!Array.isArray(manifestIds) || JSON.stringify(manifestIds) !== JSON.stringify(expectedIds)) {
    throw new Error("scale evidence resume manifest does not match command plan");
  }
  if (manifest?.runManifest?.profile && manifest.runManifest.profile !== report.runManifest.profile) {
    throw new Error("scale evidence resume manifest does not match command plan");
  }
  const manifestPlan = Array.isArray(manifest?.commandPlan) ? manifest.commandPlan : [];
  if (manifestPlan.length !== commands.length) {
    throw new Error("scale evidence resume manifest does not match command plan");
  }
  for (const [index, command] of commands.entries()) {
    if (commandPlanSignature(manifestPlan[index]) !== commandPlanSignature(command)) {
      throw new Error("scale evidence resume manifest does not match command plan");
    }
  }
  const expectedFingerprint = manifest?.runManifest?.sourceFingerprint;
  const observedFingerprint = report.runManifest?.sourceFingerprint;
  if (!expectedFingerprint?.digest) {
    throw new Error("scale evidence resume manifest source fingerprint is missing");
  }
  if (!scaleEvidenceSourceFingerprintsMatch(expectedFingerprint, observedFingerprint)) {
    throw new Error("scale evidence resume source fingerprint does not match current source and schema");
  }
}

function reusableScaleEvidenceProgressResults(progressRows, commands) {
  const commandById = new Map(commands.map((command) => [command.id, command]));
  const resultsById = new Map();
  for (const row of progressRows) {
    if (row.event !== "command_completed" || !row.id) continue;
    const command = commandById.get(row.id);
    if (!command) continue;
    const exitCode = Number.isFinite(Number(row.exitCode)) ? Number(row.exitCode) : 1;
    const status = row.status ?? row.summary?.status ?? "unknown";
    if (exitCode !== 0 || row.parseError || row.error || !okEvidenceStatuses.has(status)) continue;
    resultsById.set(row.id, {
      id: command.id,
      description: command.description,
      command: command.command,
      args: command.args,
      exitCode,
      status,
      summary: row.summary ?? { status },
      parseError: row.parseError,
      error: row.error,
      resumed: true
    });
  }
  return resultsById;
}

async function readScaleEvidenceResumeState(report, options, commands) {
  const startedAt = options.resumeStartedAt ?? report.startedAt;
  if (timestampMs(startedAt) === undefined) {
    throw new Error("--resume-started-at must be an ISO timestamp from an existing scale evidence run");
  }
  const paths = scaleEvidenceArtifactPaths(options.outputDir ?? defaultScaleEvidenceOptions.outputDir, startedAt);
  const manifest = await readJsonFileIfPresent(paths.manifestPath);
  if (!manifest) {
    throw new Error(`scale evidence resume manifest not found: ${paths.manifestPath}`);
  }
  assertScaleEvidenceResumeManifest(report, manifest, commands);
  const completedReport = await readJsonFileIfPresent(paths.reportPath);
  if (completedReport?.summary) {
    return { paths, completedReport, reusableResults: new Map() };
  }
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  if (progress.parseErrors.length) {
    throw new Error(`scale evidence resume progress contains ${progress.parseErrors.length} parse error(s): ${paths.progressPath}`);
  }
  return {
    paths,
    reusableResults: reusableScaleEvidenceProgressResults(progress.rows, commands)
  };
}

function compactLatestReport(report) {
  if (!report) return undefined;
  return {
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    status: report.summary?.status,
    profile: report.runManifest?.profile ?? report.options?.profile,
    sourceFingerprintDigest: report.runManifest?.sourceFingerprint?.digest,
    sourceIntegrityStatus: report.sourceIntegrity?.status,
    plannedChecks: report.summary?.plannedChecks,
    executedChecks: report.summary?.executedChecks,
    failedChecks: report.summary?.failedChecks,
    criticalChecks: report.summary?.criticalChecks,
    attentionChecks: report.summary?.attentionChecks,
    productionReviewSnapshots: report.summary?.productionReviewSnapshots,
    queryPlanProbeProductionReviewSnapshots: report.summary?.queryPlanProbeProductionReviewSnapshots,
    queryPlanProbeProductionReviewProductionSizedQueriesMin: report.summary?.queryPlanProbeProductionReviewProductionSizedQueriesMin,
    queryPlanProbeProductionReviewProductionSizedQueriesMax: report.summary?.queryPlanProbeProductionReviewProductionSizedQueriesMax,
    queryPlanProbeProductionReviewRequiredProductionSizedQueries: report.summary?.queryPlanProbeProductionReviewRequiredProductionSizedQueries,
    queryPlanProbeProductionReviewCoverageSatisfied: report.summary?.queryPlanProbeProductionReviewCoverageSatisfied,
    queryPlanProductionSeedSnapshots: report.summary?.queryPlanProductionSeedSnapshots,
    queryPlanProductionSeedInsertedRows: report.summary?.queryPlanProductionSeedInsertedRows,
    queryPlanProductionSeedCleanupResidualRows: report.summary?.queryPlanProductionSeedCleanupResidualRows,
    queryPlanProductionSeedReviewProductionSizedQueries: report.summary?.queryPlanProductionSeedReviewProductionSizedQueries,
    queryPlanProductionSeedReviewCoverageSatisfied: report.summary?.queryPlanProductionSeedReviewCoverageSatisfied,
    queryPlanProductionSeedReviewCriticalQueries: report.summary?.queryPlanProductionSeedReviewCriticalQueries,
    queryPlanIterations: report.summary?.queryPlanIterations,
    queryPlanOkSnapshots: report.summary?.queryPlanOkSnapshots,
    queryPlanAttentionSnapshots: report.summary?.queryPlanAttentionSnapshots,
    queryPlanCriticalSnapshots: report.summary?.queryPlanCriticalSnapshots,
    queryPlanProbeSnapshots: report.summary?.queryPlanProbeSnapshots,
    productionReviewProductionSizedQueriesMax: report.summary?.productionReviewProductionSizedQueriesMax,
    productionReviewMissingExpectedIndexesMax: report.summary?.productionReviewMissingExpectedIndexesMax,
    productionReviewUnusedExpectedIndexesOnProductionTablesMax: report.summary?.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
    productionReviewStaleProductionTableStatisticsMax: report.summary?.productionReviewStaleProductionTableStatisticsMax,
    productionReviewSequentialScanPressureTablesMax: report.summary?.productionReviewSequentialScanPressureTablesMax,
    productionReviewPlanAttentionQueriesMax: report.summary?.productionReviewPlanAttentionQueriesMax,
    productionReviewCriticalQueriesMax: report.summary?.productionReviewCriticalQueriesMax,
    partitionParentRebuildFamiliesMax: report.summary?.partitionParentRebuildFamiliesMax,
    partitionChildPartitionsMax: report.summary?.partitionChildPartitionsMax,
    partitionStatementsMax: report.summary?.partitionStatementsMax,
    partitionExecutedStatementsMax: report.summary?.partitionExecutedStatementsMax,
    benchmarkIterations: report.summary?.benchmarkIterations,
    benchmarkOkSnapshots: report.summary?.benchmarkOkSnapshots,
    benchmarkAttentionSnapshots: report.summary?.benchmarkAttentionSnapshots,
    benchmarkCriticalSnapshots: report.summary?.benchmarkCriticalSnapshots,
    benchmarkTotalOperations: report.summary?.benchmarkTotalOperations,
    benchmarkWorkerCountMin: report.summary?.benchmarkWorkerCountMin,
    benchmarkWorkerCountMax: report.summary?.benchmarkWorkerCountMax,
    benchmarkCleanupResidualRowsMax: report.summary?.benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies: report.summary?.archiveProbeFamilies,
    archiveProbeExpectedFamilies: report.summary?.archiveProbeExpectedFamilies,
    archiveProbeExpectedRowsPerFamily: report.summary?.archiveProbeExpectedRowsPerFamily,
    archiveProbeExportedRows: report.summary?.archiveProbeExportedRows,
    archiveProbeResidualRows: report.summary?.archiveProbeResidualRows,
    archiveProbeFamilyIds: report.summary?.archiveProbeFamilyIds,
    archiveProbeMissingFamilyIds: report.summary?.archiveProbeMissingFamilyIds,
    archiveProbeUnexpectedFamilyIds: report.summary?.archiveProbeUnexpectedFamilyIds,
    archiveProbeFamilyCoverageSatisfied: report.summary?.archiveProbeFamilyCoverageSatisfied,
    reportPath: report.artifacts?.reportPath,
    manifestPath: report.artifacts?.manifestPath,
    progressPath: report.artifacts?.progressPath
  };
}

function compactStatusRun(run) {
  if (!run) return undefined;
  return {
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    lifecycle: run.lifecycle,
    status: run.status,
    profile: run.profile,
    sourceFingerprintDigest: run.sourceFingerprintDigest,
    sourceIntegrityStatus: run.sourceIntegrityStatus,
    interruptedAt: run.interruptedAt,
    interruptedReason: run.interruptedReason,
    ageMs: run.ageMs,
    completedAgeMs: run.completedAgeMs,
    startedFutureSkewMs: run.startedFutureSkewMs,
    completedFutureSkewMs: run.completedFutureSkewMs,
    clockSkewCompliant: run.clockSkewCompliant,
    commandCount: run.commandCount,
    startedCommands: run.startedCommands,
    completedCommands: run.completedCommands,
    lastCommandId: run.lastCommandId,
    lastCommandStatus: run.lastCommandStatus,
    queryPlanProbeProductionReviewSnapshots: run.queryPlanProbeProductionReviewSnapshots,
    queryPlanProbeProductionReviewProductionSizedQueriesMin: run.queryPlanProbeProductionReviewProductionSizedQueriesMin,
    queryPlanProbeProductionReviewProductionSizedQueriesMax: run.queryPlanProbeProductionReviewProductionSizedQueriesMax,
    queryPlanProbeProductionReviewRequiredProductionSizedQueries: run.queryPlanProbeProductionReviewRequiredProductionSizedQueries,
    queryPlanProbeProductionReviewCoverageSatisfied: run.queryPlanProbeProductionReviewCoverageSatisfied,
    queryPlanProductionSeedSnapshots: run.queryPlanProductionSeedSnapshots,
    queryPlanProductionSeedInsertedRows: run.queryPlanProductionSeedInsertedRows,
    queryPlanProductionSeedResidualRowsBeforeCleanup: run.queryPlanProductionSeedResidualRowsBeforeCleanup,
    queryPlanProductionSeedCleanupResidualRows: run.queryPlanProductionSeedCleanupResidualRows,
    queryPlanProductionSeedReviewStatus: run.queryPlanProductionSeedReviewStatus,
    queryPlanProductionSeedReviewProductionSizedQueries: run.queryPlanProductionSeedReviewProductionSizedQueries,
    queryPlanProductionSeedReviewRequiredProductionSizedQueries: run.queryPlanProductionSeedReviewRequiredProductionSizedQueries,
    queryPlanProductionSeedReviewCoverageSatisfied: run.queryPlanProductionSeedReviewCoverageSatisfied,
    queryPlanProductionSeedReviewAttentionQueries: run.queryPlanProductionSeedReviewAttentionQueries,
    queryPlanProductionSeedReviewCriticalQueries: run.queryPlanProductionSeedReviewCriticalQueries,
    queryPlanProductionSeedReviewMissingExpectedIndexes: run.queryPlanProductionSeedReviewMissingExpectedIndexes,
    queryPlanProductionSeedReviewPlanAttentionQueries: run.queryPlanProductionSeedReviewPlanAttentionQueries,
    queryPlanIterations: run.queryPlanIterations,
    queryPlanOkSnapshots: run.queryPlanOkSnapshots,
    queryPlanAttentionSnapshots: run.queryPlanAttentionSnapshots,
    queryPlanCriticalSnapshots: run.queryPlanCriticalSnapshots,
    queryPlanProbeSnapshots: run.queryPlanProbeSnapshots,
    productionReviewSnapshots: run.productionReviewSnapshots,
    productionReviewProductionSizedQueriesMax: run.productionReviewProductionSizedQueriesMax,
    productionReviewMissingExpectedIndexesMax: run.productionReviewMissingExpectedIndexesMax,
    productionReviewUnusedExpectedIndexesOnProductionTablesMax: run.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
    productionReviewStaleProductionTableStatisticsMax: run.productionReviewStaleProductionTableStatisticsMax,
    productionReviewSequentialScanPressureTablesMax: run.productionReviewSequentialScanPressureTablesMax,
    productionReviewPlanAttentionQueriesMax: run.productionReviewPlanAttentionQueriesMax,
    productionReviewCriticalQueriesMax: run.productionReviewCriticalQueriesMax,
    partitionParentRebuildFamiliesMax: run.partitionParentRebuildFamiliesMax,
    partitionChildPartitionsMax: run.partitionChildPartitionsMax,
    partitionStatementsMax: run.partitionStatementsMax,
    partitionExecutedStatementsMax: run.partitionExecutedStatementsMax,
    benchmarkIterations: run.benchmarkIterations,
    benchmarkOkSnapshots: run.benchmarkOkSnapshots,
    benchmarkAttentionSnapshots: run.benchmarkAttentionSnapshots,
    benchmarkCriticalSnapshots: run.benchmarkCriticalSnapshots,
    benchmarkTotalOperations: run.benchmarkTotalOperations,
    benchmarkWorkerCountMin: run.benchmarkWorkerCountMin,
    benchmarkWorkerCountMax: run.benchmarkWorkerCountMax,
    benchmarkCleanupResidualRowsMax: run.benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies: run.archiveProbeFamilies,
    archiveProbeExpectedFamilies: run.archiveProbeExpectedFamilies,
    archiveProbeExpectedRowsPerFamily: run.archiveProbeExpectedRowsPerFamily,
    archiveProbeExportedRows: run.archiveProbeExportedRows,
    archiveProbeResidualRows: run.archiveProbeResidualRows,
    archiveProbeFamilyIds: run.archiveProbeFamilyIds,
    archiveProbeMissingFamilyIds: run.archiveProbeMissingFamilyIds,
    archiveProbeUnexpectedFamilyIds: run.archiveProbeUnexpectedFamilyIds,
    archiveProbeFamilyCoverageSatisfied: run.archiveProbeFamilyCoverageSatisfied,
    profileContract: run.profileContract,
    childSeries: run.childSeries,
    paths: run.paths
  };
}

function numericContractValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function addMinimumContractFinding(findings, field, actual, expected) {
  const actualNumber = numericContractValue(actual);
  if (!Number.isFinite(Number(expected))) return;
  if (!Number.isFinite(actualNumber) || actualNumber < expected) {
    findings.push({
      field,
      expectedAtLeast: expected,
      actual
    });
  }
}

function addMaximumContractFinding(findings, field, actual, expected) {
  const actualNumber = numericContractValue(actual);
  if (!Number.isFinite(Number(expected))) return;
  if (!Number.isFinite(actualNumber) || actualNumber > expected) {
    findings.push({
      field,
      expectedAtMost: expected,
      actual
    });
  }
}

function addEnabledContractFinding(findings, field, actual) {
  if (actual !== true) {
    findings.push({
      field,
      expected: true,
      actual
    });
  }
}

function addIncludedContractFinding(findings, field, actual, expected) {
  if (!Array.isArray(actual) || !actual.includes(expected)) {
    findings.push({
      field,
      expectedIncludes: expected,
      actual
    });
  }
}

function buildScaleEvidenceProfileContract(runManifest, minimums) {
  if (!minimums) return undefined;
  const queryPlans = runManifest?.windows?.queryPlans;
  const archiveProbe = runManifest?.windows?.archiveProbe;
  const benchmarkSoak = runManifest?.windows?.benchmarkSoak;
  const findings = [];
  if (
    runManifest?.sourceFingerprint?.algorithm !== "sha256"
    || runManifest?.sourceFingerprint?.contractVersion !== 1
    || !/^[a-f0-9]{64}$/.test(runManifest?.sourceFingerprint?.digest ?? "")
  ) {
    findings.push({
      field: "runManifest.sourceFingerprint",
      expected: "version 1 SHA-256 content fingerprint",
      actual: runManifest?.sourceFingerprint
    });
  }
  if (!queryPlans || !archiveProbe || !benchmarkSoak) {
    findings.push({
      field: "runManifest.windows",
      expected: "queryPlans, archiveProbe, and benchmarkSoak",
      actual: runManifest?.windows ? Object.keys(runManifest.windows) : undefined
    });
  } else {
    addIncludedContractFinding(findings, "runManifest.commandIds", runManifest?.commandIds, "pre-snapshot");
    addIncludedContractFinding(findings, "runManifest.commandIds", runManifest?.commandIds, "post-snapshot");
    addEnabledContractFinding(findings, "windows.queryPlans.enabled", queryPlans.enabled);
    addEnabledContractFinding(findings, "windows.queryPlans.highCardinalityProbe", queryPlans.highCardinalityProbe);
    addMinimumContractFinding(findings, "windows.queryPlans.iterations", queryPlans.iterations, minimums.queryPlanIterations);
    addMinimumContractFinding(findings, "windows.queryPlans.intervalMs", queryPlans.intervalMs, minimums.queryPlanIntervalMs);
    addMinimumContractFinding(findings, "windows.queryPlans.probeRows", queryPlans.probeRows, minimums.queryPlanProbeRows);
    addMinimumContractFinding(
      findings,
      "windows.queryPlans.minActualRows",
      queryPlans.minActualRows,
      minimums.queryPlanMinActualRows
    );
    addEnabledContractFinding(findings, "windows.queryPlans.productionReviewProof", queryPlans.productionReviewProof);
    addMinimumContractFinding(
      findings,
      "windows.queryPlans.requiredProductionSizedQueries",
      queryPlans.requiredProductionSizedQueries,
      minimums.queryPlanProductionReviewRequiredQueries
    );
    addEnabledContractFinding(findings, "windows.queryPlans.productionSeedProof", queryPlans.productionSeedProof);
    addMinimumContractFinding(
      findings,
      "windows.queryPlans.productionSeedRows",
      queryPlans.productionSeedRows,
      minimums.queryPlanProductionSeedRows
    );
    addMinimumContractFinding(
      findings,
      "windows.queryPlans.productionSeedMinRows",
      queryPlans.productionSeedMinRows,
      minimums.queryPlanProductionSeedMinRows
    );
    addEnabledContractFinding(findings, "windows.queryPlans.productionSeedCleanupProof", queryPlans.productionSeedCleanupProof);
    addMaximumContractFinding(
      findings,
      "windows.queryPlans.productionSeedMaxCleanupResidualRows",
      queryPlans.productionSeedMaxCleanupResidualRows,
      minimums.queryPlanProductionSeedCleanupResidualRowsMax
    );
    addIncludedContractFinding(findings, "runManifest.commandIds", runManifest?.commandIds, "retention-archive-probe");
    addEnabledContractFinding(findings, "windows.archiveProbe.enabled", archiveProbe.enabled);
    for (const familyId of retentionArchiveProbeFamilyIds) {
      addIncludedContractFinding(findings, "windows.archiveProbe.familyIds", archiveProbe.familyIds, familyId);
    }
    addMinimumContractFinding(
      findings,
      "windows.archiveProbe.familyCount",
      archiveProbe.familyCount,
      minimums.archiveProbeFamilies
    );
    addMinimumContractFinding(
      findings,
      "windows.archiveProbe.minExportedRows",
      archiveProbe.minExportedRows,
      minimums.archiveProbeExportedRows
    );
    addMaximumContractFinding(
      findings,
      "windows.archiveProbe.maxResidualRows",
      archiveProbe.maxResidualRows,
      minimums.archiveProbeResidualRowsMax
    );
    addEnabledContractFinding(findings, "windows.benchmarkSoak.enabled", benchmarkSoak.enabled);
    addMinimumContractFinding(findings, "windows.benchmarkSoak.iterations", benchmarkSoak.iterations, minimums.benchmarkIterations);
    addMinimumContractFinding(findings, "windows.benchmarkSoak.intervalMs", benchmarkSoak.intervalMs, minimums.benchmarkIntervalMs);
    addMinimumContractFinding(findings, "windows.benchmarkSoak.batches", benchmarkSoak.batches, minimums.benchmarkBatches);
    addMinimumContractFinding(findings, "windows.benchmarkSoak.batchSize", benchmarkSoak.batchSize, minimums.benchmarkBatchSize);
    addMinimumContractFinding(
      findings,
      "windows.benchmarkSoak.concurrency",
      benchmarkSoak.concurrency,
      minimums.benchmarkConcurrency
    );
    addMinimumContractFinding(
      findings,
      "windows.benchmarkSoak.minSeriesTotalOperations",
      benchmarkSoak.minSeriesTotalOperations,
      minimums.minSeriesTotalOperations
    );
    addMinimumContractFinding(
      findings,
      "windows.benchmarkSoak.minWorkerCount",
      benchmarkSoak.minWorkerCount,
      minimums.minWorkerCount
    );
    addEnabledContractFinding(findings, "windows.benchmarkSoak.cleanupProof", benchmarkSoak.cleanupProof);
    addMaximumContractFinding(
      findings,
      "windows.benchmarkSoak.maxCleanupResidualRows",
      benchmarkSoak.maxCleanupResidualRows,
      minimums.benchmarkCleanupResidualRowsMax
    );
  }
  return {
    status: findings.length ? "attention" : "ok",
    profile: minimums.profile,
    minimums,
    actual: {
      queryPlans: queryPlans
        ? {
            enabled: queryPlans.enabled,
            iterations: queryPlans.iterations,
            intervalMs: queryPlans.intervalMs,
            highCardinalityProbe: queryPlans.highCardinalityProbe,
            probeRows: queryPlans.probeRows,
            minActualRows: queryPlans.minActualRows,
            productionReviewProof: queryPlans.productionReviewProof,
            requiredProductionSizedQueries: queryPlans.requiredProductionSizedQueries,
            productionSeedProof: queryPlans.productionSeedProof,
            productionSeedRows: queryPlans.productionSeedRows,
            productionSeedMinRows: queryPlans.productionSeedMinRows,
            productionSeedCleanupProof: queryPlans.productionSeedCleanupProof,
            productionSeedMaxCleanupResidualRows: queryPlans.productionSeedMaxCleanupResidualRows
          }
        : undefined,
      archiveProbe: archiveProbe
        ? {
            enabled: archiveProbe.enabled,
            familyCount: archiveProbe.familyCount,
            familyIds: archiveProbe.familyIds,
            rows: archiveProbe.rows,
            limitRows: archiveProbe.limitRows,
            minExportedRows: archiveProbe.minExportedRows,
            maxResidualRows: archiveProbe.maxResidualRows
          }
        : undefined,
      benchmarkSoak: benchmarkSoak
        ? {
            enabled: benchmarkSoak.enabled,
            iterations: benchmarkSoak.iterations,
            intervalMs: benchmarkSoak.intervalMs,
            batches: benchmarkSoak.batches,
            batchSize: benchmarkSoak.batchSize,
            concurrency: benchmarkSoak.concurrency,
            minSeriesTotalOperations: benchmarkSoak.minSeriesTotalOperations,
            minWorkerCount: benchmarkSoak.minWorkerCount,
            cleanupProof: benchmarkSoak.cleanupProof,
            maxCleanupResidualRows: benchmarkSoak.maxCleanupResidualRows
          }
        : undefined
    },
    findings
  };
}

function addActualMinimumFinding(findings, field, actual, expected) {
  const actualNumber = numericContractValue(actual);
  if (!Number.isFinite(Number(expected))) return;
  if (!Number.isFinite(actualNumber) || actualNumber < expected) {
    findings.push({
      field,
      expectedAtLeast: expected,
      actual
    });
  }
}

function buildScaleEvidenceActualEvidenceContract(run, minimums) {
  if (!run || !minimums) return undefined;
  const findings = [];
  addActualMinimumFinding(findings, "summary.queryPlanIterations", run.queryPlanIterations, minimums.queryPlanIterations);
  addActualMinimumFinding(findings, "summary.queryPlanOkSnapshots", run.queryPlanOkSnapshots, minimums.queryPlanIterations);
  addMaximumContractFinding(findings, "summary.queryPlanAttentionSnapshots", run.queryPlanAttentionSnapshots, 0);
  addMaximumContractFinding(findings, "summary.queryPlanCriticalSnapshots", run.queryPlanCriticalSnapshots, 0);
  addActualMinimumFinding(findings, "summary.queryPlanProbeSnapshots", run.queryPlanProbeSnapshots, minimums.queryPlanIterations);
  addActualMinimumFinding(findings, "summary.queryPlanProductionSeedSnapshots", run.queryPlanProductionSeedSnapshots, 1);
  addActualMinimumFinding(
    findings,
    "summary.queryPlanProductionSeedInsertedRows",
    run.queryPlanProductionSeedInsertedRows,
    minimums.queryPlanProductionSeedRows
  );
  addActualMinimumFinding(
    findings,
    "summary.queryPlanProductionSeedReviewProductionSizedQueries",
    run.queryPlanProductionSeedReviewProductionSizedQueries,
    minimums.queryPlanProductionSeedReviewRequiredQueries
  );
  addMaximumContractFinding(
    findings,
    "summary.queryPlanProductionSeedCleanupResidualRows",
    run.queryPlanProductionSeedCleanupResidualRows,
    minimums.queryPlanProductionSeedCleanupResidualRowsMax
  );
  addMaximumContractFinding(
    findings,
    "summary.queryPlanProductionSeedReviewCriticalQueries",
    run.queryPlanProductionSeedReviewCriticalQueries,
    0
  );
  addActualMinimumFinding(findings, "summary.productionReviewSnapshots", run.productionReviewSnapshots, 2);
  addMaximumContractFinding(
    findings,
    "summary.productionReviewMissingExpectedIndexesMax",
    run.productionReviewMissingExpectedIndexesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.productionReviewUnusedExpectedIndexesOnProductionTablesMax",
    run.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.productionReviewStaleProductionTableStatisticsMax",
    run.productionReviewStaleProductionTableStatisticsMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.productionReviewSequentialScanPressureTablesMax",
    run.productionReviewSequentialScanPressureTablesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.productionReviewPlanAttentionQueriesMax",
    run.productionReviewPlanAttentionQueriesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.productionReviewCriticalQueriesMax",
    run.productionReviewCriticalQueriesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.partitionParentRebuildFamiliesMax",
    run.partitionParentRebuildFamiliesMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.partitionChildPartitionsMax",
    run.partitionChildPartitionsMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.partitionStatementsMax",
    run.partitionStatementsMax,
    0
  );
  addMaximumContractFinding(
    findings,
    "summary.partitionExecutedStatementsMax",
    run.partitionExecutedStatementsMax,
    0
  );
  addActualMinimumFinding(findings, "summary.benchmarkIterations", run.benchmarkIterations, minimums.benchmarkIterations);
  addActualMinimumFinding(findings, "summary.benchmarkOkSnapshots", run.benchmarkOkSnapshots, minimums.benchmarkIterations);
  addMaximumContractFinding(findings, "summary.benchmarkAttentionSnapshots", run.benchmarkAttentionSnapshots, 0);
  addMaximumContractFinding(findings, "summary.benchmarkCriticalSnapshots", run.benchmarkCriticalSnapshots, 0);
  addActualMinimumFinding(findings, "summary.benchmarkTotalOperations", run.benchmarkTotalOperations, minimums.minSeriesTotalOperations);
  addActualMinimumFinding(findings, "summary.benchmarkWorkerCountMin", run.benchmarkWorkerCountMin, minimums.minWorkerCount);
  addActualMinimumFinding(findings, "summary.archiveProbeFamilies", run.archiveProbeFamilies, minimums.archiveProbeFamilies);
  if (Number.isFinite(Number(minimums.archiveProbeFamilies)) && run.archiveProbeFamilyCoverageSatisfied !== true) {
    findings.push({
      field: "summary.archiveProbeFamilyCoverageSatisfied",
      expected: true,
      actual: run.archiveProbeFamilyCoverageSatisfied,
      archiveProbeMissingFamilyIds: run.archiveProbeMissingFamilyIds,
      archiveProbeUnexpectedFamilyIds: run.archiveProbeUnexpectedFamilyIds
    });
  }
  addActualMinimumFinding(findings, "summary.archiveProbeExportedRows", run.archiveProbeExportedRows, minimums.archiveProbeExportedRows);
  addMaximumContractFinding(
    findings,
    "summary.archiveProbeResidualRows",
    run.archiveProbeResidualRows,
    minimums.archiveProbeResidualRowsMax
  );
  return {
    status: findings.length ? "attention" : "ok",
    profile: minimums.profile,
    minimums,
    actual: {
      queryPlanIterations: run.queryPlanIterations,
      queryPlanOkSnapshots: run.queryPlanOkSnapshots,
      queryPlanAttentionSnapshots: run.queryPlanAttentionSnapshots,
      queryPlanCriticalSnapshots: run.queryPlanCriticalSnapshots,
      queryPlanProbeSnapshots: run.queryPlanProbeSnapshots,
      queryPlanProductionSeedSnapshots: run.queryPlanProductionSeedSnapshots,
      queryPlanProductionSeedInsertedRows: run.queryPlanProductionSeedInsertedRows,
      queryPlanProductionSeedReviewProductionSizedQueries: run.queryPlanProductionSeedReviewProductionSizedQueries,
      queryPlanProductionSeedCleanupResidualRows: run.queryPlanProductionSeedCleanupResidualRows,
      queryPlanProductionSeedReviewCriticalQueries: run.queryPlanProductionSeedReviewCriticalQueries,
      productionReviewSnapshots: run.productionReviewSnapshots,
      productionReviewMissingExpectedIndexesMax: run.productionReviewMissingExpectedIndexesMax,
      productionReviewUnusedExpectedIndexesOnProductionTablesMax: run.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
      productionReviewStaleProductionTableStatisticsMax: run.productionReviewStaleProductionTableStatisticsMax,
      productionReviewSequentialScanPressureTablesMax: run.productionReviewSequentialScanPressureTablesMax,
      productionReviewPlanAttentionQueriesMax: run.productionReviewPlanAttentionQueriesMax,
      productionReviewCriticalQueriesMax: run.productionReviewCriticalQueriesMax,
      partitionParentRebuildFamiliesMax: run.partitionParentRebuildFamiliesMax,
      partitionChildPartitionsMax: run.partitionChildPartitionsMax,
      partitionStatementsMax: run.partitionStatementsMax,
      partitionExecutedStatementsMax: run.partitionExecutedStatementsMax,
      benchmarkIterations: run.benchmarkIterations,
      benchmarkOkSnapshots: run.benchmarkOkSnapshots,
      benchmarkAttentionSnapshots: run.benchmarkAttentionSnapshots,
      benchmarkCriticalSnapshots: run.benchmarkCriticalSnapshots,
      benchmarkTotalOperations: run.benchmarkTotalOperations,
      benchmarkWorkerCountMin: run.benchmarkWorkerCountMin,
      benchmarkWorkerCountMax: run.benchmarkWorkerCountMax,
      archiveProbeFamilies: run.archiveProbeFamilies,
      archiveProbeExportedRows: run.archiveProbeExportedRows,
      archiveProbeResidualRows: run.archiveProbeResidualRows,
      archiveProbeFamilyIds: run.archiveProbeFamilyIds,
      archiveProbeMissingFamilyIds: run.archiveProbeMissingFamilyIds,
      archiveProbeUnexpectedFamilyIds: run.archiveProbeUnexpectedFamilyIds,
      archiveProbeFamilyCoverageSatisfied: run.archiveProbeFamilyCoverageSatisfied
    },
    findings
  };
}

function requiredCompletedMinimums(options) {
  const profileMinimums = scaleEvidenceProfileMinimums(options.requireCompletedProfile);
  const minimums = {
    profile: options.requireCompletedProfile,
    queryPlanIterations: options.requireCompletedMinQueryPlanIterations ?? profileMinimums?.queryPlanIterations,
    queryPlanIntervalMs: options.requireCompletedMinQueryPlanIntervalMs ?? profileMinimums?.queryPlanIntervalMs,
    queryPlanProbeRows: options.requireCompletedMinQueryPlanRows ?? profileMinimums?.queryPlanProbeRows,
    queryPlanMinActualRows: options.requireCompletedMinQueryPlanActualRows ?? profileMinimums?.queryPlanMinActualRows,
    queryPlanProductionReviewRequiredQueries: options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries
      ?? profileMinimums?.queryPlanProductionReviewRequiredQueries,
    queryPlanProductionSeedRows: options.requireCompletedMinQueryPlanProductionSeedRows
      ?? profileMinimums?.queryPlanProductionSeedRows,
    queryPlanProductionSeedMinRows: profileMinimums?.queryPlanProductionSeedMinRows,
    queryPlanProductionSeedCleanupResidualRowsMax: options.requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows
      ?? profileMinimums?.queryPlanProductionSeedCleanupResidualRowsMax,
    queryPlanProductionSeedReviewRequiredQueries: options.requireCompletedMinQueryPlanProductionSeedReviewSizedQueries
      ?? profileMinimums?.queryPlanProductionReviewRequiredQueries,
    benchmarkIterations: options.requireCompletedMinBenchmarkIterations ?? profileMinimums?.benchmarkIterations,
    benchmarkIntervalMs: options.requireCompletedMinBenchmarkIntervalMs ?? profileMinimums?.benchmarkIntervalMs,
    benchmarkBatches: options.requireCompletedMinBenchmarkBatches ?? profileMinimums?.benchmarkBatches,
    benchmarkBatchSize: options.requireCompletedMinBenchmarkBatchSize ?? profileMinimums?.benchmarkBatchSize,
    benchmarkConcurrency: options.requireCompletedMinBenchmarkConcurrency ?? profileMinimums?.benchmarkConcurrency,
    minSeriesTotalOperations: options.requireCompletedMinSeriesTotalOperations ?? profileMinimums?.minSeriesTotalOperations,
    minWorkerCount: options.requireCompletedMinWorkerCount ?? profileMinimums?.minWorkerCount,
    benchmarkCleanupResidualRowsMax: options.requireCompletedMaxBenchmarkCleanupResidualRows
      ?? profileMinimums?.benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies: options.requireCompletedMinArchiveProbeFamilies ?? profileMinimums?.archiveProbeFamilies,
    archiveProbeExportedRows: options.requireCompletedMinArchiveProbeRows ?? profileMinimums?.archiveProbeExportedRows,
    archiveProbeResidualRowsMax: options.requireCompletedMaxArchiveProbeResidualRows
      ?? profileMinimums?.archiveProbeResidualRowsMax
  };
  const hasMinimum = Object.entries(minimums)
    .some(([key, value]) => key !== "profile" && Number.isFinite(Number(value)));
  return hasMinimum ? minimums : undefined;
}

function newestCompletedRun(runs, profile) {
  const candidates = runs.filter((run) =>
    run.lifecycle === "completed" && (!profile || run.profile === profile)
  );
  return candidates.sort((left, right) => {
    const rightMs = timestampMs(right.completedAt) ?? timestampMs(right.startedAt) ?? 0;
    const leftMs = timestampMs(left.completedAt) ?? timestampMs(left.startedAt) ?? 0;
    return rightMs - leftMs;
  })[0];
}

function latestProgressCommand(rows) {
  return [...rows].reverse().find((row) => row.id);
}

function uniqueProgressCommandIds(rows, events) {
  const eventSet = new Set(events);
  return new Set(rows
    .filter((row) => eventSet.has(row.event) && row.id)
    .map((row) => row.id));
}

function uniqueProgressIterationCount(rows, events) {
  const eventSet = new Set(events);
  return new Set(rows
    .filter((row) => eventSet.has(row.event) && Number.isFinite(Number(row.iteration)))
    .map((row) => Number(row.iteration))).size;
}

function latestProgressIteration(rows) {
  return [...rows].reverse().find((row) => Number.isFinite(Number(row.iteration)));
}

function timestampMs(value) {
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isoFromMs(value) {
  return Number.isFinite(value) ? new Date(value).toISOString() : undefined;
}

function interruptedDeadline(manifest, startedAt, options = {}) {
  const startedAtMs = timestampMs(startedAt);
  if (startedAtMs === undefined) return undefined;
  if (Number.isFinite(options.staleAfterMs)) {
    return startedAtMs + Math.max(0, Number(options.staleAfterMs));
  }
  const estimatedScheduleDelayMs = Math.max(0, Number(manifest?.runManifest?.estimatedScheduleDelayMs) || 0);
  const staleGraceMs = Math.max(0, Number(options.staleGraceMs ?? 1_800_000) || 0);
  return startedAtMs + estimatedScheduleDelayMs + staleGraceMs;
}

function classifyOpenScaleEvidenceRun(manifest, startedAt, progressRows, options = {}) {
  if (progressRows.some((row) => row.event === "run_interrupted")) {
    return "interrupted";
  }
  const deadlineMs = interruptedDeadline(manifest, startedAt, options);
  const nowMs = timestampMs(options.now) ?? Date.now();
  const lastProgressEvent = progressRows.at(-1);
  if (deadlineMs !== undefined && nowMs > deadlineMs) {
    return "interrupted";
  }
  return progressRows.length || lastProgressEvent ? "running" : "manifest_only";
}

function childSeriesPaths(rootDir, manifestName, kind) {
  const manifestPath = join(rootDir, manifestName);
  const suffix = kind === "query-plan-evidence"
    ? "-query-plan-evidence-series-manifest.json"
    : "-benchmark-soak-series-manifest.json";
  const progressSuffix = kind === "query-plan-evidence"
    ? "-query-plan-evidence-series-progress.jsonl"
    : "-benchmark-soak-series-progress.jsonl";
  const reportSuffix = kind === "query-plan-evidence"
    ? "-query-plan-evidence-series.json"
    : "-benchmark-soak-series.json";
  const prefix = manifestName.replace(suffix, "");
  return {
    manifestPath,
    progressPath: join(rootDir, `${prefix}${progressSuffix}`),
    reportPath: join(rootDir, `${prefix}${reportSuffix}`)
  };
}

function childSeriesLifecycle(report, progressRows) {
  if (report) return "completed";
  return progressRows.length ? "running" : "manifest_only";
}

function compactChildSeriesStatus(run) {
  if (!run) return undefined;
  return {
    kind: run.kind,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    lifecycle: run.lifecycle,
    status: run.status,
    interruptedAt: run.interruptedAt,
    interruptedReason: run.interruptedReason,
    iterations: run.iterations,
    startedSnapshots: run.startedSnapshots,
    completedSnapshots: run.completedSnapshots,
    reusedSnapshots: run.reusedSnapshots,
    lastEvent: run.lastEvent,
    lastEventAt: run.lastEventAt,
    lastSnapshotIteration: run.lastSnapshotIteration,
    progressParseErrors: run.progressParseErrors,
    paths: run.paths
  };
}

function interruptOpenChildSeries(childSeries, interruptedProgressEvent) {
  if (!interruptedProgressEvent) return childSeries;
  return Object.fromEntries(Object.entries(childSeries).map(([key, child]) => [
    key,
    child && child.lifecycle !== "completed"
      ? {
          ...child,
          lifecycle: "interrupted",
          status: "interrupted",
          interruptedAt: interruptedProgressEvent.eventAt,
          interruptedReason: interruptedProgressEvent.reason
        }
      : child
  ]));
}

async function summarizeChildSeriesManifest(rootDir, manifestName, kind) {
  const paths = childSeriesPaths(rootDir, manifestName, kind);
  const manifest = await readJsonFileIfPresent(paths.manifestPath);
  const startedAt = manifest?.startedAt;
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  const report = await readJsonFileIfPresent(paths.reportPath);
  const lastProgressEvent = progress.rows.at(-1);
  const lastIteration = latestProgressIteration(progress.rows);
  const lifecycle = childSeriesLifecycle(report, progress.rows);
  const reportExists = Boolean(report) || await fileExists(paths.reportPath);
  return {
    kind,
    startedAt,
    completedAt: report?.completedAt,
    lifecycle,
    status: report?.summary?.status ?? (lifecycle === "completed" ? "unknown" : lifecycle),
    iterations: manifest?.options?.iterations ?? report?.summary?.iterations ?? 0,
    startedSnapshots: uniqueProgressIterationCount(progress.rows, ["snapshot_started"]),
    completedSnapshots: uniqueProgressIterationCount(progress.rows, ["snapshot_completed", "snapshot_reused"]),
    reusedSnapshots: uniqueProgressIterationCount(progress.rows, ["snapshot_reused"]),
    lastEvent: lastProgressEvent?.event,
    lastEventAt: lastProgressEvent?.eventAt,
    lastSnapshotIteration: lastIteration ? Number(lastIteration.iteration) : undefined,
    progressParseErrors: progress.parseErrors.length,
    paths: {
      manifestPath: paths.manifestPath,
      progressPath: paths.progressPath,
      reportPath: paths.reportPath,
      reportExists
    }
  };
}

async function readLatestChildSeriesStatus(rootDir, kind, options = {}) {
  if (!rootDir) return undefined;
  let entries;
  try {
    entries = await readdir(rootDir);
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
  const suffix = kind === "query-plan-evidence"
    ? "-query-plan-evidence-series-manifest.json"
    : "-benchmark-soak-series-manifest.json";
  const startedAtMs = timestampMs(options.startedAt);
  const completedAtMs = timestampMs(options.completedAt);
  const runs = [];
  for (const manifestName of entries.filter((name) => name.endsWith(suffix)).sort()) {
    const run = await summarizeChildSeriesManifest(rootDir, manifestName, kind);
    const runStartedAtMs = timestampMs(run.startedAt);
    if (startedAtMs !== undefined && (runStartedAtMs === undefined || runStartedAtMs < startedAtMs)) continue;
    if (completedAtMs !== undefined && runStartedAtMs !== undefined && runStartedAtMs > completedAtMs) continue;
    runs.push(run);
  }
  return runs.sort((left, right) => {
    const rightMs = timestampMs(right.startedAt) ?? 0;
    const leftMs = timestampMs(left.startedAt) ?? 0;
    return rightMs - leftMs;
  })[0];
}

async function readScaleEvidenceChildSeriesStatus(outputDir, manifest, startedAt, completedAt) {
  const queryPlanRoot = manifest?.runManifest?.artifacts?.queryPlans ?? join(outputDir, "query-plans");
  const benchmarkRoot = manifest?.runManifest?.artifacts?.benchmarkSoak ?? join(outputDir, "benchmark-soak");
  const filter = { startedAt, completedAt };
  return {
    queryPlanEvidence: compactChildSeriesStatus(await readLatestChildSeriesStatus(join(queryPlanRoot, "series"), "query-plan-evidence", filter)),
    benchmarkSoak: compactChildSeriesStatus(await readLatestChildSeriesStatus(benchmarkRoot, "benchmark-soak", filter))
  };
}

async function summarizeManifestRun(outputDir, manifestName, options = {}) {
  const manifestPath = join(outputDir, manifestName);
  const manifest = await readJsonFileIfPresent(manifestPath);
  const startedAt = manifest?.startedAt;
  const paths = startedAt
    ? scaleEvidenceArtifactPaths(outputDir, startedAt)
    : {
        outputDir,
        manifestPath,
        progressPath: manifestPath.replace(/-manifest\.json$/, "-progress.jsonl"),
        reportPath: manifestPath.replace(/-manifest\.json$/, ".json")
      };
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  const report = await readJsonFileIfPresent(paths.reportPath);
  const reportExists = Boolean(report) || await fileExists(paths.reportPath);
  const lastProgressEvent = progress.rows.at(-1);
  const interruptedProgressEvent = [...progress.rows].reverse().find((row) => row.event === "run_interrupted");
  const lastCommand = latestProgressCommand(progress.rows);
  const startedCommands = uniqueProgressCommandIds(progress.rows, ["command_started"]).size;
  const completedCommands = uniqueProgressCommandIds(progress.rows, ["command_completed", "command_reused"]).size;
  const commandCount = manifest?.runManifest?.commandCount ?? manifest?.commandPlan?.length ?? report?.summary?.plannedChecks ?? 0;
  const lifecycle = report ? "completed" : classifyOpenScaleEvidenceRun(manifest, startedAt, progress.rows, options);
  const deadlineMs = interruptedDeadline(manifest, startedAt, options);
  const startedAtMs = timestampMs(startedAt);
  const completedAtMs = timestampMs(report?.completedAt);
  const nowMs = timestampMs(options.now) ?? Date.now();
  const startedAge = normalizeEvidenceAge(startedAtMs, nowMs, {
    clockSkewToleranceMs: options.clockSkewToleranceMs
  });
  const completedAge = completedAtMs === undefined
    ? undefined
    : normalizeEvidenceAge(completedAtMs, nowMs, {
        clockSkewToleranceMs: options.clockSkewToleranceMs
      });
  const runManifest = manifest?.runManifest ?? report?.runManifest;
  const profile = runManifest?.profile ?? report?.options?.profile;
  const reportSummary = report?.summary ?? {};
  const childSeries = interruptOpenChildSeries(
    await readScaleEvidenceChildSeriesStatus(outputDir, manifest, startedAt, report?.completedAt),
    interruptedProgressEvent
  );
  const childProgressParseErrors = Object.values(childSeries)
    .reduce((sum, child) => sum + (Number(child?.progressParseErrors) || 0), 0);
  return {
    startedAt,
    completedAt: report?.completedAt,
    lifecycle,
    status: report?.summary?.status ?? (lifecycle === "completed" ? "unknown" : lifecycle),
    profile,
    runManifest,
    sourceFingerprintDigest: runManifest?.sourceFingerprint?.digest,
    sourceIntegrityStatus: report?.sourceIntegrity?.status,
    profileContract: buildScaleEvidenceProfileContract(runManifest, scaleEvidenceProfileMinimums(profile)),
    ageMs: startedAge.valid ? startedAge.ageMs : undefined,
    completedAgeMs: completedAge?.valid ? completedAge.ageMs : undefined,
    startedFutureSkewMs: startedAge.valid ? startedAge.futureSkewMs : undefined,
    completedFutureSkewMs: completedAge?.valid ? completedAge.futureSkewMs : undefined,
    clockSkewCompliant: startedAge.valid
      && startedAge.clockSkewCompliant
      && (completedAge === undefined || (completedAge.valid && completedAge.clockSkewCompliant)),
    interruptedAfterMs: deadlineMs === undefined || startedAtMs === undefined ? undefined : deadlineMs - startedAtMs,
    interruptedDeadlineAt: isoFromMs(deadlineMs),
    interruptedAt: interruptedProgressEvent?.eventAt,
    interruptedReason: interruptedProgressEvent?.reason,
    commandCount,
    startedCommands,
    completedCommands,
    lastEvent: lastProgressEvent?.event,
    lastEventAt: lastProgressEvent?.eventAt,
    lastCommandId: lastCommand?.id,
    lastCommandStatus: lastCommand?.status,
    queryPlanProbeProductionReviewSnapshots: reportSummary.queryPlanProbeProductionReviewSnapshots,
    queryPlanProbeProductionReviewProductionSizedQueriesMin: reportSummary.queryPlanProbeProductionReviewProductionSizedQueriesMin,
    queryPlanProbeProductionReviewProductionSizedQueriesMax: reportSummary.queryPlanProbeProductionReviewProductionSizedQueriesMax,
    queryPlanProbeProductionReviewRequiredProductionSizedQueries: reportSummary.queryPlanProbeProductionReviewRequiredProductionSizedQueries,
    queryPlanProbeProductionReviewCoverageSatisfied: reportSummary.queryPlanProbeProductionReviewCoverageSatisfied,
    queryPlanProductionSeedSnapshots: reportSummary.queryPlanProductionSeedSnapshots,
    queryPlanProductionSeedInsertedRows: reportSummary.queryPlanProductionSeedInsertedRows,
    queryPlanProductionSeedResidualRowsBeforeCleanup: reportSummary.queryPlanProductionSeedResidualRowsBeforeCleanup,
    queryPlanProductionSeedCleanupResidualRows: reportSummary.queryPlanProductionSeedCleanupResidualRows,
    queryPlanProductionSeedReviewStatus: reportSummary.queryPlanProductionSeedReviewStatus,
    queryPlanProductionSeedReviewProductionSizedQueries: reportSummary.queryPlanProductionSeedReviewProductionSizedQueries,
    queryPlanProductionSeedReviewRequiredProductionSizedQueries:
      reportSummary.queryPlanProductionSeedReviewRequiredProductionSizedQueries,
    queryPlanProductionSeedReviewCoverageSatisfied: reportSummary.queryPlanProductionSeedReviewCoverageSatisfied,
    queryPlanProductionSeedReviewAttentionQueries: reportSummary.queryPlanProductionSeedReviewAttentionQueries,
    queryPlanProductionSeedReviewCriticalQueries: reportSummary.queryPlanProductionSeedReviewCriticalQueries,
    queryPlanProductionSeedReviewMissingExpectedIndexes: reportSummary.queryPlanProductionSeedReviewMissingExpectedIndexes,
    queryPlanProductionSeedReviewPlanAttentionQueries: reportSummary.queryPlanProductionSeedReviewPlanAttentionQueries,
    queryPlanIterations: reportSummary.queryPlanIterations,
    queryPlanOkSnapshots: reportSummary.queryPlanOkSnapshots,
    queryPlanAttentionSnapshots: reportSummary.queryPlanAttentionSnapshots,
    queryPlanCriticalSnapshots: reportSummary.queryPlanCriticalSnapshots,
    queryPlanProbeSnapshots: reportSummary.queryPlanProbeSnapshots,
    productionReviewSnapshots: reportSummary.productionReviewSnapshots,
    productionReviewProductionSizedQueriesMax: reportSummary.productionReviewProductionSizedQueriesMax,
    productionReviewMissingExpectedIndexesMax: reportSummary.productionReviewMissingExpectedIndexesMax,
    productionReviewUnusedExpectedIndexesOnProductionTablesMax: reportSummary.productionReviewUnusedExpectedIndexesOnProductionTablesMax,
    productionReviewStaleProductionTableStatisticsMax: reportSummary.productionReviewStaleProductionTableStatisticsMax,
    productionReviewSequentialScanPressureTablesMax: reportSummary.productionReviewSequentialScanPressureTablesMax,
    productionReviewPlanAttentionQueriesMax: reportSummary.productionReviewPlanAttentionQueriesMax,
    productionReviewCriticalQueriesMax: reportSummary.productionReviewCriticalQueriesMax,
    partitionParentRebuildFamiliesMax: reportSummary.partitionParentRebuildFamiliesMax,
    partitionChildPartitionsMax: reportSummary.partitionChildPartitionsMax,
    partitionStatementsMax: reportSummary.partitionStatementsMax,
    partitionExecutedStatementsMax: reportSummary.partitionExecutedStatementsMax,
    benchmarkIterations: reportSummary.benchmarkIterations,
    benchmarkOkSnapshots: reportSummary.benchmarkOkSnapshots,
    benchmarkAttentionSnapshots: reportSummary.benchmarkAttentionSnapshots,
    benchmarkCriticalSnapshots: reportSummary.benchmarkCriticalSnapshots,
    benchmarkTotalOperations: reportSummary.benchmarkTotalOperations,
    benchmarkWorkerCountMin: reportSummary.benchmarkWorkerCountMin,
    benchmarkWorkerCountMax: reportSummary.benchmarkWorkerCountMax,
    benchmarkCleanupResidualRowsMax: reportSummary.benchmarkCleanupResidualRowsMax,
    archiveProbeFamilies: reportSummary.archiveProbeFamilies,
    archiveProbeExpectedFamilies: reportSummary.archiveProbeExpectedFamilies,
    archiveProbeExpectedRowsPerFamily: reportSummary.archiveProbeExpectedRowsPerFamily,
    archiveProbeExportedRows: reportSummary.archiveProbeExportedRows,
    archiveProbeResidualRows: reportSummary.archiveProbeResidualRows,
    archiveProbeFamilyIds: reportSummary.archiveProbeFamilyIds,
    archiveProbeMissingFamilyIds: reportSummary.archiveProbeMissingFamilyIds,
    archiveProbeUnexpectedFamilyIds: reportSummary.archiveProbeUnexpectedFamilyIds,
    archiveProbeFamilyCoverageSatisfied: reportSummary.archiveProbeFamilyCoverageSatisfied,
    progressParseErrors: progress.parseErrors.length,
    childProgressParseErrors,
    childSeries,
    paths: {
      manifestPath,
      progressPath: paths.progressPath,
      reportPath: paths.reportPath,
      reportExists
    }
  };
}

export async function readScaleEvidenceStatus(options = {}) {
  const outputDir = resolve(options.outputDir ?? defaultScaleEvidenceOptions.outputDir);
  const limit = Math.min(Math.max(Number(options.limit) || 5, 1), 100);
  let entries;
  try {
    entries = await readdir(outputDir);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return {
        status: "missing",
        outputDir,
        latest: undefined,
        totalRuns: 0,
        completedRuns: 0,
        openRuns: 0,
        runningRuns: 0,
        interruptedRuns: 0,
        currentInterruptedRuns: 0,
        supersededInterruptedRuns: 0,
        manifestOnlyRuns: 0,
        incompleteRuns: 0,
        latestCompleted: undefined,
        requiredCompleted: undefined,
        requiredCompletedFreshnessStatus: Number.isFinite(options.requireCompletedWithinMs) ? "missing" : undefined,
        requiredCompletedRunStatus: undefined,
        requiredCompletedRunProfile: undefined,
        requiredCompletedRunCompletedAgeMs: undefined,
        clockSkewRunCount: 0,
        maximumFutureSkewMs: 0,
        clockSkewToleranceMs: options.clockSkewToleranceMs ?? DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
        clockSkewCompliant: true,
        requiredCompletedProfileContractStatus: undefined,
        requiredCompletedProfileContractFindingCount: undefined,
        requiredCompletedActualEvidenceContractStatus: undefined,
        requiredCompletedActualEvidenceContractFindingCount: undefined,
        requireCompletedWithinMs: options.requireCompletedWithinMs,
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries,
        requireCompletedMinQueryPlanProductionSeedRows: options.requireCompletedMinQueryPlanProductionSeedRows,
        requireCompletedMinQueryPlanProductionSeedReviewSizedQueries:
          options.requireCompletedMinQueryPlanProductionSeedReviewSizedQueries,
        requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows:
          options.requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows,
        requireCompletedMaxBenchmarkCleanupResidualRows: options.requireCompletedMaxBenchmarkCleanupResidualRows,
        requireCompletedMinArchiveProbeFamilies: options.requireCompletedMinArchiveProbeFamilies,
        requireCompletedMinArchiveProbeRows: options.requireCompletedMinArchiveProbeRows,
        requireCompletedMaxArchiveProbeResidualRows: options.requireCompletedMaxArchiveProbeResidualRows,
        requireCompletedMinProductionReviewSizedQueries: options.requireCompletedMinProductionReviewSizedQueries,
        recentRuns: [],
        findings: [{ severity: "attention", code: "scale_evidence_artifacts_missing", message: "scale evidence output directory does not exist" }]
      };
    }
    throw error;
  }

  const latestPath = join(outputDir, "latest.json");
  const indexPath = join(outputDir, "index.jsonl");
  const latest = compactLatestReport(await readJsonFileIfPresent(latestPath));
  const index = await readJsonlFileIfPresent(indexPath);
  const manifestNames = entries
    .filter((name) => name.endsWith("-scale-evidence-manifest.json"))
    .sort();
  const runs = [];
  for (const manifestName of manifestNames) {
    runs.push(await summarizeManifestRun(outputDir, manifestName, options));
  }
  const recentRuns = runs.slice(-limit).reverse();
  const openRuns = runs.filter((run) => run.lifecycle !== "completed");
  const runningRuns = runs.filter((run) => run.lifecycle === "running");
  const interruptedRuns = runs.filter((run) => run.lifecycle === "interrupted");
  const manifestOnlyRuns = runs.filter((run) => run.lifecycle === "manifest_only");
  const parseErrorRuns = runs.filter((run) => run.progressParseErrors > 0);
  const childParseErrorRuns = runs.filter((run) => run.childProgressParseErrors > 0);
  const latestCompleted = newestCompletedRun(runs);
  const latestCompletedStartedAtMs = Date.parse(latestCompleted?.startedAt ?? "");
  const currentInterruptedRuns = interruptedRuns.filter((run) => {
    if (!Number.isFinite(latestCompletedStartedAtMs)) return true;
    const interruptedStartedAtMs = Date.parse(run.startedAt ?? "");
    return !Number.isFinite(interruptedStartedAtMs) || interruptedStartedAtMs > latestCompletedStartedAtMs;
  });
  const supersededInterruptedRuns = interruptedRuns.filter((run) => !currentInterruptedRuns.includes(run));
  const requiredCompleted = newestCompletedRun(runs, options.requireCompletedProfile);
  const requiredMinimums = requiredCompletedMinimums(options);
  const requiredCompletedProfileContract = requiredCompleted && requiredMinimums
    ? buildScaleEvidenceProfileContract(requiredCompleted.runManifest, requiredMinimums)
    : undefined;
  const requiredCompletedActualEvidenceContract = requiredCompleted
      && requiredMinimums
      && okEvidenceStatuses.has(requiredCompleted.status)
      && requiredCompletedProfileContract?.status !== "attention"
    ? buildScaleEvidenceActualEvidenceContract(requiredCompleted, requiredMinimums)
    : undefined;
  const requiredCompletedFreshnessStatus = Number.isFinite(options.requireCompletedWithinMs)
    ? requiredCompleted
      ? requiredCompleted.clockSkewCompliant === false
        ? "invalid_clock_skew"
        : Number.isFinite(requiredCompleted.completedAgeMs) && requiredCompleted.completedAgeMs <= options.requireCompletedWithinMs
          ? "fresh"
          : "stale"
      : "missing"
    : undefined;
  const findings = [];
  const clockSkewRuns = runs.filter((run) => run.clockSkewCompliant === false);
  if (clockSkewRuns.length) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_clock_skew_detected",
      message: `${clockSkewRuns.length} scale evidence runs contain future timestamps beyond the clock-skew tolerance`,
      maximumFutureSkewMs: clockSkewRuns.reduce((maximum, run) => Math.max(
        maximum,
        run.startedFutureSkewMs ?? 0,
        run.completedFutureSkewMs ?? 0
      ), 0)
    });
  }
  if (!latest && !runs.length) {
    findings.push({ severity: "attention", code: "scale_evidence_no_runs", message: "scale evidence output directory has no run manifests" });
  }
  if (index.parseErrors.length) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_index_parse_error",
      message: "scale evidence index JSONL contains unparseable rows",
      indexParseErrors: index.parseErrors.length
    });
  }
  for (const run of currentInterruptedRuns) {
    const explicitlyInterrupted = Boolean(run.interruptedAt);
    findings.push({
      severity: "attention",
      code: "scale_evidence_run_interrupted",
      message: explicitlyInterrupted
        ? "scale evidence run was explicitly marked interrupted before a final report was written"
        : "scale evidence run exceeded its expected schedule plus stale grace without a final report",
      startedAt: run.startedAt,
      interruptedAt: run.interruptedAt,
      interruptedReason: run.interruptedReason,
      lastCommandId: run.lastCommandId,
      interruptedDeadlineAt: run.interruptedDeadlineAt
    });
  }
  for (const run of parseErrorRuns) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_progress_parse_error",
      message: "scale evidence progress JSONL contains unparseable rows",
      startedAt: run.startedAt,
      progressParseErrors: run.progressParseErrors
    });
  }
  for (const run of childParseErrorRuns) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_child_series_progress_parse_error",
      message: "scale evidence child series progress JSONL contains unparseable rows",
      startedAt: run.startedAt,
      childProgressParseErrors: run.childProgressParseErrors
    });
  }
  if (Number.isFinite(options.requireCompletedWithinMs)) {
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_completed_run_missing",
        message: "scale evidence status requires a completed run but none was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedWithinMs: options.requireCompletedWithinMs
      });
    } else if (requiredCompleted.clockSkewCompliant === false) {
      findings.push({
        severity: "critical",
        code: "scale_evidence_completed_run_clock_skew_detected",
        message: "latest required completed scale evidence run has a future timestamp beyond the clock-skew tolerance",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        startedFutureSkewMs: requiredCompleted.startedFutureSkewMs,
        completedFutureSkewMs: requiredCompleted.completedFutureSkewMs,
        requireCompletedProfile: options.requireCompletedProfile
      });
    } else if (!Number.isFinite(requiredCompleted.completedAgeMs) || requiredCompleted.completedAgeMs > options.requireCompletedWithinMs) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_completed_run_stale",
        message: "latest required completed scale evidence run is older than the configured freshness window",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        completedAgeMs: requiredCompleted.completedAgeMs,
        requireCompletedWithinMs: options.requireCompletedWithinMs,
        requireCompletedProfile: options.requireCompletedProfile
      });
    }
  }
  if (requiredCompleted && !okEvidenceStatuses.has(requiredCompleted.status)) {
    findings.push({
      severity: requiredCompleted.status === "critical" ? "critical" : "attention",
      code: "scale_evidence_required_completed_run_not_ok",
      message: "latest required completed scale evidence run did not report an ok status",
      startedAt: requiredCompleted.startedAt,
      completedAt: requiredCompleted.completedAt,
      profile: requiredCompleted.profile,
      requiredStatus: requiredCompleted.status,
      requireCompletedProfile: options.requireCompletedProfile
    });
  }
  if (requiredCompletedProfileContract?.status === "attention") {
    findings.push({
      severity: "attention",
      code: "scale_evidence_completed_run_below_profile_contract",
      message: "latest required completed scale evidence run is below the configured production-duration profile contract",
      startedAt: requiredCompleted.startedAt,
      completedAt: requiredCompleted.completedAt,
      profile: requiredCompleted.profile,
      requiredProfile: options.requireCompletedProfile,
      contractFindings: requiredCompletedProfileContract.findings
    });
  }
  if (requiredCompletedActualEvidenceContract?.status === "attention") {
    findings.push({
      severity: "attention",
      code: "scale_evidence_completed_run_below_actual_evidence",
      message: "latest required completed scale evidence run is below the configured actual evidence thresholds",
      startedAt: requiredCompleted.startedAt,
      completedAt: requiredCompleted.completedAt,
      profile: requiredCompleted.profile,
      requiredProfile: options.requireCompletedProfile,
      actualEvidenceFindings: requiredCompletedActualEvidenceContract.findings
    });
  }
  if (Number.isFinite(Number(options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries))) {
    const requiredQueryPlanProbeReviewSizedQueries = Number(options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_query_plan_probe_production_review_completed_run_missing",
        message: "scale evidence status requires completed query-plan probe production-review proof but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: requiredQueryPlanProbeReviewSizedQueries
      });
    } else if (numberField(requiredCompleted.queryPlanProbeProductionReviewProductionSizedQueriesMax) < requiredQueryPlanProbeReviewSizedQueries) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_completed_run_below_query_plan_probe_production_review_coverage",
        message: "latest required completed scale evidence run does not cover enough query-plan probe production-review hot read paths",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        queryPlanProbeProductionReviewProductionSizedQueriesMax: numberField(requiredCompleted.queryPlanProbeProductionReviewProductionSizedQueriesMax),
        requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: requiredQueryPlanProbeReviewSizedQueries
      });
    }
  }
  if (Number.isFinite(Number(options.requireCompletedMinProductionReviewSizedQueries))) {
    const requiredProductionReviewSizedQueries = Number(options.requireCompletedMinProductionReviewSizedQueries);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_production_review_completed_run_missing",
        message: "scale evidence status requires completed production-data review coverage but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMinProductionReviewSizedQueries: requiredProductionReviewSizedQueries
      });
    } else if (numberField(requiredCompleted.productionReviewProductionSizedQueriesMax) < requiredProductionReviewSizedQueries) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_completed_run_below_production_review_coverage",
        message: "latest required completed scale evidence run does not cover enough production-sized hot read paths",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        productionReviewProductionSizedQueriesMax: numberField(requiredCompleted.productionReviewProductionSizedQueriesMax),
        requireCompletedMinProductionReviewSizedQueries: requiredProductionReviewSizedQueries
      });
    }
  }
  if (Number.isFinite(Number(options.requireCompletedMaxBenchmarkCleanupResidualRows))) {
    const requiredBenchmarkCleanupResidualRows = Number(options.requireCompletedMaxBenchmarkCleanupResidualRows);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_benchmark_cleanup_completed_run_missing",
        message: "scale evidence status requires completed benchmark cleanup proof but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMaxBenchmarkCleanupResidualRows: requiredBenchmarkCleanupResidualRows
      });
    } else if (numberField(requiredCompleted.benchmarkCleanupResidualRowsMax) > requiredBenchmarkCleanupResidualRows) {
      findings.push({
        severity: "critical",
        code: "scale_evidence_completed_run_benchmark_cleanup_residual_rows",
        message: "latest required completed scale evidence run left benchmark cleanup residual rows",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        benchmarkCleanupResidualRowsMax: numberField(requiredCompleted.benchmarkCleanupResidualRowsMax),
        requireCompletedMaxBenchmarkCleanupResidualRows: requiredBenchmarkCleanupResidualRows
      });
    }
  }
  if (Number.isFinite(Number(options.requireCompletedMinArchiveProbeFamilies))) {
    const requiredArchiveProbeFamilies = Number(options.requireCompletedMinArchiveProbeFamilies);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_archive_probe_family_completed_run_missing",
        message: "scale evidence status requires completed archive probe family coverage but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMinArchiveProbeFamilies: requiredArchiveProbeFamilies
      });
    } else if (
      numberField(requiredCompleted.archiveProbeFamilies) < requiredArchiveProbeFamilies
      || requiredCompleted.archiveProbeFamilyCoverageSatisfied !== true
    ) {
      findings.push({
        severity: "critical",
        code: "scale_evidence_completed_run_archive_probe_family_coverage",
        message: "latest required completed scale evidence run did not cover enough archive probe families",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        archiveProbeFamilies: numberField(requiredCompleted.archiveProbeFamilies),
        archiveProbeMissingFamilyIds: requiredCompleted.archiveProbeMissingFamilyIds,
        archiveProbeUnexpectedFamilyIds: requiredCompleted.archiveProbeUnexpectedFamilyIds,
        archiveProbeFamilyCoverageSatisfied: requiredCompleted.archiveProbeFamilyCoverageSatisfied,
        requireCompletedMinArchiveProbeFamilies: requiredArchiveProbeFamilies
      });
    }
  }
  if (Number.isFinite(Number(options.requireCompletedMinArchiveProbeRows))) {
    const requiredArchiveProbeRows = Number(options.requireCompletedMinArchiveProbeRows);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_archive_probe_rows_completed_run_missing",
        message: "scale evidence status requires completed archive probe export rows but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMinArchiveProbeRows: requiredArchiveProbeRows
      });
    } else if (numberField(requiredCompleted.archiveProbeExportedRows) < requiredArchiveProbeRows) {
      findings.push({
        severity: "critical",
        code: "scale_evidence_completed_run_archive_probe_exported_rows",
        message: "latest required completed scale evidence run did not export enough archive probe rows",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        archiveProbeExportedRows: numberField(requiredCompleted.archiveProbeExportedRows),
        requireCompletedMinArchiveProbeRows: requiredArchiveProbeRows
      });
    }
  }
  if (Number.isFinite(Number(options.requireCompletedMaxArchiveProbeResidualRows))) {
    const requiredArchiveProbeResidualRows = Number(options.requireCompletedMaxArchiveProbeResidualRows);
    if (!requiredCompleted) {
      findings.push({
        severity: "attention",
        code: "scale_evidence_archive_probe_residual_completed_run_missing",
        message: "scale evidence status requires completed archive probe cleanup proof but no matching completed run was found",
        requireCompletedProfile: options.requireCompletedProfile,
        requireCompletedMaxArchiveProbeResidualRows: requiredArchiveProbeResidualRows
      });
    } else if (numberField(requiredCompleted.archiveProbeResidualRows) > requiredArchiveProbeResidualRows) {
      findings.push({
        severity: "critical",
        code: "scale_evidence_completed_run_archive_probe_residual_rows",
        message: "latest required completed scale evidence run left archive probe residual rows",
        startedAt: requiredCompleted.startedAt,
        completedAt: requiredCompleted.completedAt,
        profile: requiredCompleted.profile,
        archiveProbeResidualRows: numberField(requiredCompleted.archiveProbeResidualRows),
        requireCompletedMaxArchiveProbeResidualRows: requiredArchiveProbeResidualRows
      });
    }
  }
  return {
    status: findings.some((finding) => finding.severity === "critical")
      ? "critical"
      : findings.length
        ? "attention"
        : "ok",
    outputDir,
    latest,
    indexRows: index.rows.length,
    indexParseErrors: index.parseErrors.length,
    totalRuns: runs.length,
    completedRuns: runs.filter((run) => run.lifecycle === "completed").length,
    openRuns: openRuns.length,
    runningRuns: runningRuns.length,
    interruptedRuns: interruptedRuns.length,
    currentInterruptedRuns: currentInterruptedRuns.length,
    supersededInterruptedRuns: supersededInterruptedRuns.length,
    manifestOnlyRuns: manifestOnlyRuns.length,
    incompleteRuns: openRuns.length,
    childProgressParseErrorRuns: childParseErrorRuns.length,
    latestCompleted: compactStatusRun(latestCompleted),
    requiredCompleted: compactStatusRun(requiredCompleted),
    requiredCompletedFreshnessStatus,
    requiredCompletedRunStatus: requiredCompleted?.status,
    requiredCompletedRunProfile: requiredCompleted?.profile,
    requiredCompletedRunCompletedAgeMs: requiredCompleted?.completedAgeMs,
    clockSkewRunCount: clockSkewRuns.length,
    maximumFutureSkewMs: clockSkewRuns.reduce((maximum, run) => Math.max(
      maximum,
      run.startedFutureSkewMs ?? 0,
      run.completedFutureSkewMs ?? 0
    ), 0),
    clockSkewToleranceMs: options.clockSkewToleranceMs ?? DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
    clockSkewCompliant: clockSkewRuns.length === 0,
    requiredCompletedProfileContractStatus: requiredCompletedProfileContract?.status,
    requiredCompletedProfileContractFindingCount: requiredCompletedProfileContract?.findings?.length,
    requiredCompletedActualEvidenceContractStatus: requiredCompletedActualEvidenceContract?.status,
    requiredCompletedActualEvidenceContractFindingCount: requiredCompletedActualEvidenceContract?.findings?.length,
    requiredCompletedProfileContract,
    requiredCompletedActualEvidenceContract,
    requireCompletedWithinMs: options.requireCompletedWithinMs,
    requireCompletedProfile: options.requireCompletedProfile,
    requireCompletedMinQueryPlanProbeProductionReviewSizedQueries: options.requireCompletedMinQueryPlanProbeProductionReviewSizedQueries,
    requireCompletedMinQueryPlanProductionSeedRows: options.requireCompletedMinQueryPlanProductionSeedRows,
    requireCompletedMinQueryPlanProductionSeedReviewSizedQueries:
      options.requireCompletedMinQueryPlanProductionSeedReviewSizedQueries,
    requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows:
      options.requireCompletedMaxQueryPlanProductionSeedCleanupResidualRows,
    requireCompletedMaxBenchmarkCleanupResidualRows: options.requireCompletedMaxBenchmarkCleanupResidualRows,
    requireCompletedMinArchiveProbeFamilies: options.requireCompletedMinArchiveProbeFamilies,
    requireCompletedMinArchiveProbeRows: options.requireCompletedMinArchiveProbeRows,
    requireCompletedMaxArchiveProbeResidualRows: options.requireCompletedMaxArchiveProbeResidualRows,
    requireCompletedMinProductionReviewSizedQueries: options.requireCompletedMinProductionReviewSizedQueries,
    recentRuns,
    findings
  };
}

export async function markScaleEvidenceRunInterrupted(options = {}) {
  const outputDir = resolve(options.outputDir ?? defaultScaleEvidenceOptions.outputDir);
  const startedAt = options.startedAt;
  if (!startedAt || timestampMs(startedAt) === undefined) {
    throw new Error("--started-at is required and must be a valid ISO timestamp");
  }
  const paths = scaleEvidenceArtifactPaths(outputDir, startedAt);
  const manifest = await readJsonFileIfPresent(paths.manifestPath);
  if (!manifest) {
    throw new Error(`scale evidence manifest not found for startedAt ${startedAt}: ${paths.manifestPath}`);
  }
  const report = await readJsonFileIfPresent(paths.reportPath);
  if (report) {
    return {
      status: "already_completed",
      startedAt,
      outputDir,
      progressPath: paths.progressPath,
      reportPath: paths.reportPath
    };
  }
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  const existing = [...progress.rows].reverse().find((row) => row.event === "run_interrupted");
  if (existing) {
    return {
      status: "already_interrupted",
      startedAt,
      outputDir,
      interruptedAt: existing.eventAt,
      reason: existing.reason,
      progressPath: paths.progressPath
    };
  }
  const lastProgressEvent = progress.rows.at(-1);
  const run = {
    startedAt,
    options: manifest.options,
    runManifest: manifest.runManifest
  };
  await appendScaleEvidenceProgress(run, paths, "run_interrupted", {
    reason: options.reason ?? "manual stop",
    lastEvent: lastProgressEvent?.event,
    lastEventAt: lastProgressEvent?.eventAt,
    lastCommandId: latestProgressCommand(progress.rows)?.id,
    startedCommands: uniqueProgressCommandIds(progress.rows, ["command_started"]).size,
    completedCommands: uniqueProgressCommandIds(progress.rows, ["command_completed", "command_reused"]).size
  });
  return {
    status: "interrupted",
    startedAt,
    outputDir,
    progressPath: paths.progressPath
  };
}

export async function writeScaleEvidenceArtifacts(report, options = {}) {
  const paths = scaleEvidenceArtifactPaths(options.outputDir ?? defaultScaleEvidenceOptions.outputDir, report.startedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const reportWithArtifacts = {
    ...report,
    artifacts: paths
  };
  await writeFile(paths.reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(paths.latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(paths.indexPath, `${JSON.stringify(indexRowForReport(reportWithArtifacts))}\n`, "utf8");
  return reportWithArtifacts;
}

export async function runScaleEvidence(options = {}) {
  const {
    runCommandFn = runCommand,
    nowFn = () => new Date().toISOString(),
    sourceFingerprintFn = buildScaleEvidenceSourceFingerprint,
    ...publicOptions
  } = options;
  const defaultOptions = options.profile
    ? parseScaleEvidenceArgs(["--profile", options.profile])
    : parseScaleEvidenceArgs([]);
  const execute = publicOptions.execute ?? defaultOptions.execute;
  const resolvedOptions = {
    ...defaultOptions,
    ...publicOptions,
    outputDir: publicOptions.outputDir ?? defaultScaleEvidenceOptions.outputDir,
    writeArtifacts: publicOptions.writeArtifacts ?? Boolean(execute)
  };
  if (resolvedOptions.resumeStartedAt && !resolvedOptions.execute) {
    throw new Error("--resume-started-at requires --yes");
  }
  if (resolvedOptions.resumeStartedAt && !resolvedOptions.writeArtifacts) {
    throw new Error("--resume-started-at requires artifact writes");
  }
  const startedAt = resolvedOptions.resumeStartedAt ?? resolvedOptions.startedAt ?? nowFn();
  const commands = buildScaleEvidenceCommandPlan(resolvedOptions);
  const initialSourceFingerprint = resolvedOptions.execute
    ? await sourceFingerprintFn()
    : undefined;
  const runManifest = buildScaleEvidenceRunManifest(
    resolvedOptions,
    commands,
    process.env,
    initialSourceFingerprint
  );
  if (!resolvedOptions.execute) {
    const run = { execute: false, commands, results: [] };
    const report = {
      startedAt,
      completedAt: startedAt,
      strict: Boolean(resolvedOptions.strict),
      execute: false,
      writeArtifacts: false,
      outputDir: resolvedOptions.outputDir,
      options: resolvedOptions,
      runManifest,
      sourceIntegrity: { status: "not_measured" },
      commandPlan: commands,
      results: [],
      summary: summarizeScaleEvidenceRun(run)
    };
    return report;
  }

  const initialReport = {
    startedAt,
    completedAt: undefined,
    strict: Boolean(resolvedOptions.strict),
    execute: true,
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    runManifest,
    sourceIntegrity: {
      status: "ok",
      expected: initialSourceFingerprint,
      observed: initialSourceFingerprint
    },
    commandPlan: commands,
    results: [],
    summary: undefined
  };
  const resumeState = resolvedOptions.resumeStartedAt
    ? await readScaleEvidenceResumeState(initialReport, resolvedOptions, commands)
    : undefined;
  if (resumeState?.completedReport) {
    return resumeState.completedReport;
  }
  const progressPaths = resolvedOptions.writeArtifacts
    ? resumeState?.paths ?? await writeScaleEvidenceStartArtifacts(initialReport, { outputDir: resolvedOptions.outputDir })
    : undefined;
  const reusableResults = resumeState?.reusableResults ?? new Map();
  if (progressPaths && resumeState) {
    await appendScaleEvidenceProgress(initialReport, progressPaths, "run_resumed", {
      commandCount: commands.length,
      reusedCommandIds: [...reusableResults.keys()],
      remainingCommandIds: commands
        .filter((command) => !reusableResults.has(command.id))
        .map((command) => command.id)
    });
  }
  const results = [];
  let observedSourceFingerprint = initialSourceFingerprint;
  let sourceIntegrity = {
    status: "ok",
    expected: initialSourceFingerprint,
    observed: initialSourceFingerprint
  };
  for (const command of commands) {
    const reusableResult = reusableResults.get(command.id);
    if (reusableResult) {
      results.push(reusableResult);
      if (progressPaths) {
        await appendScaleEvidenceProgress(initialReport, progressPaths, "command_reused", {
          id: command.id,
          exitCode: reusableResult.exitCode,
          status: reusableResult.status,
          summary: reusableResult.summary
        });
      }
      continue;
    }
    if (progressPaths) {
      await appendScaleEvidenceProgress(initialReport, progressPaths, "command_started", {
        id: command.id,
        description: command.description,
        command: command.command,
        args: command.args
      });
    }
    let guardedSourceFingerprint = initialSourceFingerprint;
    let sourceGuardError;
    const rawResult = await runCommandFn(
      command.command,
      command.args,
      {
        ...scaleEvidenceCommandLimits(resolvedOptions, command),
        guardIntervalMs: scaleEvidenceSourceGuardIntervalMs,
        guardFn: async () => {
          try {
            guardedSourceFingerprint = await sourceFingerprintFn();
            if (!scaleEvidenceSourceFingerprintsMatch(initialSourceFingerprint, guardedSourceFingerprint)) {
              throw new Error(`scale evidence source or schema changed while ${command.id} was running`);
            }
            return true;
          } catch (error) {
            sourceGuardError = error instanceof Error ? error.message : String(error);
            throw error;
          }
        }
      }
    );
    let compactResult = compactCommandResult(command, rawResult);
    let fingerprintError = rawResult.guardError ?? sourceGuardError;
    try {
      observedSourceFingerprint = await sourceFingerprintFn();
    } catch (error) {
      fingerprintError ??= error instanceof Error ? error.message : String(error);
      observedSourceFingerprint = undefined;
    }
    const sourceDrifted = !scaleEvidenceSourceFingerprintsMatch(
      initialSourceFingerprint,
      observedSourceFingerprint
    ) || rawResult.guardFailed === true;
    if (sourceDrifted) {
      const message = fingerprintError
        ? `scale evidence source fingerprint verification failed after ${command.id}: ${fingerprintError}`
        : `scale evidence source or schema changed after ${command.id}`;
      const sourceFinding = {
        severity: "critical",
        code: "scale_evidence_source_drift_detected",
        message
      };
      compactResult = {
        ...compactResult,
        exitCode: 1,
        status: "critical",
        error: message,
        summary: {
          ...(compactResult.summary ?? {}),
          status: "critical",
          findings: [...(compactResult.summary?.findings ?? []), sourceFinding]
        }
      };
      sourceIntegrity = {
        status: "critical",
        expected: initialSourceFingerprint,
        observed: observedSourceFingerprint ?? guardedSourceFingerprint,
        afterCommandId: command.id,
        error: fingerprintError
      };
    } else {
      sourceIntegrity = {
        status: "ok",
        expected: initialSourceFingerprint,
        observed: observedSourceFingerprint
      };
    }
    results.push(compactResult);
    if (progressPaths) {
      await appendScaleEvidenceProgress(initialReport, progressPaths, "command_completed", {
        id: command.id,
        exitCode: compactResult.exitCode,
        status: compactResult.status,
        parseError: compactResult.parseError,
        error: compactResult.error,
        summary: compactResult.summary
      });
    }
    if (sourceDrifted) {
      if (progressPaths) {
        await appendScaleEvidenceProgress(initialReport, progressPaths, "source_drift_detected", {
          id: command.id,
          expectedDigest: initialSourceFingerprint?.digest,
          observedDigest: observedSourceFingerprint?.digest,
          error: fingerprintError
        });
      }
      break;
    }
    const nonGatingPreSnapshot = command.id === "pre-snapshot"
      && commands.some((candidate) => candidate.id === "post-snapshot");
    const strictCommandFailed = resolvedOptions.strict
      && !nonGatingPreSnapshot
      && (
        compactResult.exitCode !== 0
        || compactResult.timedOut
        || compactResult.outputLimitExceeded
        || compactResult.parseError
        || compactResult.error
        || !okEvidenceStatuses.has(compactResult.status)
      );
    if (strictCommandFailed) {
      if (progressPaths) {
        await appendScaleEvidenceProgress(initialReport, progressPaths, "run_aborted", {
          id: command.id,
          status: compactResult.status,
          exitCode: compactResult.exitCode,
          reason: "strict_child_not_ok"
        });
      }
      break;
    }
  }
  const completedAt = nowFn();
  const run = { execute: true, commands, results };
  const report = {
    startedAt,
    completedAt,
    strict: Boolean(resolvedOptions.strict),
    execute: true,
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    runManifest,
    sourceIntegrity,
    commandPlan: commands,
    results,
    summary: summarizeScaleEvidenceRun(run)
  };
  if (progressPaths) {
    await appendScaleEvidenceProgress(report, progressPaths, "run_completed", {
      status: report.summary.status,
      executedChecks: report.summary.executedChecks,
      failedChecks: report.summary.failedChecks,
      criticalChecks: report.summary.criticalChecks,
      attentionChecks: report.summary.attentionChecks,
      sourceIntegrityStatus: report.sourceIntegrity.status
    });
  }
  if (!resolvedOptions.writeArtifacts) return report;
  return await writeScaleEvidenceArtifacts(report, { outputDir: resolvedOptions.outputDir });
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  if (args.includes("--mark-interrupted")) {
    const interruptionOptions = parseScaleEvidenceInterruptionArgs(args);
    const interruption = await markScaleEvidenceRunInterrupted(interruptionOptions);
    console.log(JSON.stringify(interruption, null, 2));
    return;
  }
  if (args.includes("--status")) {
    const statusOptions = parseScaleEvidenceStatusArgs(args);
    const status = await readScaleEvidenceStatus(statusOptions);
    console.log(JSON.stringify(status, null, 2));
    if (status.status === "critical" || (statusOptions.strict && status.status !== "ok")) {
      process.exitCode = 1;
    }
    return;
  }
  const options = parseScaleEvidenceArgs(args);
  assertScaleEvidenceIsolation(options);
  const report = await runScaleEvidence(options);
  console.log(JSON.stringify(report, null, 2));
  if (options.strict && report.summary.status !== "ok" && report.summary.status !== "planned") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
