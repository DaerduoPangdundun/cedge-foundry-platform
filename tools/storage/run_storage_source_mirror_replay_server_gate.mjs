import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outputDir = options.outputDir ?? await mkdtemp(join(tmpdir(), "foundry-source-mirror-replay-server-gate-"));
  const harnessRuns = [];

  for (let index = 0; index < options.repeatCount; index += 1) {
    const harness = await runCommand(process.execPath, [
      tsxCli,
      "tools/storage/run_storage_source_mirror_replay_server_harness.ts",
      "--output-dir", outputDir,
      "--min-live-duration-ms", String(options.minLiveDurationMs),
      "--required-ticks", String(options.requiredTicks)
    ]);
    harnessRuns.push(harness);
    if (harness.exitCode !== 0) {
      emit({
        ok: false,
        kind: "storage_source_mirror_replay_server_gate",
        phase: "harness",
        repeatCount: options.repeatCount,
        failedRun: index + 1,
        outputDir,
        exitCode: harness.exitCode,
        stdout: harness.stdout,
        stderr: harness.stderr
      });
      process.exitCode = harness.exitCode || 1;
      return;
    }
  }

  const status = await runCommand(process.execPath, [
    "tools/storage/check_storage_source_mirror_replay_server_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--require-finished-within-ms", String(options.requireFinishedWithinMs),
    "--require-connector-calls-exact", String(options.requiredConnectorCalls),
    "--require-object-ref", options.requiredObjectRef,
    "--required-ticks", String(options.requiredTicks),
    "--min-live-duration-ms", String(options.minLiveDurationMs),
    "--min-index-rows", String(options.repeatCount),
    "--min-distinct-index-report-paths", String(options.repeatCount)
  ]);
  const statusJson = parseJson(status.stdout);
  const parsedHarnessRuns = harnessRuns.map((harness) => parseJson(harness.stdout));
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(parsedHarnessRuns, statusJson, options.repeatCount);
  const repeatReplay = buildRepeatReplayEvidence(parsedHarnessRuns, options);
  const result = {
    ok: status.exitCode === 0 && statusJson?.ok === true && appendVerified && repeatReplay.ok,
    kind: "storage_source_mirror_replay_server_gate",
    repeatCount: options.repeatCount,
    outputDir,
    harness: parsedHarnessRuns.at(-1),
    ...(options.repeatCount > 1 ? { harnessRuns: parsedHarnessRuns } : {}),
    repeatArtifacts,
    repeatReplay,
    status: statusJson,
    ...(status.exitCode === 0 && appendVerified && repeatReplay.ok ? {} : {
      phase: failurePhase(status.exitCode, appendVerified, repeatReplay),
      statusExitCode: status.exitCode,
      statusStdout: status.stdout,
      statusStderr: status.stderr
    })
  };
  emit(result);
  if (!result.ok) {
    process.exitCode = status.exitCode || 1;
  }
}

function failurePhase(statusExitCode, appendVerified, repeatReplay) {
  if (statusExitCode !== 0) return "status";
  if (!appendVerified) return "artifact_append";
  if (!repeatReplay.ok) return "repeat-replay";
  return "unknown";
}

function parseArgs(args) {
  return {
    minLiveDurationMs: nonNegativeIntegerArg(args, "--min-live-duration-ms", 0),
    outputDir: stringArg(args, "--output-dir"),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 1),
    requireFinishedWithinMs: nonNegativeIntegerArg(args, "--require-finished-within-ms", 300_000),
    requiredConnectorCalls: positiveIntegerArg(args, "--require-connector-calls-exact", 1),
    requiredObjectRef: stringArg(args, "--require-object-ref") ?? "entityset:ProdMgmt/Parts",
    requiredTicks: positiveIntegerArg(args, "--required-ticks", 4)
  };
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (exitCode) => {
      resolve({ exitCode: exitCode ?? 1, stdout, stderr });
    });
  });
}

function parseJson(output) {
  const start = output.indexOf("{");
  if (start < 0) return undefined;
  return JSON.parse(output.slice(start));
}

function emit(value) {
  console.log(JSON.stringify(value, null, 2));
}

export function buildRepeatArtifactEvidence(harnessRuns, statusJson, repeatCount) {
  const artifactSummary = statusJson?.summary?.artifacts ?? {};
  const reportPaths = harnessRuns
    .map((harness) => harness?.artifacts?.reportPath)
    .filter((value) => typeof value === "string");
  const distinctReportPaths = new Set(reportPaths).size;
  const latestHarnessReportPath = reportPaths.at(-1) ?? "";
  const repeatArtifacts = {
    reportPaths,
    distinctReportPaths,
    latestHarnessReportPath,
    latestStatusReportPath: artifactSummary.reportPath ?? "",
    latestHarnessReportMatched: latestHarnessReportPath === artifactSummary.reportPath,
    statusIndexRows: Number(artifactSummary.indexRows ?? 0),
    statusDistinctIndexReportPaths: Number(artifactSummary.distinctIndexReportPaths ?? 0),
    statusLatestIndexReportPath: artifactSummary.latestIndexReportPath ?? ""
  };
  return {
    repeatArtifacts,
    appendVerified:
      repeatArtifacts.statusIndexRows >= repeatCount &&
      repeatArtifacts.statusDistinctIndexReportPaths >= repeatCount &&
      artifactSummary.latestIndexReportPath === artifactSummary.reportPath &&
      reportPaths.length === repeatCount &&
      distinctReportPaths === repeatCount &&
      repeatArtifacts.latestHarnessReportMatched
  };
}

export function buildRepeatReplayEvidence(harnessRuns, options) {
  const findings = [];
  const runs = harnessRuns.map((harness, index) => {
    const runIndex = index + 1;
    const server = objectField(harness?.server);
    const lifecycle = objectField(harness?.lifecycle);
    const liveWindow = objectField(harness?.liveWindow);
    const firstReplayTick = objectField(harness?.firstReplayTick);
    const finalIdleTick = objectField(harness?.finalIdleTick);
    const connector = objectField(harness?.connector);
    const scheduler = objectField(harness?.scheduler);
    const objectRefs = Array.isArray(connector.objectRefs) ? connector.objectRefs : [];
    const firstReplayCalls = numberField(firstReplayTick.calls);
    const finalIdleCalls = numberField(finalIdleTick.calls);
    const schedulerTicks = numberField(scheduler.ticks);
    const schedulerFailures = numberField(scheduler.failures);
    const durationMs = numberField(liveWindow.durationMs);
    const timestampDeltaMs = liveWindowDeltaMs(liveWindow);

    if (
      server.route !== "/api/runtime/projections/scheduler" ||
      server.authenticatedAdminSchedulerStatus !== true
    ) {
      findings.push(finding("repeat_server_route_not_verified", `run ${runIndex} server route evidence is incomplete`));
    }
    if (
      lifecycle.projectionStarted !== true ||
      lifecycle.materializationWorkerStarted !== false ||
      lifecycle.agentJobStarted !== false ||
      lifecycle.simulationPendingRecoveryStarted !== false
    ) {
      findings.push(finding("repeat_lifecycle_not_verified", `run ${runIndex} lifecycle is not projection-only`));
    }
    if (
      durationMs < options.minLiveDurationMs ||
      timestampDeltaMs < options.minLiveDurationMs ||
      numberField(liveWindow.requiredTicks) < options.requiredTicks ||
      durationMs !== timestampDeltaMs
    ) {
      findings.push(finding("repeat_live_window_not_verified", `run ${runIndex} live window evidence is incomplete`));
    }
    if (
      firstReplayCalls !== options.requiredConnectorCalls ||
      numberField(firstReplayTick.checkpointReady) < 1 ||
      numberField(firstReplayTick.replayRequired) !== 0 ||
      stringField(firstReplayTick.governedDatasetKernelReadStatus) !== "ready" ||
      numberField(firstReplayTick.mirroredRowsActive) < 1
    ) {
      findings.push(finding("repeat_first_replay_not_verified", `run ${runIndex} first replay did not prove ready checkpoint and readback`));
    }
    if (
      numberField(connector.calls) !== options.requiredConnectorCalls ||
      connector.dryRun !== false ||
      !objectRefs.includes(options.requiredObjectRef)
    ) {
      findings.push(finding("repeat_connector_not_verified", `run ${runIndex} connector evidence is incomplete`));
    }
    if (finalIdleCalls !== options.requiredConnectorCalls) {
      findings.push(finding("repeat_idle_dedup_not_verified", `run ${runIndex} final idle calls ${finalIdleCalls} does not equal ${options.requiredConnectorCalls}`));
    }
    if (
      schedulerTicks < options.requiredTicks ||
      schedulerFailures !== 0 ||
      scheduler.startedAfterStop !== false
    ) {
      findings.push(finding("repeat_scheduler_not_verified", `run ${runIndex} scheduler final state is incomplete`));
    }
    return {
      runIndex,
      route: stringField(server.route),
      durationMs,
      timestampDeltaMs,
      requiredTicks: numberField(liveWindow.requiredTicks),
      firstReplayCalls,
      finalIdleCalls,
      checkpointReady: numberField(firstReplayTick.checkpointReady),
      replayRequired: numberField(firstReplayTick.replayRequired),
      mirroredRowsActive: numberField(firstReplayTick.mirroredRowsActive),
      governedDatasetKernelReadStatus: stringField(firstReplayTick.governedDatasetKernelReadStatus),
      connector: {
        calls: numberField(connector.calls),
        dryRun: connector.dryRun === true,
        objectRefs
      },
      scheduler: {
        ticks: schedulerTicks,
        failures: schedulerFailures,
        startedAfterStop: scheduler.startedAfterStop === true
      }
    };
  });
  return {
    ok: findings.length === 0,
    repeatCount: options.repeatCount,
    runCount: runs.length,
    totalDurationMs: runs.reduce((sum, run) => sum + run.durationMs, 0),
    minDurationMs: minNumber(runs.map((run) => run.durationMs)),
    maxDurationMs: maxNumber(runs.map((run) => run.durationMs)),
    totalSchedulerTicks: runs.reduce((sum, run) => sum + run.scheduler.ticks, 0),
    totalConnectorCalls: runs.reduce((sum, run) => sum + run.connector.calls, 0),
    runs,
    findings
  };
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

function minNumber(values) {
  const numeric = values.filter((value) => Number.isFinite(value));
  return numeric.length ? Math.min(...numeric) : 0;
}

function maxNumber(values) {
  const numeric = values.filter((value) => Number.isFinite(value));
  return numeric.length ? Math.max(...numeric) : 0;
}

function finding(code, message) {
  return { code, message };
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1]?.trim();
  if (!value) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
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

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
