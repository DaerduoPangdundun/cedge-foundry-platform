import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS,
  requiredQuickCheckArgs
} from "./storage_readiness_required_checks.mjs";

const REQUIRED_CHILD_QUICK_CHECK_IDS = REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS;

async function main() {
  const options = await parseArgs(process.argv.slice(2));
  const repeatRun = await runCommand(process.execPath, repeatArgs(options));
  const repeat = parseJson(`${repeatRun.stdout}${repeatRun.stderr}`);
  const statusRun = await runCommand(process.execPath, statusArgs(options));
  const status = parseJson(`${statusRun.stdout}${statusRun.stderr}`);
  const findings = monitorFindings({ repeatRun, repeat, statusRun, status });
  const result = {
    ok: findings.length === 0,
    kind: "storage_readiness_monitor_gate",
    generatedAt: new Date().toISOString(),
    outputDir: options.outputDir,
    strict: options.strict,
    repeatCount: options.repeatCount,
    intervalMs: options.intervalMs,
    requireMinDurationMs: options.requireMinDurationMs,
    requireReady: options.requireReady,
    repeat: summarizeRepeat(repeatRun, repeat),
    status: summarizeStatus(statusRun, status),
    findings
  };
  result.artifacts = await writeArtifacts(result, options.outputDir);
  console.log(JSON.stringify(result, null, 2));
  if (options.strict && !result.ok) {
    process.exitCode = 1;
  }
}

function repeatArgs(options) {
  return [
    "tools/storage/run_storage_readiness_quick_repeat_gate.mjs",
    "--output-dir", options.outputDir,
    "--repeat-count", String(options.repeatCount),
    "--external-repeat-count", String(options.externalRepeatCount),
    "--interval-ms", String(options.intervalMs),
    "--require-min-duration-ms", String(options.requireMinDurationMs),
    ...(options.skipOperatorUi ? ["--skip-operator-ui"] : []),
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictRepeat ? ["--strict"] : []),
    ...(options.strictChildren ? ["--strict-children"] : [])
  ];
}

function statusArgs(options) {
  return [
    "tools/storage/check_storage_readiness_quick_repeat_status.mjs",
    "--output-dir", options.outputDir,
    "--require-artifact-index",
    "--min-index-rows", String(options.minRepeatIndexRows),
    "--min-distinct-index-report-paths", String(options.minRepeatDistinctIndexReportPaths),
    "--require-child-quick-artifacts",
    "--min-child-quick-index-rows", String(options.repeatCount),
    "--min-child-quick-distinct-index-report-paths", String(options.repeatCount),
    ...requiredQuickCheckArgs(),
    "--require-min-duration-ms", String(options.requireMinDurationMs),
    "--require-no-findings",
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictStatus ? ["--strict"] : [])
  ];
}

function monitorFindings({ repeatRun, repeat, statusRun, status }) {
  const findings = [];
  if (repeatRun.exitCode !== 0 || repeat?.ok !== true) {
    findings.push(finding("repeat_gate_failed", "storage readiness repeat gate did not complete successfully"));
  }
  if (statusRun.exitCode !== 0 || status?.ok !== true) {
    findings.push(finding("repeat_status_failed", "storage readiness repeat status did not verify successfully"));
  }
  return findings;
}

function summarizeRepeat(run, repeat) {
  return {
    ok: run.exitCode === 0 && repeat?.ok === true,
    exitCode: run.exitCode,
    durationMs: numberField(repeat?.durationMs),
    repeatCount: numberField(repeat?.repeatCount),
    requiredQuickCheckIds: requiredQuickCheckIds(repeat),
    findings: codeList(repeat?.findings),
    artifacts: {
      reportPath: stringField(repeat?.artifacts?.reportPath),
      latestPath: stringField(repeat?.artifacts?.latestPath),
      indexPath: stringField(repeat?.artifacts?.indexPath)
    },
    childQuickArtifacts: {
      verified: repeat?.repeatArtifacts?.verified === true,
      statusIndexRows: numberField(repeat?.repeatArtifacts?.statusIndexRows),
      statusDistinctIndexReportPaths: numberField(repeat?.repeatArtifacts?.statusDistinctIndexReportPaths)
    },
    childQuickRequiredCheckIds: requiredQuickCheckIds(repeat?.status?.summary?.quick),
    childQuickRequiredCheckCoverage: requiredCheckCoverage(repeat?.status?.summary?.quick),
    childQuickChecks: childQuickChecks(repeat?.status?.summary?.checks)
  };
}

function summarizeStatus(run, status) {
  return {
    ok: run.exitCode === 0 && status?.ok === true,
    exitCode: run.exitCode,
    findings: codeList(status?.findings),
    artifacts: {
      verified: status?.summary?.artifacts?.verified === true,
      indexRows: numberField(status?.summary?.artifacts?.indexRows),
      distinctIndexReportPaths: numberField(status?.summary?.artifacts?.distinctIndexReportPaths)
    },
    childQuickArtifacts: {
      verified: status?.summary?.childQuickArtifacts?.verified === true,
      statusIndexRows: numberField(status?.summary?.childQuickArtifacts?.statusIndexRows),
      statusDistinctIndexReportPaths: numberField(status?.summary?.childQuickArtifacts?.statusDistinctIndexReportPaths)
    },
    repeat: {
      requiredQuickCheckIds: requiredQuickCheckIds(status?.summary?.repeat),
      childQuickRequiredCheckIds: requiredQuickCheckIds(status?.summary, "childQuickRequiredCheckIds"),
      childQuickRequiredCheckCoverage: requiredCheckCoverage(status?.summary, "childQuickRequiredCheckCoverage")
    },
    childQuickChecks: childQuickChecks(status?.summary?.childQuickChecks)
  };
}

async function writeArtifacts(result, outputDir) {
  await mkdir(outputDir, { recursive: true });
  const reportPath = join(outputDir, `storage-readiness-monitor-${safeTimestamp(result.generatedAt)}.json`);
  const latestPath = join(outputDir, "monitor-latest.json");
  const indexPath = join(outputDir, "monitor-index.jsonl");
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
    kind: "storage_readiness_monitor_index",
    generatedAt: report.generatedAt,
    reportPath: stringField(report.artifacts?.reportPath),
    ok: report.ok === true,
    repeatCount: numberField(report.repeatCount),
    intervalMs: numberField(report.intervalMs),
    requireMinDurationMs: numberField(report.requireMinDurationMs),
    requireReady: report.requireReady === true,
    repeatDurationMs: numberField(report.repeat?.durationMs),
    repeatRequiredQuickCheckIds: requiredQuickCheckIds(report.repeat),
    repeatChildQuickRequiredCheckIds: requiredQuickCheckIds(report.repeat, "childQuickRequiredCheckIds"),
    repeatChildQuickRequiredCheckCoverage: requiredCheckCoverage(report.repeat, "childQuickRequiredCheckCoverage"),
    repeatChildQuickIndexRows: numberField(report.repeat?.childQuickArtifacts?.statusIndexRows),
    repeatChildQuickDistinctIndexReportPaths: numberField(report.repeat?.childQuickArtifacts?.statusDistinctIndexReportPaths),
    statusArtifactIndexRows: numberField(report.status?.artifacts?.indexRows),
    statusArtifactDistinctIndexReportPaths: numberField(report.status?.artifacts?.distinctIndexReportPaths),
    statusRequiredQuickCheckIds: requiredQuickCheckIds(report.status?.repeat),
    statusChildQuickRequiredCheckIds: requiredQuickCheckIds(report.status?.repeat, "childQuickRequiredCheckIds"),
    statusChildQuickRequiredCheckCoverage: requiredCheckCoverage(report.status?.repeat, "childQuickRequiredCheckCoverage"),
    findings: codeList(report.findings)
  };
}

async function parseArgs(args) {
  const outputDir = stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR);
  const repeatCount = positiveIntegerArg(args, "--repeat-count", 2);
  return {
    externalRepeatCount: positiveIntegerArg(args, "--external-repeat-count", 2),
    intervalMs: nonNegativeIntegerArg(args, "--interval-ms", 0),
    minRepeatDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-repeat-distinct-index-report-paths", 1),
    minRepeatIndexRows: nonNegativeIntegerArg(args, "--min-repeat-index-rows", 1),
    outputDir: outputDir || await mkdtemp(join(tmpdir(), "foundry-storage-readiness-monitor-")),
    repeatCount,
    requireMinDurationMs: nonNegativeIntegerArg(args, "--require-min-duration-ms", 0),
    requireReady: args.includes("--require-ready"),
    skipOperatorUi: args.includes("--skip-operator-ui"),
    strict: args.includes("--strict"),
    strictChildren: args.includes("--strict-children"),
    strictRepeat: !args.includes("--no-strict-repeat"),
    strictStatus: !args.includes("--no-strict-status")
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

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : stringField(entry?.code)).filter(Boolean)
    : [];
}

function requiredQuickCheckIds(value, key = "requiredQuickCheckIds") {
  return Array.isArray(value?.[key])
    ? value[key].map((entry) => stringField(entry)).filter(Boolean)
    : [];
}

function requiredCheckCoverage(value, key = "requiredCheckCoverage") {
  const coverage = objectField(value?.[key]);
  return {
    required: codeList(coverage.required),
    present: codeList(coverage.present),
    missing: codeList(coverage.missing)
  };
}

function childQuickChecks(value) {
  return Array.isArray(value)
    ? value.map((check) => ({
      id: stringField(check.id),
      ok: check.ok === true,
      status: stringField(check.status),
      findings: codeList(check.findings)
    }))
    : [];
}

function stringField(value) {
  return typeof value === "string" ? value : "";
}

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function finding(code, message) {
  return { code, message };
}

export const testInternals = {
  REQUIRED_CHILD_QUICK_CHECK_IDS,
  indexRow,
  monitorFindings,
  parseArgs,
  repeatArgs,
  statusArgs,
  summarizeRepeat,
  summarizeStatus
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
