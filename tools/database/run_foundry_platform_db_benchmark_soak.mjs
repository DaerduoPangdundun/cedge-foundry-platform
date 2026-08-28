import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES,
  DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
  runBoundedChildCommand
} from "./bounded_child_process.mjs";

export const defaultBenchmarkSoakOptions = {
  profile: "mixed-object-file",
  batches: 12,
  batchSize: 25,
  concurrency: 4,
  namespace: "postgres-benchmark-soak",
  organizationId: "benchmark",
  spaceId: "postgres",
  minOperationsPerSecond: 0,
  minTotalOperations: 0,
  minWorkerCount: 0,
  minSeriesTotalOperations: 0,
  commandTimeoutMs: DEFAULT_BOUNDED_COMMAND_TIMEOUT_MS,
  maxCommandOutputBytes: DEFAULT_BOUNDED_COMMAND_OUTPUT_BYTES,
  iterations: 1,
  intervalMs: 0,
  outputDir: "artifacts/db-benchmark-soak-series"
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL benchmark soak runner",
    "",
    "Usage:",
    "  npm run db:benchmark:soak",
    "  npm run db:benchmark:soak -- --yes --strict",
    "  npm run db:benchmark:soak -- --yes --batches 24 --batch-size 50 --concurrency 6",
    "  npm run db:benchmark:soak -- --profile mixed-object-file --min-ops-per-second 100",
    "  npm run db:benchmark:soak -- --yes --strict --batches 100 --batch-size 200 --concurrency 10 --min-total-operations 100000 --min-worker-count 10",
    "  npm run db:benchmark:soak -- --yes --strict --iterations 3 --batches 24 --batch-size 50 --concurrency 6 --min-series-total-operations 10000",
    "  npm run db:benchmark:soak -- --yes --strict --iterations 36 --interval-ms 300000 --resume-started-at 2026-06-20T00:00:00.000Z",
    "  npm run db:benchmark:soak:series",
    "  npm run db:benchmark:soak:help",
    "  npm run db:benchmark:soak:test",
    "",
    "Behavior:",
    "  Defaults to dry-run and only generates the benchmark operation plan.",
    "  With --yes, runs the configured concurrent benchmark against the current schema.",
    "  A real soak then runs db:locks:status:strict, cleanup --yes, an idempotent cleanup/vacuum hygiene pass, and cleanup --dry-run.",
    "  Cleanup is scoped to the benchmark tenant and namespace.",
    "  Use --strict to fail on benchmark, lock, cleanup, write-impact, throughput, operation-count, or worker-count findings.",
    "  With --iterations greater than 1, repeats the soak and writes a compact series report, soak-series-latest.json, and soak-series-index.jsonl.",
    "  Series runs write a start manifest and progress JSONL; use --resume-started-at to reuse successful snapshot_completed rows and run only missing soak windows.",
    "  Every child command has a bounded deadline and a shared stdout/stderr byte budget.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL when --yes is supplied."
  ].join("\n"));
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

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  return value ? String(value) : fallback;
}

export function parseBenchmarkSoakArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    profile: stringArg(args, "--profile", defaultBenchmarkSoakOptions.profile),
    batches: positiveIntegerArg(args, "--batches", defaultBenchmarkSoakOptions.batches, 10_000),
    batchSize: positiveIntegerArg(args, "--batch-size", defaultBenchmarkSoakOptions.batchSize, 100_000),
    concurrency: positiveIntegerArg(args, "--concurrency", defaultBenchmarkSoakOptions.concurrency, 256),
    namespace: stringArg(args, "--namespace", defaultBenchmarkSoakOptions.namespace),
    organizationId: stringArg(args, "--organization-id", defaultBenchmarkSoakOptions.organizationId),
    spaceId: stringArg(args, "--space-id", defaultBenchmarkSoakOptions.spaceId),
    minOperationsPerSecond: numberArg(
      args,
      "--min-ops-per-second",
      defaultBenchmarkSoakOptions.minOperationsPerSecond
    ),
    minTotalOperations: positiveIntegerArg(
      args,
      "--min-total-operations",
      defaultBenchmarkSoakOptions.minTotalOperations,
      100_000_000
    ),
    minSeriesTotalOperations: positiveIntegerArg(
      args,
      "--min-series-total-operations",
      defaultBenchmarkSoakOptions.minSeriesTotalOperations,
      1_000_000_000
    ),
    minWorkerCount: positiveIntegerArg(
      args,
      "--min-worker-count",
      defaultBenchmarkSoakOptions.minWorkerCount,
      10_000
    ),
    commandTimeoutMs: positiveIntegerArg(
      args,
      "--command-timeout-ms",
      defaultBenchmarkSoakOptions.commandTimeoutMs,
      24 * 60 * 60 * 1_000
    ),
    maxCommandOutputBytes: positiveIntegerArg(
      args,
      "--max-command-output-bytes",
      defaultBenchmarkSoakOptions.maxCommandOutputBytes,
      256 * 1024 * 1024
    ),
    iterations: positiveIntegerArg(args, "--iterations", defaultBenchmarkSoakOptions.iterations, 10_000),
    intervalMs: nonNegativeIntegerArg(args, "--interval-ms", defaultBenchmarkSoakOptions.intervalMs),
    resumeStartedAt: stringArg(args, "--resume-started-at", undefined),
    writeArtifacts: !args.includes("--no-write"),
    outputDir: stringArg(args, "--output-dir", defaultBenchmarkSoakOptions.outputDir)
  };
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

export function benchmarkSoakBenchmarkArgs(options, dryRun) {
  return [
    "--prefix",
    "apps/api",
    "run",
    "postgres:benchmark",
    "--",
    dryRun ? "--dry-run" : "--assume-schema-current",
    "--profile",
    options.profile,
    "--batches",
    String(options.batches),
    "--batch-size",
    String(options.batchSize),
    "--concurrency",
    String(options.concurrency),
    "--namespace",
    options.namespace,
    "--organization-id",
    options.organizationId,
    "--space-id",
    options.spaceId
  ];
}

export function benchmarkSoakCleanupArgs(options, dryRun) {
  return [
    "--prefix",
    "apps/api",
    "run",
    "postgres:benchmark",
    "--",
    "--cleanup",
    dryRun ? "--dry-run" : "--yes",
    "--profile",
    options.profile,
    "--namespace",
    options.namespace,
    "--organization-id",
    options.organizationId,
    "--space-id",
    options.spaceId
  ];
}

function locksStatusStrictArgs() {
  return ["tools/database/check_foundry_platform_db_locks.mjs", "--strict"];
}

export function parseJsonOutput(output) {
  const lines = String(output ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().startsWith("{"));
  if (start < 0) return undefined;
  return JSON.parse(lines.slice(start).join("\n"));
}

export async function runCommand(command, args, options = {}) {
  return await runBoundedChildCommand(command, args, {
    ...options,
    parseOutput: parseJsonOutput
  });
}

function cleanupRowCount(cleanupResult) {
  const after = cleanupResult?.parsed?.after;
  if (!after || typeof after !== "object") return undefined;
  return Object.values(after).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

function addFinding(findings, severity, code, message) {
  findings.push({ severity, code, message });
}

function addSeriesFinding(findings, severity, code, message, iteration) {
  findings.push({ severity, code, message, iteration });
}

function benchmarkWriteImpactStatus(benchmark) {
  const directStatus = benchmark?.writeImpact?.status;
  if (directStatus) return directStatus;
  const batchStatuses = Array.isArray(benchmark?.batchesDetail)
    ? benchmark.batchesDetail.map((batch) => batch?.impactStatus).filter(Boolean)
    : [];
  if (!batchStatuses.length) return undefined;
  if (batchStatuses.includes("critical")) return "critical";
  if (batchStatuses.includes("attention")) return "attention";
  if (batchStatuses.every((status) => status === "ok")) return "ok";
  return "unknown";
}

function addCommandBoundaryFindings(findings, result, codePrefix, label) {
  if (result?.timedOut) {
    addFinding(findings, "critical", `${codePrefix}_timeout`, `${label} exceeded its command deadline`);
  }
  if (result?.outputLimitExceeded) {
    addFinding(findings, "critical", `${codePrefix}_output_limit`, `${label} exceeded its stdout/stderr byte budget`);
  }
}

export function summarizeBenchmarkSoak(run) {
  const findings = [];
  const benchmark = run.benchmark?.parsed;
  const writeImpactStatus = benchmarkWriteImpactStatus(benchmark);
  const operationsPerSecond = Number(benchmark?.operationsPerSecond ?? 0);
  const totalOperations = Number(benchmark?.totalOperations ?? 0);
  const workerCount = Number(benchmark?.concurrencyPlan?.workerCount ?? 0);
  const cleanupResidualRows = cleanupRowCount(run.cleanupVerify);

  addCommandBoundaryFindings(findings, run.benchmark, "benchmark", "benchmark command");
  addCommandBoundaryFindings(findings, run.lockStatus, "lock_status", "lock status command");
  addCommandBoundaryFindings(findings, run.cleanupApply, "cleanup_apply", "cleanup apply command");
  addCommandBoundaryFindings(findings, run.cleanupHygiene, "cleanup_hygiene", "cleanup hygiene command");
  addCommandBoundaryFindings(findings, run.cleanupVerify, "cleanup_verify", "cleanup verification command");

  if (run.benchmark?.exitCode !== 0) {
    addFinding(findings, "critical", "benchmark_failed", "benchmark command returned a non-zero exit code");
  }
  if (run.benchmark?.parseError) {
    addFinding(findings, "critical", "benchmark_json_parse_failed", "benchmark output could not be parsed as JSON");
  }
  if (writeImpactStatus === "critical") {
    addFinding(findings, "critical", "write_impact_critical", "benchmark write-impact estimate crossed a critical threshold");
  } else if (writeImpactStatus === "attention") {
    addFinding(findings, "attention", "write_impact_attention", "benchmark write-impact estimate crossed an attention threshold");
  }
  if (run.execute && run.options.minOperationsPerSecond > 0 && operationsPerSecond < run.options.minOperationsPerSecond) {
    addFinding(findings, "attention", "throughput_below_minimum", "benchmark throughput was below the configured minimum");
  }
  if (run.options.minTotalOperations > 0 && totalOperations < run.options.minTotalOperations) {
    addFinding(findings, "attention", "total_operations_below_minimum", "benchmark total operations were below the configured minimum");
  }
  if (run.options.minWorkerCount > 0 && workerCount < run.options.minWorkerCount) {
    addFinding(findings, "attention", "worker_count_below_minimum", "benchmark worker count was below the configured minimum");
  }
  if (run.lockStatus && run.lockStatus.exitCode !== 0) {
    addFinding(findings, "critical", "lock_status_failed", "db:locks:status:strict returned a non-zero exit code");
  }
  if (run.cleanupApply && run.cleanupApply.exitCode !== 0) {
    addFinding(findings, "critical", "cleanup_apply_failed", "benchmark cleanup --yes returned a non-zero exit code");
  }
  if (run.cleanupHygiene && run.cleanupHygiene.exitCode !== 0) {
    addFinding(findings, "critical", "cleanup_hygiene_failed", "benchmark cleanup hygiene pass returned a non-zero exit code");
  }
  if (run.cleanupVerify && run.cleanupVerify.exitCode !== 0) {
    addFinding(findings, "critical", "cleanup_verify_failed", "benchmark cleanup --dry-run returned a non-zero exit code");
  }
  if (cleanupResidualRows !== undefined && cleanupResidualRows > 0) {
    addFinding(findings, "critical", "cleanup_residual_rows", "benchmark cleanup verification found residual rows");
  }

  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";

  return {
    status,
    execute: run.execute,
    profile: run.options.profile,
    batches: run.options.batches,
    batchSize: run.options.batchSize,
    concurrency: run.options.concurrency,
    namespace: run.options.namespace,
    minTotalOperations: run.options.minTotalOperations,
    minWorkerCount: run.options.minWorkerCount,
    totalOperations,
    operationsPerSecond: run.execute ? operationsPerSecond : undefined,
    writeImpactStatus: writeImpactStatus ?? "unknown",
    workerCount,
    lockStatus: run.lockStatus?.parsed?.status ?? (run.lockStatus ? "error" : "skipped"),
    cleanupResidualRows,
    findings
  };
}

export async function runBenchmarkSoak(options) {
  const run = {
    checkedAt: new Date().toISOString(),
    execute: options.execute,
    options,
    benchmark: undefined,
    lockStatus: undefined,
    cleanupApply: undefined,
    cleanupHygiene: undefined,
    cleanupVerify: undefined
  };
  const npm = npmExecutable();
  const commandLimits = {
    timeoutMs: options.commandTimeoutMs,
    maxOutputBytes: options.maxCommandOutputBytes
  };
  if (!options.execute) {
    run.benchmark = await runCommand(npm, benchmarkSoakBenchmarkArgs(options, true), commandLimits);
    return {
      ...run,
      summary: summarizeBenchmarkSoak(run)
    };
  }

  try {
    run.benchmark = await runCommand(npm, benchmarkSoakBenchmarkArgs(options, false), commandLimits);
    run.lockStatus = await runCommand(process.execPath, locksStatusStrictArgs(), commandLimits);
  } finally {
    run.cleanupApply = await runCommand(npm, benchmarkSoakCleanupArgs(options, false), commandLimits);
    run.cleanupHygiene = await runCommand(npm, benchmarkSoakCleanupArgs(options, false), commandLimits);
    run.cleanupVerify = await runCommand(npm, benchmarkSoakCleanupArgs(options, true), commandLimits);
  }
  return {
    ...run,
    summary: summarizeBenchmarkSoak(run)
  };
}

function safeTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, "-");
}

export function benchmarkSoakSeriesArtifactPaths(outputDir, startedAt) {
  const resolvedOutputDir = resolve(outputDir);
  const fileName = `${safeTimestamp(startedAt)}-benchmark-soak-series.json`;
  const manifestName = `${safeTimestamp(startedAt)}-benchmark-soak-series-manifest.json`;
  const progressName = `${safeTimestamp(startedAt)}-benchmark-soak-series-progress.jsonl`;
  return {
    outputDir: resolvedOutputDir,
    reportPath: join(resolvedOutputDir, fileName),
    manifestPath: join(resolvedOutputDir, manifestName),
    progressPath: join(resolvedOutputDir, progressName),
    indexPath: join(resolvedOutputDir, "soak-series-index.jsonl"),
    latestPath: join(resolvedOutputDir, "soak-series-latest.json")
  };
}

function numberField(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function compactBenchmarkSoakSnapshot(run, iteration) {
  const summary = run.summary ?? {};
  return {
    iteration,
    checkedAt: run.checkedAt,
    status: summary.status ?? "unknown",
    execute: Boolean(summary.execute),
    profile: summary.profile,
    batches: summary.batches,
    batchSize: summary.batchSize,
    concurrency: summary.concurrency,
    namespace: summary.namespace,
    totalOperations: numberField(summary.totalOperations),
    operationsPerSecond: summary.operationsPerSecond,
    writeImpactStatus: summary.writeImpactStatus ?? "unknown",
    workerCount: numberField(summary.workerCount),
    lockStatus: summary.lockStatus ?? "unknown",
    cleanupResidualRows: summary.cleanupResidualRows,
    findings: Array.isArray(summary.findings) ? summary.findings : []
  };
}

export function summarizeBenchmarkSoakSeries(snapshots, options = {}) {
  const findings = [];
  if (!snapshots.length) {
    addSeriesFinding(findings, "critical", "benchmark_soak_series_empty", "benchmark soak series did not collect any snapshots");
  }
  for (const snapshot of snapshots) {
    if (snapshot.status === "critical") {
      addSeriesFinding(findings, "critical", "benchmark_soak_series_snapshot_critical", "benchmark soak series contains a critical snapshot", snapshot.iteration);
    } else if (snapshot.status !== "ok") {
      addSeriesFinding(findings, "attention", "benchmark_soak_series_snapshot_not_ok", "benchmark soak series contains a non-ok snapshot", snapshot.iteration);
    }
  }
  const totalOperations = snapshots.reduce((sum, snapshot) => sum + numberField(snapshot.totalOperations), 0);
  const operationsPerSecondValues = snapshots
    .map((snapshot) => Number(snapshot.operationsPerSecond))
    .filter((value) => Number.isFinite(value));
  const cleanupResidualRowsMax = snapshots.length
    ? Math.max(...snapshots.map((snapshot) => numberField(snapshot.cleanupResidualRows)))
    : 0;
  if (cleanupResidualRowsMax > 0) {
    addSeriesFinding(findings, "critical", "benchmark_soak_series_cleanup_residual_rows", "benchmark soak series left residual cleanup rows");
  }
  if (options.minSeriesTotalOperations > 0 && totalOperations < options.minSeriesTotalOperations) {
    addSeriesFinding(findings, "attention", "benchmark_soak_series_total_operations_below_minimum", "benchmark soak series total operations were below the configured minimum");
  }
  const status = findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : findings.length
      ? "attention"
      : "ok";
  return {
    status,
    iterations: snapshots.length,
    okSnapshots: snapshots.filter((snapshot) => snapshot.status === "ok").length,
    attentionSnapshots: snapshots.filter((snapshot) => snapshot.status === "attention").length,
    criticalSnapshots: snapshots.filter((snapshot) => snapshot.status === "critical").length,
    totalOperations,
    minSeriesTotalOperations: options.minSeriesTotalOperations ?? 0,
    operationsPerSecondMin: operationsPerSecondValues.length ? Math.min(...operationsPerSecondValues) : undefined,
    operationsPerSecondMax: operationsPerSecondValues.length ? Math.max(...operationsPerSecondValues) : undefined,
    operationsPerSecondAverage: operationsPerSecondValues.length
      ? operationsPerSecondValues.reduce((sum, value) => sum + value, 0) / operationsPerSecondValues.length
      : undefined,
    workerCountMin: snapshots.length ? Math.min(...snapshots.map((snapshot) => numberField(snapshot.workerCount))) : 0,
    workerCountMax: snapshots.length ? Math.max(...snapshots.map((snapshot) => numberField(snapshot.workerCount))) : 0,
    cleanupResidualRowsMax,
    criticalFindings: findings.filter((finding) => finding.severity === "critical").length,
    attentionFindings: findings.filter((finding) => finding.severity === "attention").length,
    findings
  };
}

function indexRowForBenchmarkSoakSeries(report) {
  return {
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    status: report.summary.status,
    execute: report.execute,
    iterations: report.summary.iterations,
    okSnapshots: report.summary.okSnapshots,
    attentionSnapshots: report.summary.attentionSnapshots,
    criticalSnapshots: report.summary.criticalSnapshots,
    totalOperations: report.summary.totalOperations,
    operationsPerSecondMin: report.summary.operationsPerSecondMin,
    operationsPerSecondMax: report.summary.operationsPerSecondMax,
    operationsPerSecondAverage: report.summary.operationsPerSecondAverage,
    cleanupResidualRowsMax: report.summary.cleanupResidualRowsMax,
    reportPath: report.artifacts?.reportPath
  };
}

export async function writeBenchmarkSoakSeriesArtifacts(report, options = {}) {
  const paths = benchmarkSoakSeriesArtifactPaths(options.outputDir ?? defaultBenchmarkSoakOptions.outputDir, report.startedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const reportWithArtifacts = {
    ...report,
    artifacts: paths
  };
  await writeFile(paths.reportPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await writeFile(paths.latestPath, JSON.stringify(reportWithArtifacts, null, 2), "utf8");
  await appendFile(paths.indexPath, `${JSON.stringify(indexRowForBenchmarkSoakSeries(reportWithArtifacts))}\n`, "utf8");
  return reportWithArtifacts;
}

function benchmarkSoakSeriesProgressRow(report, event, detail = {}) {
  return {
    eventAt: new Date().toISOString(),
    runStartedAt: report.startedAt,
    event,
    ...detail
  };
}

function benchmarkSoakSeriesManifestOptions(options) {
  return {
    execute: Boolean(options.execute),
    strict: Boolean(options.strict),
    profile: options.profile,
    batches: options.batches,
    batchSize: options.batchSize,
    concurrency: options.concurrency,
    namespace: options.namespace,
    organizationId: options.organizationId,
    spaceId: options.spaceId,
    minOperationsPerSecond: options.minOperationsPerSecond,
    minTotalOperations: options.minTotalOperations,
    minSeriesTotalOperations: options.minSeriesTotalOperations,
    minWorkerCount: options.minWorkerCount,
    commandTimeoutMs: options.commandTimeoutMs,
    maxCommandOutputBytes: options.maxCommandOutputBytes,
    iterations: options.iterations,
    intervalMs: options.intervalMs,
    outputDir: options.outputDir
  };
}

function buildBenchmarkSoakSnapshotCommandPlan(options) {
  const npm = npmExecutable();
  if (!options.execute) {
    return [
      {
        id: "benchmark-dry-run",
        command: npm,
        args: benchmarkSoakBenchmarkArgs(options, true)
      }
    ];
  }
  return [
    {
      id: "benchmark-apply",
      command: npm,
      args: benchmarkSoakBenchmarkArgs(options, false)
    },
    {
      id: "locks-status-strict",
      command: process.execPath,
      args: locksStatusStrictArgs()
    },
    {
      id: "cleanup-apply",
      command: npm,
      args: benchmarkSoakCleanupArgs(options, false)
    },
    {
      id: "cleanup-hygiene",
      command: npm,
      args: benchmarkSoakCleanupArgs(options, false)
    },
    {
      id: "cleanup-verify",
      command: npm,
      args: benchmarkSoakCleanupArgs(options, true)
    }
  ];
}

export async function writeBenchmarkSoakSeriesStartArtifacts(report, options = {}) {
  const paths = benchmarkSoakSeriesArtifactPaths(options.outputDir ?? defaultBenchmarkSoakOptions.outputDir, report.startedAt);
  await mkdir(paths.outputDir, { recursive: true });
  const manifest = {
    startedAt: report.startedAt,
    options: benchmarkSoakSeriesManifestOptions(report.options),
    snapshotCommandPlan: report.snapshotCommandPlan
  };
  await writeFile(paths.manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  await appendFile(paths.progressPath, `${JSON.stringify(benchmarkSoakSeriesProgressRow(report, "series_started", {
    iterations: report.iterations,
    intervalMs: report.intervalMs,
    manifestPath: paths.manifestPath
  }))}\n`, "utf8");
  return paths;
}

export async function appendBenchmarkSoakSeriesProgress(report, paths, event, detail = {}) {
  await appendFile(paths.progressPath, `${JSON.stringify(benchmarkSoakSeriesProgressRow(report, event, detail))}\n`, "utf8");
}

async function readJsonFileIfPresent(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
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

function assertBenchmarkSoakSeriesResumeManifest(report, manifest) {
  if (JSON.stringify(manifest?.options) !== JSON.stringify(benchmarkSoakSeriesManifestOptions(report.options))) {
    throw new Error("benchmark soak series resume manifest does not match command plan");
  }
  if (JSON.stringify(manifest?.snapshotCommandPlan) !== JSON.stringify(report.snapshotCommandPlan)) {
    throw new Error("benchmark soak series resume manifest does not match command plan");
  }
}

function reusableBenchmarkSoakSeriesSnapshots(progressRows) {
  const snapshotsByIteration = new Map();
  for (const row of progressRows) {
    if (row.event !== "snapshot_completed" || !Number.isFinite(Number(row.iteration))) continue;
    const snapshot = row.snapshot;
    if (!snapshot || snapshot.status !== "ok") continue;
    snapshotsByIteration.set(Number(row.iteration), {
      ...snapshot,
      resumed: true
    });
  }
  return snapshotsByIteration;
}

async function readBenchmarkSoakSeriesResumeState(report, options) {
  const startedAt = options.resumeStartedAt ?? report.startedAt;
  if (Number.isNaN(Date.parse(startedAt ?? ""))) {
    throw new Error("--resume-started-at must be an ISO timestamp from an existing benchmark soak series");
  }
  const paths = benchmarkSoakSeriesArtifactPaths(options.outputDir ?? defaultBenchmarkSoakOptions.outputDir, startedAt);
  const manifest = await readJsonFileIfPresent(paths.manifestPath);
  if (!manifest) {
    throw new Error(`benchmark soak series resume manifest not found: ${paths.manifestPath}`);
  }
  assertBenchmarkSoakSeriesResumeManifest(report, manifest);
  const completedReport = await readJsonFileIfPresent(paths.reportPath);
  if (completedReport?.summary) {
    return { paths, completedReport, reusableSnapshots: new Map() };
  }
  const progress = await readJsonlFileIfPresent(paths.progressPath);
  if (progress.parseErrors.length) {
    throw new Error(`benchmark soak series resume progress contains ${progress.parseErrors.length} parse error(s): ${paths.progressPath}`);
  }
  return {
    paths,
    reusableSnapshots: reusableBenchmarkSoakSeriesSnapshots(progress.rows)
  };
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function runBenchmarkSoakSeries(options = {}) {
  const resolvedOptions = {
    ...parseBenchmarkSoakArgs([]),
    ...options,
    iterations: options.iterations ?? defaultBenchmarkSoakOptions.iterations,
    intervalMs: options.intervalMs ?? defaultBenchmarkSoakOptions.intervalMs,
    outputDir: options.outputDir ?? defaultBenchmarkSoakOptions.outputDir,
    writeArtifacts: options.writeArtifacts !== false
  };
  const runSnapshot = resolvedOptions.runSnapshot ?? runBenchmarkSoak;
  if (resolvedOptions.resumeStartedAt && !resolvedOptions.writeArtifacts) {
    throw new Error("--resume-started-at requires artifact writes");
  }
  const startedAt = resolvedOptions.resumeStartedAt ?? resolvedOptions.startedAt ?? new Date().toISOString();
  const snapshotCommandPlan = buildBenchmarkSoakSnapshotCommandPlan(resolvedOptions);
  const initialReport = {
    startedAt,
    strict: Boolean(resolvedOptions.strict),
    execute: Boolean(resolvedOptions.execute),
    profile: resolvedOptions.profile,
    batches: resolvedOptions.batches,
    batchSize: resolvedOptions.batchSize,
    concurrency: resolvedOptions.concurrency,
    namespace: resolvedOptions.namespace,
    organizationId: resolvedOptions.organizationId,
    spaceId: resolvedOptions.spaceId,
    minOperationsPerSecond: resolvedOptions.minOperationsPerSecond,
    minTotalOperations: resolvedOptions.minTotalOperations,
    minSeriesTotalOperations: resolvedOptions.minSeriesTotalOperations,
    minWorkerCount: resolvedOptions.minWorkerCount,
    iterations: resolvedOptions.iterations,
    intervalMs: resolvedOptions.intervalMs,
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    snapshotCommandPlan,
    snapshots: [],
    summary: undefined
  };
  const resumeState = resolvedOptions.resumeStartedAt
    ? await readBenchmarkSoakSeriesResumeState(initialReport, resolvedOptions)
    : undefined;
  if (resumeState?.completedReport) {
    return resumeState.completedReport;
  }
  const progressPaths = resolvedOptions.writeArtifacts
    ? resumeState?.paths ?? await writeBenchmarkSoakSeriesStartArtifacts(initialReport, { outputDir: resolvedOptions.outputDir })
    : undefined;
  const reusableSnapshots = resumeState?.reusableSnapshots ?? new Map();
  if (progressPaths && resumeState) {
    await appendBenchmarkSoakSeriesProgress(initialReport, progressPaths, "series_resumed", {
      reusedIterations: [...reusableSnapshots.keys()],
      remainingIterations: Array.from({ length: resolvedOptions.iterations }, (_, index) => index + 1)
        .filter((iteration) => !reusableSnapshots.has(iteration))
    });
  }
  const snapshots = [];
  let abortedAtIteration;
  for (let index = 0; index < resolvedOptions.iterations; index += 1) {
    const iteration = index + 1;
    const reusableSnapshot = reusableSnapshots.get(iteration);
    if (reusableSnapshot) {
      snapshots.push(reusableSnapshot);
      if (progressPaths) {
        await appendBenchmarkSoakSeriesProgress(initialReport, progressPaths, "snapshot_reused", {
          iteration,
          snapshot: reusableSnapshot
        });
      }
      continue;
    }
    if (progressPaths) {
      await appendBenchmarkSoakSeriesProgress(initialReport, progressPaths, "snapshot_started", {
        iteration
      });
    }
    const snapshot = await runSnapshot({
      ...resolvedOptions,
      runSnapshot: undefined,
      resumeStartedAt: undefined
    });
    const compactSnapshot = compactBenchmarkSoakSnapshot(snapshot, iteration);
    snapshots.push(compactSnapshot);
    if (progressPaths) {
      await appendBenchmarkSoakSeriesProgress(initialReport, progressPaths, "snapshot_completed", {
        iteration,
        snapshot: compactSnapshot
      });
    }
    if (resolvedOptions.strict && compactSnapshot.status !== "ok") {
      abortedAtIteration = iteration;
      if (progressPaths) {
        await appendBenchmarkSoakSeriesProgress(initialReport, progressPaths, "series_aborted", {
          iteration,
          status: compactSnapshot.status,
          reason: "strict_snapshot_not_ok"
        });
      }
      break;
    }
    if (index + 1 < resolvedOptions.iterations) {
      await sleep(resolvedOptions.intervalMs);
    }
  }
  const completedAt = new Date().toISOString();
  const report = {
    startedAt,
    completedAt,
    strict: Boolean(resolvedOptions.strict),
    execute: Boolean(resolvedOptions.execute),
    profile: resolvedOptions.profile,
    batches: resolvedOptions.batches,
    batchSize: resolvedOptions.batchSize,
    concurrency: resolvedOptions.concurrency,
    namespace: resolvedOptions.namespace,
    organizationId: resolvedOptions.organizationId,
    spaceId: resolvedOptions.spaceId,
    minOperationsPerSecond: resolvedOptions.minOperationsPerSecond,
    minTotalOperations: resolvedOptions.minTotalOperations,
    minSeriesTotalOperations: resolvedOptions.minSeriesTotalOperations,
    minWorkerCount: resolvedOptions.minWorkerCount,
    iterations: resolvedOptions.iterations,
    intervalMs: resolvedOptions.intervalMs,
    abortedAtIteration,
    writeArtifacts: Boolean(resolvedOptions.writeArtifacts),
    outputDir: resolvedOptions.outputDir,
    options: resolvedOptions,
    snapshotCommandPlan,
    snapshots,
    summary: summarizeBenchmarkSoakSeries(snapshots, resolvedOptions)
  };
  if (progressPaths) {
    await appendBenchmarkSoakSeriesProgress(report, progressPaths, "series_completed", {
      status: report.summary.status,
      iterations: report.summary.iterations,
      abortedAtIteration,
      criticalSnapshots: report.summary.criticalSnapshots,
      attentionSnapshots: report.summary.attentionSnapshots,
      totalOperations: report.summary.totalOperations
    });
  }
  if (!resolvedOptions.writeArtifacts) return report;
  return await writeBenchmarkSoakSeriesArtifacts(report, {
    outputDir: resolvedOptions.outputDir
  });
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
  const options = parseBenchmarkSoakArgs(args);
  const result = options.iterations > 1
    ? await runBenchmarkSoakSeries(options)
    : await runBenchmarkSoak(options);
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    strict: options.strict,
    ...result
  }, null, 2));
  if (options.strict && result.summary.status !== "ok") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
