import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS } from "./storage_readiness_required_checks.mjs";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-readiness-quick";
const REQUIRED_QUICK_CHECK_IDS = REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const checks = [];

  checks.push(await runExternalSourcePreflight(options));
  if (!options.skipSourceMirrorReplayServer) {
    checks.push(await runSourceMirrorReplayServer(options));
  }
  if (!options.skipIncrementalSemantics) {
    checks.push(await runIncrementalSemantics());
  }
  checks.push(await runObjectStorePreflight(options));
  if (!options.skipMaterializationServer) {
    checks.push(await runMaterializationSchedulerServer(options));
  }
  if (!options.skipOperatorUi) {
    checks.push(await runOperatorRepairUi());
  }

  const summary = summarizeChecks(checks);
  const requiredCheckCoverage = summarizeRequiredCheckCoverage(checks, REQUIRED_QUICK_CHECK_IDS);
  const findings = requiredCheckFindings(requiredCheckCoverage);
  const result = {
    ok: findings.length === 0 && summary.failed === 0 && (!options.requireReady || summary.notReady === 0),
    kind: "storage_readiness_quick_gate",
    generatedAt: new Date().toISOString(),
    strict: options.strict,
    requireReady: options.requireReady,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    requiredCheckCoverage,
    summary,
    checks,
    findings
  };
  result.artifacts = await writeArtifacts(result, options.outputDir);
  console.log(JSON.stringify(result, null, 2));
  if (options.strict && !result.ok) {
    process.exitCode = 1;
  }
}

async function runExternalSourcePreflight(options) {
  const command = process.execPath;
  const args = [
    "tools/storage/run_storage_source_mirror_external_preflight_gate.mjs",
    "--repeat-count", String(options.externalRepeatCount),
    ...(options.requireReady ? ["--require-ready", "--min-project-count", "1", "--fail-on-warnings"] : [])
  ];
  const run = await runCommand(command, args);
  const json = parseJson(`${run.stdout}${run.stderr}`);
  const readiness = objectField(json?.repeatReadiness);
  const repeatArtifacts = objectField(json?.repeatArtifacts);
  const artifactStatusVerified = sourcePreflightArtifactVerified(repeatArtifacts, options.externalRepeatCount);
  const sourceFindings = codeList(json?.status?.summary?.findings);
  const sourceWarnings = codeList(json?.status?.summary?.warnings);
  return {
    id: "source-mirror-external-preflight",
    command: commandLine(command, args),
    ok: run.exitCode === 0 && json?.ok === true,
    status: artifactStatusVerified
      ? readinessStatus({
        ok: run.exitCode === 0 && json?.ok === true,
        notReadyCount: numberField(readiness.notReadyRuns),
        warningCount: numberField(readiness.warningRuns)
      })
      : "failed",
    exitCode: run.exitCode,
    summary: {
      artifactStatusOk: json?.status?.ok === true,
      artifactStatusVerified,
      latestPreflightReportMatched: repeatArtifacts.latestPreflightReportMatched === true,
      readyRuns: numberField(readiness.readyRuns),
      notReadyRuns: numberField(readiness.notReadyRuns),
      warningRuns: numberField(readiness.warningRuns),
      statusIndexRows: numberField(repeatArtifacts.statusIndexRows),
      statusDistinctIndexReportPaths: numberField(repeatArtifacts.statusDistinctIndexReportPaths),
      statusFindings: Array.isArray(json?.status?.findings) ? json.status.findings : []
    },
    findings: sourcePreflightFindings({
      artifactStatusVerified,
      readiness,
      sourceFindings,
      sourceWarnings
    }),
    sourceFindings,
    sourceWarnings
  };
}

function sourcePreflightFindings({ artifactStatusVerified, readiness, sourceFindings, sourceWarnings }) {
  return uniqueList([
    ...codeList(readiness.findings),
    ...sourceFindings,
    ...sourceWarnings,
    ...(!artifactStatusVerified ? ["source_preflight_artifacts_not_verified"] : [])
  ]);
}

function sourcePreflightArtifactVerified(repeatArtifacts, repeatCount) {
  const artifacts = objectField(repeatArtifacts);
  return artifacts.latestPreflightReportMatched === true &&
    numberField(artifacts.statusIndexRows) >= repeatCount &&
    numberField(artifacts.statusDistinctIndexReportPaths) >= repeatCount;
}

async function runSourceMirrorReplayServer(options) {
  const command = process.execPath;
  const outputDir = sourceMirrorReplayServerOutputDir(options.outputDir);
  const args = [
    "tools/storage/run_storage_source_mirror_replay_server_gate.mjs",
    "--output-dir", outputDir,
    "--repeat-count", String(options.sourceMirrorReplayRepeatCount),
    "--required-ticks", String(options.sourceMirrorReplayRequiredTicks),
    "--min-live-duration-ms", String(options.sourceMirrorReplayMinLiveDurationMs),
    "--require-finished-within-ms", String(options.sourceMirrorReplayRequireFinishedWithinMs)
  ];
  const run = await runCommand(command, args);
  const json = parseJson(`${run.stdout}${run.stderr}`);
  const artifactVerified = json?.repeatArtifacts?.latestHarnessReportMatched === true &&
    numberField(json?.repeatArtifacts?.statusIndexRows) >= options.sourceMirrorReplayRepeatCount &&
    numberField(json?.repeatArtifacts?.statusDistinctIndexReportPaths) >= options.sourceMirrorReplayRepeatCount &&
    json?.status?.summary?.artifacts?.verified === true;
  const replay = objectField(json?.repeatReplay);
  const replayVerified = replay.ok === true &&
    numberField(replay.runCount) === options.sourceMirrorReplayRepeatCount &&
    numberField(replay.totalConnectorCalls) >= options.sourceMirrorReplayRepeatCount &&
    numberField(replay.totalSchedulerTicks) >= options.sourceMirrorReplayRepeatCount * options.sourceMirrorReplayRequiredTicks;
  const ok = run.exitCode === 0 && json?.ok === true && artifactVerified && replayVerified;
  return {
    id: "source-mirror-replay-server",
    command: commandLine(command, args),
    ok,
    status: ok ? "ready" : "failed",
    exitCode: run.exitCode,
    summary: {
      artifactVerified,
      latestHarnessReportMatched: json?.repeatArtifacts?.latestHarnessReportMatched === true,
      repeatCount: numberField(json?.repeatCount),
      runCount: numberField(replay.runCount),
      minDurationMs: numberField(replay.minDurationMs),
      totalSchedulerTicks: numberField(replay.totalSchedulerTicks),
      totalConnectorCalls: numberField(replay.totalConnectorCalls),
      statusIndexRows: numberField(json?.repeatArtifacts?.statusIndexRows),
      statusDistinctIndexReportPaths: numberField(json?.repeatArtifacts?.statusDistinctIndexReportPaths),
      outputDir
    },
    findings: ok ? [] : sourceMirrorReplayFindings(json, artifactVerified, replayVerified)
  };
}

function sourceMirrorReplayServerOutputDir(outputDir) {
  return join(outputDir, "source-mirror-replay-server");
}

function sourceMirrorReplayFindings(json, artifactVerified, replayVerified) {
  const findings = [];
  if (json?.ok !== true) findings.push("source_mirror_replay_server_gate_failed");
  if (!artifactVerified) findings.push("source_mirror_replay_artifacts_not_verified");
  if (!replayVerified) findings.push("source_mirror_replay_runtime_not_verified");
  return [
    ...findings,
    ...codeList(json?.status?.findings),
    ...codeList(json?.repeatReplay?.findings)
  ];
}

async function runIncrementalSemantics() {
  const { command, args } = npmRunCommand("storage:incremental-readiness:test");
  const run = await runCommand(command, args);
  return {
    id: "incremental-persistence-semantics",
    command: commandLine(command, args),
    ok: run.exitCode === 0,
    status: run.exitCode === 0 ? "ready" : "failed",
    exitCode: run.exitCode,
    summary: {
      testCommand: "storage:incremental-readiness:test"
    },
    findings: run.exitCode === 0 ? [] : ["incremental_persistence_semantics_test_failed"]
  };
}

async function runObjectStorePreflight(options) {
  const command = process.execPath;
  const preflightOutputDir = objectStorePreflightOutputDir(options.outputDir);
  const args = [
    "tools/storage/run_storage_object_store_real_bucket_gate.mjs",
    "--preflight-only",
    "--output-dir", preflightOutputDir
  ];
  const run = await runCommand(command, args);
  const json = parseJson(`${run.stdout}${run.stderr}`);
  const statusArgs = objectStorePreflightStatusArgs(preflightOutputDir, options);
  const statusRun = await runCommand(command, statusArgs);
  const statusJson = parseJson(`${statusRun.stdout}${statusRun.stderr}`);
  const preflight = objectField(json?.preflight);
  const findingCodes = codeList(preflight.findings);
  const artifactStatusOk = statusRun.exitCode === 0 && statusJson?.ok === true;
  const artifactStatusVerified = statusJson?.summary?.artifacts?.verified === true;
  const statusFindingCodes = codeList(statusJson?.findings);
  const notReadyCount = findingCodes.length + statusFindingCodes.filter((code) => code !== "artifact_index_not_verified").length;
  return {
    id: "object-store-real-bucket-preflight",
    command: commandLine(command, args),
    ok: run.exitCode === 0 && json?.ok === true && artifactStatusOk,
    status: artifactStatusVerified
      ? readinessStatus({
        ok: run.exitCode === 0 && json?.ok === true,
        notReadyCount,
        warningCount: codeList(preflight.warnings).length
      })
      : "failed",
    exitCode: run.exitCode,
    summary: {
      artifactStatusFindings: Array.isArray(statusJson?.findings) ? statusJson.findings : [],
      artifactStatusOk,
      artifactStatusVerified,
      artifactStatusIndexRows: numberField(statusJson?.summary?.artifacts?.indexRows),
      artifactStatusDistinctIndexReportPaths: numberField(statusJson?.summary?.artifacts?.distinctIndexReportPaths),
      backend: stringField(preflight.backend),
      bucketConfigured: preflight.bucketConfigured === true,
      credentialsMode: stringField(preflight.credentialsMode),
      endpointConfigured: preflight.endpointConfigured === true,
      outputDir: preflightOutputDir,
      warningFailure: json?.warningFailure === true
    },
    findings: findingCodes,
    warnings: codeList(preflight.warnings)
  };
}

function objectStorePreflightOutputDir(outputDir) {
  return join(outputDir, "object-store-real-bucket-preflight");
}

function objectStorePreflightStatusArgs(outputDir, options = {}) {
  return [
    "tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs",
    "--output-dir", outputDir,
    "--require-artifact-index",
    "--min-index-rows", "1",
    "--min-distinct-index-report-paths", "1",
    ...(options.requireReady ? ["--require-ready"] : []),
    "--strict"
  ];
}

async function runMaterializationSchedulerServer(options) {
  const command = process.execPath;
  const outputDir = materializationSchedulerServerOutputDir(options.outputDir);
  const args = [
    "tools/storage/run_storage_materialization_scheduler_server_gate.mjs",
    "--output-dir", outputDir,
    "--repeat-count", String(options.materializationRepeatCount),
    "--min-live-duration-ms", String(options.materializationMinLiveDurationMs),
    "--require-finished-within-ms", String(options.materializationRequireFinishedWithinMs)
  ];
  const run = await runCommand(command, args);
  const json = parseJson(`${run.stdout}${run.stderr}`);
  const statusSummary = objectField(json?.status?.summary);
  const artifactSummary = objectField(statusSummary.artifacts);
  const runtimeSummary = objectField(json?.repeatRuntime);
  const artifactVerified = json?.repeatArtifacts?.latestHarnessReportMatched === true &&
    numberField(json?.repeatArtifacts?.statusIndexRows) >= options.materializationRepeatCount &&
    numberField(json?.repeatArtifacts?.statusDistinctIndexReportPaths) >= options.materializationRepeatCount &&
    artifactSummary.verified === true;
  const runtimeVerified = runtimeSummary.ok === true &&
    numberField(runtimeSummary.runCount) === options.materializationRepeatCount &&
    numberField(runtimeSummary.totalRuntimeRequeueCount) >= options.materializationRepeatCount;
  const ok = run.exitCode === 0 && json?.ok === true && artifactVerified && runtimeVerified;
  return {
    id: "materialization-scheduler-server",
    command: commandLine(command, args),
    ok,
    status: ok ? "ready" : "failed",
    exitCode: run.exitCode,
    summary: {
      artifactVerified,
      latestHarnessReportMatched: json?.repeatArtifacts?.latestHarnessReportMatched === true,
      repeatCount: numberField(json?.repeatCount),
      runCount: numberField(runtimeSummary.runCount),
      minDurationMs: numberField(runtimeSummary.minDurationMs),
      totalTicks: numberField(runtimeSummary.totalTicks),
      totalCompletedTicks: numberField(runtimeSummary.totalCompletedTicks),
      totalRuntimeRequeueCount: numberField(runtimeSummary.totalRuntimeRequeueCount),
      statusIndexRows: numberField(json?.repeatArtifacts?.statusIndexRows),
      statusDistinctIndexReportPaths: numberField(json?.repeatArtifacts?.statusDistinctIndexReportPaths),
      outputDir
    },
    findings: ok ? [] : materializationSchedulerFindings(json, artifactVerified, runtimeVerified)
  };
}

function materializationSchedulerServerOutputDir(outputDir) {
  return join(outputDir, "materialization-scheduler-server");
}

function materializationSchedulerFindings(json, artifactVerified, runtimeVerified) {
  const findings = [];
  if (json?.ok !== true) findings.push("materialization_scheduler_server_gate_failed");
  if (!artifactVerified) findings.push("materialization_scheduler_artifacts_not_verified");
  if (!runtimeVerified) findings.push("materialization_scheduler_runtime_not_verified");
  return [
    ...findings,
    ...codeList(json?.status?.findings),
    ...codeList(json?.repeatRuntime?.findings)
  ];
}

async function runOperatorRepairUi() {
  const { command, args } = npmRunCommand("storage:operator-repair-ui:test");
  const run = await runCommand(command, args);
  return {
    id: "operator-repair-ui",
    command: commandLine(command, args),
    ok: run.exitCode === 0,
    status: run.exitCode === 0 ? "ready" : "failed",
    exitCode: run.exitCode,
    summary: {
      testCommand: "storage:operator-repair-ui:test"
    },
    findings: run.exitCode === 0 ? [] : ["operator_repair_ui_test_failed"]
  };
}

function summarizeChecks(checks) {
  const counts = checks.reduce((acc, check) => {
    acc.total += 1;
    acc[check.status] = (acc[check.status] ?? 0) + 1;
    return acc;
  }, { total: 0, ready: 0, not_ready: 0, warning: 0, failed: 0 });
  return {
    total: counts.total,
    ready: counts.ready,
    notReady: counts.not_ready,
    warning: counts.warning,
    failed: counts.failed
  };
}

function summarizeRequiredCheckCoverage(checks, requiredCheckIds) {
  const presentCheckIds = new Set(
    checks.map((check) => stringField(check.id)).filter(Boolean)
  );
  return {
    required: requiredCheckIds,
    present: requiredCheckIds.filter((id) => presentCheckIds.has(id)),
    missing: requiredCheckIds.filter((id) => !presentCheckIds.has(id))
  };
}

function requiredCheckFindings(requiredCheckCoverage) {
  return requiredCheckCoverage.missing.map((id) => ({
    code: "required_check_missing",
    message: `storage readiness quick gate skipped required check ${id}`
  }));
}

function readinessStatus({ ok, notReadyCount, warningCount }) {
  if (ok && notReadyCount === 0 && warningCount === 0) return "ready";
  if (ok && notReadyCount === 0 && warningCount > 0) return "warning";
  if (notReadyCount > 0) return "not_ready";
  return "failed";
}

function parseArgs(args) {
  return {
    externalRepeatCount: positiveIntegerArg(args, "--external-repeat-count", 2),
    materializationMinLiveDurationMs: positiveIntegerArg(args, "--materialization-min-live-duration-ms", 1000),
    materializationRepeatCount: positiveIntegerArg(args, "--materialization-repeat-count", 1),
    materializationRequireFinishedWithinMs: positiveIntegerArg(args, "--materialization-require-finished-within-ms", 120_000),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireReady: args.includes("--require-ready"),
    skipIncrementalSemantics: args.includes("--skip-incremental-semantics"),
    skipMaterializationServer: args.includes("--skip-materialization-server"),
    skipOperatorUi: args.includes("--skip-operator-ui"),
    skipSourceMirrorReplayServer: args.includes("--skip-source-mirror-replay-server"),
    sourceMirrorReplayMinLiveDurationMs: nonNegativeIntegerArg(args, "--source-mirror-replay-min-live-duration-ms", 0),
    sourceMirrorReplayRepeatCount: positiveIntegerArg(args, "--source-mirror-replay-repeat-count", 1),
    sourceMirrorReplayRequireFinishedWithinMs: positiveIntegerArg(args, "--source-mirror-replay-require-finished-within-ms", 120_000),
    sourceMirrorReplayRequiredTicks: positiveIntegerArg(args, "--source-mirror-replay-required-ticks", 4),
    strict: args.includes("--strict")
  };
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      shell: false,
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

function commandLine(command, args) {
  return [command, ...args].join(" ");
}

function npmRunCommand(script) {
  if (process.platform === "win32") {
    return { command: "cmd.exe", args: ["/c", "npm", "run", script] };
  }
  return { command: "npm", args: ["run", script] };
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

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : stringField(objectField(entry).code)).filter(Boolean)
    : [];
}

function uniqueList(values) {
  return [...new Set(Array.isArray(values) ? values : [])];
}

async function writeArtifacts(result, outputDir) {
  await mkdir(outputDir, { recursive: true });
  const reportPath = join(outputDir, `storage-readiness-quick-${safeTimestamp(result.generatedAt)}.json`);
  const latestPath = join(outputDir, "quick-latest.json");
  const indexPath = join(outputDir, "quick-index.jsonl");
  const artifacts = {
    outputDir,
    reportPath,
    latestPath,
    indexPath
  };
  const report = {
    ...result,
    artifacts
  };
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(reportPath, serialized);
  await writeFile(latestPath, serialized);
  await writeFile(indexPath, `${JSON.stringify(indexRow(report))}\n`, { flag: "a" });
  return artifacts;
}

function indexRow(report) {
  return {
    kind: "storage_readiness_quick_index",
    generatedAt: report.generatedAt,
    reportPath: stringField(objectField(report.artifacts).reportPath),
    ok: report.ok === true,
    requireReady: report.requireReady === true,
    requiredQuickCheckIds: Array.isArray(report.requiredQuickCheckIds) ? report.requiredQuickCheckIds : [],
    requiredCheckCoverage: objectField(report.requiredCheckCoverage),
    summary: report.summary,
    findings: codeList(report.findings),
    checks: Array.isArray(report.checks)
      ? report.checks.map((check) => ({
        id: stringField(check.id),
        ok: check.ok === true,
        status: stringField(check.status),
        findings: codeList(check.findings)
      }))
      : []
  };
}

function safeTimestamp(value) {
  return value.replace(/[:.]/g, "-");
}

function stringArg(args, name, fallback = undefined) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1]?.trim();
  if (!value) throw new Error(`${name} requires a value`);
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

export const testInternals = {
  REQUIRED_QUICK_CHECK_IDS,
  indexRow,
  materializationSchedulerServerOutputDir,
  materializationSchedulerFindings,
  objectStorePreflightOutputDir,
  objectStorePreflightStatusArgs,
  parseArgs,
  readinessStatus,
  sourceMirrorReplayFindings,
  sourceMirrorReplayServerOutputDir,
  sourcePreflightFindings,
  sourcePreflightArtifactVerified,
  requiredCheckFindings,
  summarizeRequiredCheckCoverage,
  summarizeChecks
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
