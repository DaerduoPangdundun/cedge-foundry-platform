import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outputDir = options.outputDir ?? await mkdtemp(join(tmpdir(), "foundry-materialization-server-gate-"));
  const statusArgs = [
    "tools/storage/check_storage_materialization_scheduler_server_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--require-finished-within-ms", String(options.requireFinishedWithinMs),
    "--require-runtime-requeue-count-exact", String(options.runtimeRequeueCount),
    "--require-completed-ticks-exact", String(options.runtimeRequeueCount + 1),
    "--min-distinct-index-report-paths", String(options.repeatCount),
    "--min-index-rows", String(options.repeatCount),
    "--min-live-duration-ms", String(options.minLiveDurationMs),
    "--required-ticks", String(options.requiredTicks),
    "--min-runtime-requeue-count", String(options.runtimeRequeueCount)
  ];

  const harnessRuns = [];
  for (let index = 0; index < options.repeatCount; index += 1) {
    const harnessArgs = [
      tsxCli,
      "tools/storage/run_storage_materialization_scheduler_server_harness.ts",
      "--output-dir", outputDir,
      "--min-live-duration-ms", String(options.minLiveDurationMs),
      "--required-ticks", String(options.requiredTicks),
      "--runtime-requeue-count", String(options.runtimeRequeueCount)
    ];
    const harness = await runCommand(process.execPath, harnessArgs);
    harnessRuns.push(harness);
    if (harness.exitCode !== 0) {
      emit({
        ok: false,
        kind: "storage_materialization_scheduler_server_gate",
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

  const status = await runCommand(process.execPath, statusArgs);
  const statusJson = parseJson(status.stdout);
  const parsedHarnessRuns = harnessRuns.map((harness) => parseJson(harness.stdout));
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(parsedHarnessRuns, statusJson, options.repeatCount);
  const repeatRuntime = buildRepeatRuntimeEvidence(parsedHarnessRuns, options);
  const result = {
    ok: status.exitCode === 0 && statusJson?.ok === true && appendVerified && repeatRuntime.ok,
    kind: "storage_materialization_scheduler_server_gate",
    repeatCount: options.repeatCount,
    outputDir,
    harness: parsedHarnessRuns.at(-1),
    ...(options.repeatCount > 1 ? { harnessRuns: parsedHarnessRuns } : {}),
    repeatArtifacts,
    repeatRuntime,
    status: statusJson,
    ...(status.exitCode === 0 && appendVerified && repeatRuntime.ok ? {} : {
      phase: failurePhase(status.exitCode, appendVerified, repeatRuntime),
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

function failurePhase(statusExitCode, appendVerified, repeatRuntime) {
  if (statusExitCode !== 0) return "status";
  if (!appendVerified) return "artifact_append";
  if (!repeatRuntime.ok) return "repeat-runtime";
  return "unknown";
}

function parseArgs(args) {
  return {
    minLiveDurationMs: positiveIntegerArg(args, "--min-live-duration-ms", 3000),
    outputDir: stringArg(args, "--output-dir"),
    requireFinishedWithinMs: nonNegativeIntegerArg(args, "--require-finished-within-ms", 300_000),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 1),
    requiredTicks: positiveIntegerArg(args, "--required-ticks", 4),
    runtimeRequeueCount: nonNegativeIntegerArg(args, "--runtime-requeue-count", 1)
  };
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env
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

export function buildRepeatRuntimeEvidence(harnessRuns, options) {
  const findings = [];
  const runs = harnessRuns.map((harness, index) => {
    const runIndex = index + 1;
    const liveWindow = objectField(harness?.liveWindow);
    const scheduler = objectField(harness?.scheduler);
    const runtimeRequeuedCompletedTicks = Array.isArray(harness?.runtimeRequeuedCompletedTicks)
      ? harness.runtimeRequeuedCompletedTicks
      : [];
    const durationMs = numberField(liveWindow.durationMs);
    const runtimeRequeueCount = numberField(liveWindow.runtimeRequeueCount);
    const ticks = numberField(scheduler.ticks);
    const completedTicks = numberField(scheduler.completedTicks);
    const emptyTicks = numberField(scheduler.emptyTicks);
    const failedTicks = numberField(scheduler.failedTicks);
    const skippedTicks = numberField(scheduler.skippedTicks);
    if (durationMs < options.minLiveDurationMs) {
      findings.push(finding(
        "repeat_live_duration_not_verified",
        `run ${runIndex} liveWindow.durationMs ${durationMs} is below ${options.minLiveDurationMs}`
      ));
    }
    if (ticks < options.requiredTicks) {
      findings.push(finding(
        "repeat_ticks_not_verified",
        `run ${runIndex} scheduler.ticks ${ticks} is below ${options.requiredTicks}`
      ));
    }
    if (runtimeRequeueCount !== options.runtimeRequeueCount) {
      findings.push(finding(
        "repeat_runtime_requeue_not_verified",
        `run ${runIndex} liveWindow.runtimeRequeueCount ${runtimeRequeueCount} does not equal ${options.runtimeRequeueCount}`
      ));
    }
    if (runtimeRequeuedCompletedTicks.length !== options.runtimeRequeueCount) {
      findings.push(finding(
        "repeat_runtime_requeue_evidence_not_verified",
        `run ${runIndex} runtimeRequeuedCompletedTicks length ${runtimeRequeuedCompletedTicks.length} does not equal ${options.runtimeRequeueCount}`
      ));
    }
    if (completedTicks !== options.runtimeRequeueCount + 1) {
      findings.push(finding(
        "repeat_completed_ticks_not_verified",
        `run ${runIndex} scheduler.completedTicks ${completedTicks} does not equal ${options.runtimeRequeueCount + 1}`
      ));
    }
    if (failedTicks !== 0) {
      findings.push(finding("repeat_failed_ticks_not_verified", `run ${runIndex} scheduler.failedTicks is ${failedTicks}`));
    }
    if (skippedTicks !== 0) {
      findings.push(finding("repeat_skipped_ticks_not_verified", `run ${runIndex} scheduler.skippedTicks is ${skippedTicks}`));
    }
    return {
      runIndex,
      durationMs,
      timestampDeltaMs: liveWindowDeltaMs(liveWindow),
      requiredTicks: numberField(liveWindow.requiredTicks),
      runtimeRequeueCount,
      runtimeRequeuedCompletedTicks: runtimeRequeuedCompletedTicks.length,
      scheduler: {
        ticks,
        completedTicks,
        emptyTicks,
        failedTicks,
        skippedTicks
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
    totalTicks: runs.reduce((sum, run) => sum + run.scheduler.ticks, 0),
    totalCompletedTicks: runs.reduce((sum, run) => sum + run.scheduler.completedTicks, 0),
    totalRuntimeRequeueCount: runs.reduce((sum, run) => sum + run.runtimeRequeueCount, 0),
    runs,
    findings
  };
}

function liveWindowDeltaMs(liveWindow) {
  const startedAtMs = Date.parse(String(liveWindow.startedAt ?? ""));
  const finishedAtMs = Date.parse(String(liveWindow.finishedAt ?? ""));
  return Number.isFinite(startedAtMs) && Number.isFinite(finishedAtMs) ? finishedAtMs - startedAtMs : 0;
}

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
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
