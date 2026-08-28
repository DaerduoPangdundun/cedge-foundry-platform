import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS,
  requiredQuickCheckArgs
} from "./storage_readiness_required_checks.mjs";

const REQUIRED_QUICK_CHECK_IDS = REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS;

async function main() {
  const options = await parseArgs(process.argv.slice(2));
  const runs = [];
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();

  for (let index = 0; index < options.repeatCount; index += 1) {
    const args = quickGateArgs(options);
    const run = await runCommand(process.execPath, args);
    const json = parseJson(`${run.stdout}${run.stderr}`);
    runs.push(summarizeRun(index + 1, run, json));
    if (run.exitCode !== 0 || json?.ok !== true) {
      break;
    }
    if (index < options.repeatCount - 1 && options.intervalMs > 0) {
      await sleep(options.intervalMs);
    }
  }

  const statusArgs = quickStatusArgs(options);
  const statusRun = await runCommand(process.execPath, statusArgs);
  const statusJson = parseJson(`${statusRun.stdout}${statusRun.stderr}`);
  const finishedAtMs = Date.now();
  const finishedAt = new Date(finishedAtMs).toISOString();
  const durationMs = finishedAtMs - startedAtMs;
  const findings = repeatFindings({ options, runs, statusRun, statusJson, durationMs });
  const result = {
    ok: findings.length === 0,
    kind: "storage_readiness_quick_repeat_gate",
    generatedAt: new Date().toISOString(),
    startedAt,
    finishedAt,
    durationMs,
    repeatCount: options.repeatCount,
    intervalMs: options.intervalMs,
    requireMinDurationMs: options.requireMinDurationMs,
    requiredQuickCheckIds: REQUIRED_QUICK_CHECK_IDS,
    outputDir: options.outputDir,
    strict: options.strict,
    requireReady: options.requireReady,
    runs,
    repeatArtifacts: {
      statusIndexRows: numberField(statusJson?.summary?.artifacts?.indexRows),
      statusDistinctIndexReportPaths: numberField(statusJson?.summary?.artifacts?.distinctIndexReportPaths),
      latestIndexReportPath: stringField(statusJson?.summary?.artifacts?.latestIndexReportPath),
      verified: statusJson?.summary?.artifacts?.verified === true
    },
    status: statusJson ?? {
      ok: false,
      parseError: true,
      exitCode: statusRun.exitCode
    },
    findings
  };
  result.artifacts = await writeArtifacts(result, options.outputDir);
  console.log(JSON.stringify(result, null, 2));
  if (options.strict && !result.ok) {
    process.exitCode = 1;
  }
}

function quickGateArgs(options) {
  return [
    "tools/storage/run_storage_readiness_quick_gate.mjs",
    "--output-dir", options.outputDir,
    "--external-repeat-count", String(options.externalRepeatCount),
    ...(options.skipOperatorUi ? ["--skip-operator-ui"] : []),
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictChildren ? ["--strict"] : [])
  ];
}

function quickStatusArgs(options) {
  return [
    "tools/storage/check_storage_readiness_quick_status.mjs",
    "--output-dir", options.outputDir,
    "--require-artifact-index",
    "--min-index-rows", String(options.repeatCount),
    "--min-distinct-index-report-paths", String(options.repeatCount),
    ...requiredQuickCheckArgs("--require-check"),
    ...(options.requireReady ? ["--require-ready"] : []),
    ...(options.strictChildren ? ["--strict"] : [])
  ];
}

function summarizeRun(runNumber, run, json) {
  return {
    runNumber,
    ok: run.exitCode === 0 && json?.ok === true,
    exitCode: run.exitCode,
    generatedAt: stringField(json?.generatedAt),
    summary: objectField(json?.summary),
    artifactReportPath: stringField(json?.artifacts?.reportPath)
  };
}

async function writeArtifacts(result, outputDir) {
  await mkdir(outputDir, { recursive: true });
  const reportPath = join(outputDir, `storage-readiness-quick-repeat-${safeTimestamp(result.generatedAt)}.json`);
  const latestPath = join(outputDir, "quick-repeat-latest.json");
  const indexPath = join(outputDir, "quick-repeat-index.jsonl");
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
    kind: "storage_readiness_quick_repeat_index",
    generatedAt: report.generatedAt,
    reportPath: stringField(objectField(report.artifacts).reportPath),
    ok: report.ok === true,
    repeatCount: numberField(report.repeatCount),
    durationMs: numberField(report.durationMs),
    intervalMs: numberField(report.intervalMs),
    requireMinDurationMs: numberField(report.requireMinDurationMs),
    requireReady: report.requireReady === true,
    requiredQuickCheckIds: Array.isArray(report.requiredQuickCheckIds) ? report.requiredQuickCheckIds : [],
    statusIndexRows: numberField(objectField(report.repeatArtifacts).statusIndexRows),
    statusDistinctIndexReportPaths: numberField(objectField(report.repeatArtifacts).statusDistinctIndexReportPaths),
    findings: codeList(report.findings)
  };
}

async function parseArgs(args) {
  const outputDir = stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR);
  return {
    externalRepeatCount: positiveIntegerArg(args, "--external-repeat-count", 2),
    intervalMs: nonNegativeIntegerArg(args, "--interval-ms", 0),
    outputDir: outputDir || await mkdtemp(join(tmpdir(), "foundry-storage-readiness-quick-repeat-")),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 2),
    requireMinDurationMs: nonNegativeIntegerArg(args, "--require-min-duration-ms", 0),
    requireReady: args.includes("--require-ready"),
    skipOperatorUi: args.includes("--skip-operator-ui"),
    strict: args.includes("--strict"),
    strictChildren: args.includes("--strict-children")
  };
}

function repeatFindings({ options, runs, statusRun, statusJson, durationMs }) {
  const findings = [];
  if (runs.length !== options.repeatCount) {
    findings.push(finding("repeat_count_not_met", `quick readiness repeat ran ${runs.length} times, expected ${options.repeatCount}`));
  }
  if (!runs.every((run) => run.ok)) {
    findings.push(finding("quick_run_failed", "one or more quick readiness child runs failed"));
  }
  if (statusRun.exitCode !== 0 || statusJson?.ok !== true) {
    findings.push(finding("quick_status_failed", "quick readiness status verification failed"));
  }
  if (durationMs < options.requireMinDurationMs) {
    findings.push(finding("duration_below_minimum", `quick readiness repeat duration ${durationMs}ms is below ${options.requireMinDurationMs}ms`));
  }
  return findings;
}

function finding(code, message) {
  return { code, message };
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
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

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : stringField(objectField(entry).code)).filter(Boolean)
    : [];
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

function objectField(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function stringField(value) {
  return typeof value === "string" ? value : "";
}

function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export const testInternals = {
  REQUIRED_QUICK_CHECK_IDS,
  indexRow,
  parseArgs,
  quickGateArgs,
  quickStatusArgs,
  repeatFindings,
  summarizeRun
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
