import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-materialization-scheduler-server";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "server-latest.json");
  const report = JSON.parse(await readFile(latestPath, "utf8"));
  const findings = [];
  const artifacts = objectField(report.artifacts);
  const liveWindow = objectField(report.liveWindow);
  const scheduler = objectField(report.scheduler);
  const runtimeRequeuedCompletedTicks = Array.isArray(report.runtimeRequeuedCompletedTicks)
    ? report.runtimeRequeuedCompletedTicks
    : [];
  const artifactVerificationRequired = options.requireArtifactIndex ||
    options.minIndexRows > 0 ||
    options.minDistinctIndexReportPaths > 0;
  let artifactSummary = {
    distinctIndexReportPaths: 0,
    indexRows: 0,
    latestIndexReportPath: ""
  };

  if (report.ok !== true) {
    findings.push(finding("report_not_ok", "server harness report ok field is not true"));
  }
  if (report.kind !== "storage_materialization_scheduler_server_harness") {
    findings.push(finding("report_kind_not_verified", "server harness report has the wrong kind"));
  }
  const liveWindowTiming = verifyLiveWindowTiming(liveWindow, findings);
  if (numberField(liveWindow.durationMs) < options.minLiveDurationMs) {
    findings.push(finding(
      "insufficient_live_duration",
      `liveWindow.durationMs ${numberField(liveWindow.durationMs)} is below ${options.minLiveDurationMs}`
    ));
  }
  if (options.requireFinishedWithinMs > 0) {
    const finishedAtMs = Date.parse(stringField(liveWindow.finishedAt));
    const ageMs = Number.isFinite(finishedAtMs) ? Math.max(0, Date.now() - finishedAtMs) : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(finishedAtMs) || ageMs > options.requireFinishedWithinMs) {
      findings.push(finding(
        "stale_report",
        `liveWindow.finishedAt is not within ${options.requireFinishedWithinMs}ms`
      ));
    }
  }
  if (numberField(scheduler.ticks) < options.requiredTicks) {
    findings.push(finding(
      "insufficient_ticks",
      `scheduler.ticks ${numberField(scheduler.ticks)} is below ${options.requiredTicks}`
    ));
  }
  if (options.requireTicksExact !== undefined && numberField(scheduler.ticks) !== options.requireTicksExact) {
    findings.push(finding(
      "ticks_not_exact",
      `scheduler.ticks ${numberField(scheduler.ticks)} does not equal ${options.requireTicksExact}`
    ));
  }
  if (numberField(scheduler.failedTicks) !== 0) {
    findings.push(finding("scheduler_failed_ticks", `scheduler.failedTicks is ${numberField(scheduler.failedTicks)}`));
  }
  if (numberField(scheduler.skippedTicks) !== 0) {
    findings.push(finding("scheduler_skipped_ticks", `scheduler.skippedTicks is ${numberField(scheduler.skippedTicks)}`));
  }
  if (scheduler.startedAfterStop !== false) {
    findings.push(finding("scheduler_stop_not_verified", "scheduler did not prove stopped state after harness stop"));
  }
  verifyServerEvidence(report.server, findings);
  if (objectField(report.runtime).schedulerFromCoreServices !== true) {
    findings.push(finding("runtime_scheduler_not_verified", "server harness did not prove scheduler came from core runtime services"));
  }
  verifyLifecycle(report.lifecycle, findings);
  verifySummaryAfterStart(report.summaryAfterStart, liveWindow, findings);
  if (numberField(liveWindow.runtimeRequeueCount) < options.minRuntimeRequeueCount) {
    findings.push(finding(
      "insufficient_runtime_requeues",
      `liveWindow.runtimeRequeueCount ${numberField(liveWindow.runtimeRequeueCount)} is below ${options.minRuntimeRequeueCount}`
    ));
  }
  if (
    options.requireRuntimeRequeueCountExact !== undefined &&
    numberField(liveWindow.runtimeRequeueCount) !== options.requireRuntimeRequeueCountExact
  ) {
    findings.push(finding(
      "runtime_requeue_count_not_exact",
      `liveWindow.runtimeRequeueCount ${numberField(liveWindow.runtimeRequeueCount)} does not equal ${options.requireRuntimeRequeueCountExact}`
    ));
  }
  if (runtimeRequeuedCompletedTicks.length < options.minRuntimeRequeueCount) {
    findings.push(finding(
      "insufficient_runtime_requeue_evidence",
      `runtimeRequeuedCompletedTicks length ${runtimeRequeuedCompletedTicks.length} is below ${options.minRuntimeRequeueCount}`
    ));
  }
  if (
    options.requireRuntimeRequeueCountExact !== undefined &&
    runtimeRequeuedCompletedTicks.length !== options.requireRuntimeRequeueCountExact
  ) {
    findings.push(finding(
      "runtime_requeue_evidence_not_exact",
      `runtimeRequeuedCompletedTicks length ${runtimeRequeuedCompletedTicks.length} does not equal ${options.requireRuntimeRequeueCountExact}`
    ));
  }
  const expectedCompletedTicks = Math.max(1, numberField(liveWindow.runtimeRequeueCount) + 1);
  if (numberField(scheduler.completedTicks) < expectedCompletedTicks) {
    findings.push(finding(
      "completed_ticks_not_verified",
      `scheduler.completedTicks ${numberField(scheduler.completedTicks)} is below expected ${expectedCompletedTicks}`
    ));
  }
  if (
    options.requireCompletedTicksExact !== undefined &&
    numberField(scheduler.completedTicks) !== options.requireCompletedTicksExact
  ) {
    findings.push(finding(
      "completed_ticks_not_exact",
      `scheduler.completedTicks ${numberField(scheduler.completedTicks)} does not equal ${options.requireCompletedTicksExact}`
    ));
  }
  if (
    options.requireEmptyTicksExact !== undefined &&
    numberField(scheduler.emptyTicks) !== options.requireEmptyTicksExact
  ) {
    findings.push(finding(
      "empty_ticks_not_exact",
      `scheduler.emptyTicks ${numberField(scheduler.emptyTicks)} does not equal ${options.requireEmptyTicksExact}`
    ));
  }
  verifyTickEvidence(report, scheduler, runtimeRequeuedCompletedTicks, findings);
  if (artifactVerificationRequired) {
    artifactSummary = await verifyArtifacts(options.outputDir, report, latestPath, findings);
    if (artifactSummary.indexRows < options.minIndexRows) {
      findings.push(finding(
        "artifact_index_not_verified",
        `server index rows ${artifactSummary.indexRows} is below ${options.minIndexRows}`
      ));
    }
    if (artifactSummary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
      findings.push(finding(
        "artifact_index_not_verified",
        `server index distinct reportPaths ${artifactSummary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`
      ));
    }
  }

  const result = {
    ok: findings.length === 0,
    kind: "storage_materialization_scheduler_server_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      liveWindow: {
        durationMs: numberField(liveWindow.durationMs),
        minDurationMs: numberField(liveWindow.minDurationMs),
        timestampDeltaMs: liveWindowTiming.timestampDeltaMs,
        requiredTicks: numberField(liveWindow.requiredTicks),
        runtimeRequeueCount: numberField(liveWindow.runtimeRequeueCount)
      },
      scheduler: {
        ticks: numberField(scheduler.ticks),
        skippedTicks: numberField(scheduler.skippedTicks),
        completedTicks: numberField(scheduler.completedTicks),
        emptyTicks: numberField(scheduler.emptyTicks),
        failedTicks: numberField(scheduler.failedTicks),
        startedAfterStop: scheduler.startedAfterStop === true
      },
      runtimeRequeuedCompletedTicks: runtimeRequeuedCompletedTicks.length,
      artifacts: {
        verified: artifactVerificationRequired && !findings.some((entry) => entry.code === "artifact_index_not_verified"),
        outputDir: stringField(artifacts.outputDir),
        reportPath: stringField(artifacts.reportPath),
        latestPath,
        indexPath: stringField(artifacts.indexPath),
        distinctIndexReportPaths: artifactSummary.distinctIndexReportPaths,
        indexRows: artifactSummary.indexRows,
        latestIndexReportPath: artifactSummary.latestIndexReportPath
      }
    },
    findings
  };
  console.log(JSON.stringify(result, null, 2));
  if (options.strict && findings.length) {
    process.exitCode = 1;
  }
}

function verifySummaryAfterStart(summaryAfterStart, liveWindow, findings) {
  const materializationWorker = objectField(objectField(summaryAfterStart).materializationWorker);
  if (
    materializationWorker.started !== true ||
    numberField(materializationWorker.intervalMs) !== numberField(liveWindow.intervalMs) ||
    numberField(materializationWorker.ticks) !== 0 ||
    numberField(materializationWorker.skippedTicks) !== 0 ||
    numberField(materializationWorker.completedTicks) !== 0 ||
    numberField(materializationWorker.emptyTicks) !== 0 ||
    numberField(materializationWorker.failedTicks) !== 0
  ) {
    findings.push(finding("summary_after_start_not_verified", "summaryAfterStart did not prove clean scheduler startup state"));
  }
}

function verifyLifecycle(lifecycle, findings) {
  const value = objectField(lifecycle);
  if (
    value.materializationWorkerStarted !== true ||
    value.projectionStarted !== false ||
    value.agentJobStarted !== false ||
    value.simulationPendingRecoveryStarted !== false
  ) {
    findings.push(finding("scheduler_lifecycle_not_verified", "scheduler lifecycle did not prove materialization-only startup"));
  }
}

function verifyServerEvidence(server, findings) {
  const value = objectField(server);
  const baseUrl = stringField(value.baseUrl);
  if (
    value.route !== "/api/summary" ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl) ||
    value.fastifyApp !== true ||
    value.routeRegistry !== true ||
    value.authenticatedSummary !== true
  ) {
    findings.push(finding("server_summary_not_verified", "server harness did not prove authenticated local /api/summary route"));
  }
}

function verifyLiveWindowTiming(liveWindow, findings) {
  const startedAtMs = Date.parse(stringField(liveWindow.startedAt));
  const finishedAtMs = Date.parse(stringField(liveWindow.finishedAt));
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(finishedAtMs)) {
    findings.push(finding("live_window_timestamps_not_verified", "liveWindow startedAt/finishedAt are missing or invalid"));
    return { timestampDeltaMs: 0 };
  }
  const timestampDeltaMs = finishedAtMs - startedAtMs;
  if (timestampDeltaMs < 0) {
    findings.push(finding("live_window_timestamps_not_verified", "liveWindow.finishedAt is before startedAt"));
    return { timestampDeltaMs };
  }
  const durationMs = numberField(liveWindow.durationMs);
  if (Math.abs(timestampDeltaMs - durationMs) > 1000) {
    findings.push(finding(
      "live_window_duration_mismatch",
      `liveWindow timestamp delta ${timestampDeltaMs}ms does not match durationMs ${durationMs}`
    ));
  }
  return { timestampDeltaMs };
}

function verifyTickEvidence(report, scheduler, runtimeRequeuedCompletedTicks, findings) {
  const completedTick = objectField(report.completedTick);
  const completedWorker = objectField(completedTick.materializationWorker);
  if (
    stringField(completedTick.jobId) !== cleanupJobId("initial") ||
    completedTick.jobStatus !== "succeeded" ||
    numberField(completedWorker.completedTicks) < 1 ||
    numberField(completedWorker.skippedTicks) !== 0 ||
    numberField(completedWorker.failedTicks) !== 0 ||
    completedWorker.lastWorkerStatus !== "completed" ||
    !hasCleanupDiagnostics(completedTick.diagnostics, stringField(completedTick.jobId))
  ) {
    findings.push(finding("completed_tick_not_verified", "completedTick does not prove a successful completed worker tick"));
  }

  const emptyTick = objectField(report.emptyTick);
  const emptyWorker = objectField(emptyTick.materializationWorker);
  if (
    numberField(emptyWorker.emptyTicks) < 1 ||
    numberField(emptyWorker.skippedTicks) !== 0 ||
    numberField(emptyWorker.failedTicks) !== 0 ||
    emptyWorker.lastWorkerStatus !== "empty"
  ) {
    findings.push(finding("empty_tick_not_verified", "emptyTick does not prove an empty worker tick"));
  }

  runtimeRequeuedCompletedTicks.forEach((tick, index) => {
    const tickObject = objectField(tick);
    const worker = objectField(tickObject.materializationWorker);
    const expectedCompletedTicks = index + 2;
    const expectedJobId = cleanupJobId(`runtime-requeued-${index + 1}`);
    if (
      stringField(tickObject.jobId) !== expectedJobId ||
      tickObject.jobStatus !== "succeeded" ||
      numberField(worker.completedTicks) < expectedCompletedTicks ||
      numberField(worker.skippedTicks) !== 0 ||
      numberField(worker.failedTicks) !== 0 ||
      worker.lastWorkerStatus !== "completed" ||
      !hasCleanupDiagnostics(tickObject.diagnostics, stringField(tickObject.jobId))
    ) {
      findings.push(finding(
        "runtime_requeue_tick_not_verified",
        `runtimeRequeuedCompletedTicks[${index}] does not prove a successful runtime requeue tick`
      ));
    }
  });
  if (
    runtimeRequeuedCompletedTicks.length > 0 &&
    !sameJson(objectField(report.runtimeRequeuedCompletedTick), runtimeRequeuedCompletedTicks[0])
  ) {
    findings.push(finding("runtime_requeue_tick_not_verified", "runtimeRequeuedCompletedTick does not match the first runtime requeue tick"));
  }

  const finalIdleTick = objectField(report.finalIdleTick);
  const finalIdleWorker = objectField(finalIdleTick.materializationWorker);
  if (
    numberField(finalIdleWorker.ticks) !== numberField(scheduler.ticks) ||
    numberField(finalIdleWorker.skippedTicks) !== numberField(scheduler.skippedTicks) ||
    numberField(finalIdleWorker.completedTicks) !== numberField(scheduler.completedTicks) ||
    numberField(finalIdleWorker.emptyTicks) !== numberField(scheduler.emptyTicks) ||
    numberField(finalIdleWorker.failedTicks) !== 0 ||
    finalIdleWorker.lastWorkerStatus !== "empty"
  ) {
    findings.push(finding("final_idle_tick_not_verified", "finalIdleTick does not match final scheduler summary"));
  }
}

function cleanupJobId(suffix) {
  return `storage-materialization-server-project-resource-blob-cleanup-${suffix}`;
}

function hasCleanupDiagnostics(value, jobId) {
  if (!Array.isArray(value)) return false;
  const diagnostics = new Set(value.filter((entry) => typeof entry === "string"));
  const suffix = jobId.replace(/^storage-materialization-server-project-resource-blob-cleanup-/, "");
  if (!suffix || suffix === jobId) return false;
  return [
    `projectId=project-materialization-server-harness-${suffix}`,
    `resourceId=resource-materialization-server-harness-${suffix}`,
    "scannedBlobs=0",
    "activeManifestBlobRefs=0",
    "orphanCandidates=0",
    "deletedBlobs=0",
    "remainingBlobs=0"
  ].every((entry) => diagnostics.has(entry));
}

async function verifyArtifacts(outputDir, report, latestPath, findings) {
  const summary = {
    distinctIndexReportPaths: 0,
    indexRows: 0,
    latestIndexReportPath: ""
  };
  const artifacts = objectField(report.artifacts);
  const reportPath = typeof artifacts.reportPath === "string" ? artifacts.reportPath : "";
  const expectedIndexPath = join(outputDir, "server-index.jsonl");
  const indexPath = typeof artifacts.indexPath === "string" ? artifacts.indexPath : expectedIndexPath;
  if (artifacts.outputDir !== outputDir) {
    findings.push(finding("artifact_index_not_verified", "latest report artifacts.outputDir does not match checked outputDir"));
  }
  if (artifacts.latestPath !== latestPath) {
    findings.push(finding("artifact_index_not_verified", "latest report artifacts.latestPath does not match checked latestPath"));
  }
  if (artifacts.indexPath !== expectedIndexPath) {
    findings.push(finding("artifact_index_not_verified", "latest report artifacts.indexPath does not match checked indexPath"));
  }
  if (!reportPath) {
    findings.push(finding("artifact_index_not_verified", "latest report is missing artifacts.reportPath"));
    return summary;
  }
  if (resolve(dirname(reportPath)) !== resolve(outputDir)) {
    findings.push(finding("artifact_index_not_verified", "latest report artifacts.reportPath is outside checked outputDir"));
  }
  if (!/^storage-materialization-scheduler-server-.+\.json$/.test(basename(reportPath))) {
    findings.push(finding("artifact_index_not_verified", "latest report artifacts.reportPath does not use the expected timestamped report name"));
  }
  let timestampedReport;
  let indexRows;
  try {
    timestampedReport = JSON.parse(await readFile(reportPath, "utf8"));
  } catch (error) {
    findings.push(finding("artifact_index_not_verified", `timestamped report is missing or invalid at ${reportPath}`));
  }
  try {
    const indexText = await readFile(indexPath, "utf8");
    indexRows = indexText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (error) {
    findings.push(finding("artifact_index_not_verified", `server index is missing or invalid at ${indexPath}`));
  }
  if (indexRows) {
    summary.distinctIndexReportPaths = new Set(indexRows
      .map((row) => stringField(row?.reportPath))
      .filter(Boolean)).size;
    summary.indexRows = indexRows.length;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport || !indexRows) return summary;
  if (!sameJson(summaryContract(timestampedReport), summaryContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped report summary does not match latest report"));
  }
  if (!sameJson(artifactContract(timestampedReport), artifactContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped report artifacts do not match latest report artifacts"));
  }
  const matchingIndex = indexRows.find((row) => row?.reportPath === reportPath);
  if (!matchingIndex) {
    findings.push(finding("artifact_index_not_verified", "server index does not reference the latest reportPath"));
    return summary;
  }
  const latestIndex = indexRows.at(-1);
  if (latestIndex?.reportPath !== reportPath) {
    findings.push(finding("artifact_index_not_verified", "server index latest row does not reference the latest reportPath"));
  }
  const expectedIndex = {
    ...summaryContract(report),
    reportPath
  };
  if (!sameJson(indexContract(matchingIndex, reportPath), expectedIndex)) {
    findings.push(finding("artifact_index_not_verified", "server index row does not match latest report summary"));
  }
  return summary;
}

function summaryContract(report) {
  const liveWindow = objectField(report.liveWindow);
  const scheduler = objectField(report.scheduler);
  return {
    ok: report.ok,
    kind: report.kind,
    startedAt: stringField(liveWindow.startedAt),
    finishedAt: stringField(liveWindow.finishedAt),
    durationMs: numberField(liveWindow.durationMs),
    minDurationMs: numberField(liveWindow.minDurationMs),
    requiredTicks: numberField(liveWindow.requiredTicks),
    runtimeRequeueCount: numberField(liveWindow.runtimeRequeueCount),
    ticks: numberField(scheduler.ticks),
    skippedTicks: numberField(scheduler.skippedTicks),
    completedTicks: numberField(scheduler.completedTicks),
    emptyTicks: numberField(scheduler.emptyTicks),
    failedTicks: numberField(scheduler.failedTicks)
  };
}

function artifactContract(report) {
  const artifacts = objectField(report.artifacts);
  return {
    outputDir: stringField(artifacts.outputDir),
    reportPath: stringField(artifacts.reportPath),
    latestPath: stringField(artifacts.latestPath),
    indexPath: stringField(artifacts.indexPath)
  };
}

function indexContract(row, reportPath) {
  return {
    ok: row.ok,
    kind: row.kind,
    startedAt: stringField(row.startedAt),
    finishedAt: stringField(row.finishedAt),
    durationMs: numberField(row.durationMs),
    minDurationMs: numberField(row.minDurationMs),
    requiredTicks: numberField(row.requiredTicks),
    runtimeRequeueCount: numberField(row.runtimeRequeueCount),
    ticks: numberField(row.ticks),
    skippedTicks: numberField(row.skippedTicks),
    completedTicks: numberField(row.completedTicks),
    emptyTicks: numberField(row.emptyTicks),
    failedTicks: numberField(row.failedTicks),
    reportPath
  };
}

function parseArgs(args) {
  return {
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    minLiveDurationMs: nonNegativeIntegerArg(args, "--min-live-duration-ms", 0),
    minRuntimeRequeueCount: nonNegativeIntegerArg(args, "--min-runtime-requeue-count", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_MATERIALIZATION_SCHEDULER_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index"),
    requireCompletedTicksExact: optionalNonNegativeIntegerArg(args, "--require-completed-ticks-exact"),
    requireEmptyTicksExact: optionalNonNegativeIntegerArg(args, "--require-empty-ticks-exact"),
    requireFinishedWithinMs: nonNegativeIntegerArg(args, "--require-finished-within-ms", 0),
    requireRuntimeRequeueCountExact: optionalNonNegativeIntegerArg(args, "--require-runtime-requeue-count-exact"),
    requireTicksExact: optionalNonNegativeIntegerArg(args, "--require-ticks-exact"),
    requiredTicks: nonNegativeIntegerArg(args, "--required-ticks", 0),
    strict: args.includes("--strict")
  };
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1]?.trim();
  if (!value) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function nonNegativeIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

function optionalNonNegativeIntegerArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  return nonNegativeIntegerArg(args, name, 0);
}

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function stringField(value) {
  return typeof value === "string" ? value : "";
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function finding(code, message) {
  return { code, message };
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
