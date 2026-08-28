import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-source-mirror-replay-server";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "server-latest.json");
  const report = JSON.parse(await readFile(latestPath, "utf8"));
  const findings = [];

  verifyReport(report, options, findings);
  const artifactSummary = options.requireArtifactIndex
    ? await verifyArtifacts(options.outputDir, report, latestPath, options, findings)
    : {
      distinctIndexReportPaths: 0,
      indexRows: 0,
      latestIndexReportPath: ""
    };

  const result = {
    ok: findings.length === 0,
    kind: "storage_source_mirror_replay_server_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      server: {
        route: stringField(objectField(report.server).route),
        authenticatedAdminSchedulerStatus: objectField(report.server).authenticatedAdminSchedulerStatus === true
      },
      lifecycle: {
        projectionStarted: objectField(report.lifecycle).projectionStarted === true,
        materializationWorkerStarted: objectField(report.lifecycle).materializationWorkerStarted === true,
        agentJobStarted: objectField(report.lifecycle).agentJobStarted === true,
        simulationPendingRecoveryStarted: objectField(report.lifecycle).simulationPendingRecoveryStarted === true
      },
      liveWindow: {
        startedAt: stringField(objectField(report.liveWindow).startedAt),
        finishedAt: stringField(objectField(report.liveWindow).finishedAt),
        durationMs: numberField(objectField(report.liveWindow).durationMs),
        timestampDeltaMs: liveWindowDeltaMs(objectField(report.liveWindow)),
        requiredTicks: numberField(objectField(report.liveWindow).requiredTicks),
        minLiveDurationMs: numberField(objectField(report.liveWindow).minLiveDurationMs)
      },
      firstReplayTick: {
        calls: numberField(objectField(report.firstReplayTick).calls),
        checkpointReady: numberField(objectField(report.firstReplayTick).checkpointReady),
        replayRequired: numberField(objectField(report.firstReplayTick).replayRequired),
        mirroredRowsActive: numberField(objectField(report.firstReplayTick).mirroredRowsActive),
        governedDatasetKernelReadStatus: stringField(objectField(report.firstReplayTick).governedDatasetKernelReadStatus)
      },
      connector: {
        calls: numberField(objectField(report.connector).calls),
        dryRun: objectField(report.connector).dryRun === true,
        objectRefs: Array.isArray(objectField(report.connector).objectRefs) ? objectField(report.connector).objectRefs : []
      },
      scheduler: {
        ticks: numberField(objectField(report.scheduler).ticks),
        failures: numberField(objectField(report.scheduler).failures),
        startedAfterStop: objectField(report.scheduler).startedAfterStop === true
      },
      artifacts: {
        verified: options.requireArtifactIndex && !findings.some((entry) => entry.code === "artifact_index_not_verified"),
        outputDir: stringField(objectField(report.artifacts).outputDir),
        reportPath: stringField(objectField(report.artifacts).reportPath),
        latestPath,
        indexPath: stringField(objectField(report.artifacts).indexPath),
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

function verifyReport(report, options, findings) {
  if (report.ok !== true) {
    findings.push(finding("report_not_ok", "source mirror replay server report ok field is not true"));
  }
  if (report.kind !== "storage_source_mirror_replay_server_harness") {
    findings.push(finding("report_kind_not_verified", "source mirror replay server report has the wrong kind"));
  }
  verifyServer(report.server, findings);
  verifyLifecycle(report.lifecycle, findings);
  verifyLiveWindow(report.liveWindow, options, findings);
  verifySchedulerAfterStart(report.schedulerAfterStart, findings);
  verifyFirstReplayTick(report.firstReplayTick, options, findings);
  verifyIdleTick("firstIdleTick", report.firstIdleTick, findings);
  verifyIdleTick("secondIdleTick", report.secondIdleTick, findings);
  verifyIdleTick("finalIdleTick", report.finalIdleTick, findings);
  verifyConnector(report.connector, options, findings);
  verifyScheduler(report.scheduler, options, findings);
  if (options.requireFinishedWithinMs !== undefined) {
    const generatedAtMs = Date.parse(stringField(report.generatedAt));
    const ageMs = Number.isFinite(generatedAtMs) ? Math.max(0, Date.now() - generatedAtMs) : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(generatedAtMs) || ageMs > options.requireFinishedWithinMs) {
      findings.push(finding("stale_report", `source mirror replay report ageMs ${ageMs} exceeds ${options.requireFinishedWithinMs}`));
    }
  }
}

function verifyLiveWindow(liveWindow, options, findings) {
  const value = objectField(liveWindow);
  const durationMs = numberField(value.durationMs);
  const timestampDeltaMs = liveWindowDeltaMs(value);
  if (
    durationMs < options.minLiveDurationMs ||
    timestampDeltaMs < options.minLiveDurationMs ||
    numberField(value.requiredTicks) < options.requiredTicks
  ) {
    findings.push(finding("live_window_not_verified", "source mirror replay live window did not meet duration/tick requirements"));
  }
  if (durationMs !== timestampDeltaMs) {
    findings.push(finding("live_window_not_verified", "source mirror replay liveWindow durationMs does not match startedAt/finishedAt delta"));
  }
}

function verifyServer(server, findings) {
  const value = objectField(server);
  const baseUrl = stringField(value.baseUrl);
  if (
    value.route !== "/api/runtime/projections/scheduler" ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl) ||
    value.fastifyApp !== true ||
    value.routeRegistry !== true ||
    value.authenticatedAdminSchedulerStatus !== true
  ) {
    findings.push(finding("server_route_not_verified", "source mirror replay server route evidence is incomplete"));
  }
}

function verifyLifecycle(lifecycle, findings) {
  const value = objectField(lifecycle);
  if (
    value.projectionStarted !== true ||
    value.materializationWorkerStarted !== false ||
    value.agentJobStarted !== false ||
    value.simulationPendingRecoveryStarted !== false
  ) {
    findings.push(finding("scheduler_lifecycle_not_verified", "source mirror replay server lifecycle did not prove projection-only startup"));
  }
}

function verifySchedulerAfterStart(summary, findings) {
  const scheduler = objectField(objectField(summary).scheduler);
  if (
    scheduler.started !== true ||
    numberField(scheduler.ticks) !== 0 ||
    numberField(scheduler.skippedTicks) !== 0 ||
    numberField(scheduler.failures) !== 0
  ) {
    findings.push(finding("scheduler_after_start_not_verified", "schedulerAfterStart did not prove clean scheduler startup state"));
  }
}

function verifyFirstReplayTick(firstReplayTick, options, findings) {
  const value = objectField(firstReplayTick);
  const scheduler = objectField(value.scheduler);
  if (
    numberField(scheduler.ticks) < 1 ||
    numberField(scheduler.failures) !== 0 ||
    numberField(value.calls) !== options.requiredConnectorCalls ||
    numberField(value.checkpointReady) < 1 ||
    numberField(value.replayRequired) !== 0 ||
    stringField(value.governedDatasetKernelReadStatus) !== "ready" ||
    numberField(value.mirroredRowsActive) < 1
  ) {
    findings.push(finding("first_replay_tick_not_verified", "first replay tick did not prove checkpoint replay and readback"));
  }
}

function verifyIdleTick(label, tick, findings) {
  const value = objectField(tick);
  const scheduler = objectField(value.scheduler);
  if (
    numberField(scheduler.ticks) < 1 ||
    numberField(scheduler.failures) !== 0 ||
    numberField(value.calls) !== 1
  ) {
    findings.push(finding("idle_tick_not_verified", `${label} did not prove idle scheduler stability`));
  }
}

function verifyConnector(connector, options, findings) {
  const value = objectField(connector);
  const objectRefs = Array.isArray(value.objectRefs) ? value.objectRefs : [];
  if (
    numberField(value.calls) !== options.requiredConnectorCalls ||
    value.dryRun !== false ||
    !objectRefs.includes(options.requiredObjectRef)
  ) {
    findings.push(finding("connector_replay_not_verified", "connector replay call evidence is incomplete"));
  }
}

function verifyScheduler(scheduler, options, findings) {
  const value = objectField(scheduler);
  if (
    numberField(value.ticks) < options.requiredTicks ||
    numberField(value.failures) !== 0 ||
    value.startedAfterStop !== false
  ) {
    findings.push(finding("scheduler_final_state_not_verified", "scheduler final state did not prove clean stop"));
  }
}

async function verifyArtifacts(outputDir, report, latestPath, options, findings) {
  const artifacts = objectField(report.artifacts);
  const reportPath = stringField(artifacts.reportPath);
  const indexPath = stringField(artifacts.indexPath);
  const summary = {
    distinctIndexReportPaths: 0,
    indexRows: 0,
    latestIndexReportPath: ""
  };
  const resolvedOutputDir = resolve(outputDir);
  if (
    resolve(stringField(artifacts.outputDir)) !== resolvedOutputDir ||
    resolve(stringField(artifacts.latestPath)) !== resolve(latestPath) ||
    resolve(indexPath) !== resolve(join(outputDir, "server-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-source-mirror-replay-server-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "source mirror replay artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped source mirror replay report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "source mirror replay server index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped report summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== true ||
    numberField(latestRow.durationMs) < options.minLiveDurationMs ||
    numberField(latestRow.connectorCalls) !== options.requiredConnectorCalls ||
    numberField(latestRow.firstReplayCheckpointReady) < 1 ||
    numberField(latestRow.firstReplayReplayRequired) !== 0 ||
    numberField(latestRow.schedulerTicks) < options.requiredTicks ||
    numberField(latestRow.schedulerFailures) !== 0
  ) {
    findings.push(finding("artifact_index_not_verified", "latest source mirror replay index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `source mirror replay index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `source mirror replay distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  return {
    ok: report.ok === true,
    kind: report.kind,
    connectorCalls: numberField(objectField(report.connector).calls),
    durationMs: numberField(objectField(report.liveWindow).durationMs),
    firstReplayCheckpointReady: numberField(objectField(report.firstReplayTick).checkpointReady),
    firstReplayReplayRequired: numberField(objectField(report.firstReplayTick).replayRequired),
    firstReplaySchedulerTicks: numberField(objectField(objectField(report.firstReplayTick).scheduler).ticks),
    schedulerTicks: numberField(objectField(report.scheduler).ticks),
    schedulerFailures: numberField(objectField(report.scheduler).failures)
  };
}

async function readJsonIfExists(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

async function readJsonlIfExists(path) {
  try {
    return (await readFile(path, "utf8"))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return undefined;
  }
}

function parseArgs(args) {
  return {
    minLiveDurationMs: nonNegativeIntegerArg(args, "--min-live-duration-ms", 0),
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_SOURCE_MIRROR_REPLAY_SERVER_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireFinishedWithinMs: optionalNonNegativeIntegerArg(args, "--require-finished-within-ms"),
    requiredConnectorCalls: nonNegativeIntegerArg(args, "--require-connector-calls-exact", 1),
    requiredObjectRef: stringArg(args, "--require-object-ref", "entityset:ProdMgmt/Parts"),
    requiredTicks: nonNegativeIntegerArg(args, "--required-ticks", 4),
    strict: args.includes("--strict")
  };
}

function stringArg(args, name, fallback = undefined) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1]?.trim();
  if (!value) throw new Error(`${name} requires a value`);
  return value;
}

function nonNegativeIntegerArg(args, name, fallback) {
  const value = Number(stringArg(args, name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer`);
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

function stringField(value) {
  return typeof value === "string" ? value : "";
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function liveWindowDeltaMs(liveWindow) {
  const startedAtMs = Date.parse(stringField(liveWindow.startedAt));
  const finishedAtMs = Date.parse(stringField(liveWindow.finishedAt));
  return Number.isFinite(startedAtMs) && Number.isFinite(finishedAtMs) ? finishedAtMs - startedAtMs : 0;
}

function finding(code, message) {
  return { code, message };
}

function isPathInside(parent, child) {
  const resolvedParent = resolve(parent);
  const resolvedChild = resolve(child);
  const childRelativePath = relative(resolvedParent, resolvedChild);
  return childRelativePath === "" || (!childRelativePath.startsWith("..") && !isAbsolute(childRelativePath));
}

export const testInternals = {
  coreContract,
  parseArgs
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
