import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outputDir = options.outputDir ?? await mkdtemp(join(tmpdir(), "foundry-source-mirror-external-preflight-gate-"));
  const preflightRuns = [];

  for (let index = 0; index < options.repeatCount; index += 1) {
    const preflight = await runCommand(process.execPath, [
      "tools/storage/check_storage_source_mirror_external_preflight.mjs",
      "--output-dir", outputDir
    ]);
    preflightRuns.push(preflight);
    if (preflight.exitCode !== 0) {
      emit({
        ok: false,
        kind: "storage_source_mirror_external_preflight_gate",
        phase: "preflight",
        repeatCount: options.repeatCount,
        failedRun: index + 1,
        outputDir,
        exitCode: preflight.exitCode,
        stdout: preflight.stdout,
        stderr: preflight.stderr
      });
      process.exitCode = preflight.exitCode || 1;
      return;
    }
  }

  const status = await runCommand(process.execPath, [
    "tools/storage/check_storage_source_mirror_external_preflight_status.mjs",
    "--output-dir", outputDir,
    "--strict",
    "--require-artifact-index",
    "--min-index-rows", String(options.repeatCount),
    "--min-distinct-index-report-paths", String(options.repeatCount),
    "--min-project-count", String(options.minProjectCount),
    ...(options.requireReady ? ["--require-ready"] : [])
  ]);
  const statusJson = parseJson(status.stdout);
  const parsedPreflightRuns = preflightRuns.map((preflight) => parseJson(preflight.stdout));
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(parsedPreflightRuns, statusJson, options.repeatCount);
  const repeatReadiness = buildRepeatReadinessEvidence(parsedPreflightRuns, options);
  const result = {
    ok: status.exitCode === 0 && statusJson?.ok === true && appendVerified && repeatReadiness.ok,
    kind: "storage_source_mirror_external_preflight_gate",
    repeatCount: options.repeatCount,
    outputDir,
    preflight: parsedPreflightRuns.at(-1),
    ...(options.repeatCount > 1 ? { preflightRuns: parsedPreflightRuns } : {}),
    repeatArtifacts,
    repeatReadiness,
    status: statusJson,
    ...(status.exitCode === 0 && appendVerified && repeatReadiness.ok ? {} : {
      phase: failurePhase(status.exitCode, appendVerified, repeatReadiness),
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

function failurePhase(statusExitCode, appendVerified, repeatReadiness) {
  if (statusExitCode !== 0) return "status";
  if (!appendVerified) return "artifact_append";
  if (!repeatReadiness.ok) return "repeat-readiness";
  return "unknown";
}

function parseArgs(args) {
  return {
    failOnWarnings: args.includes("--fail-on-warnings"),
    minProjectCount: nonNegativeIntegerArg(args, "--min-project-count", 0),
    outputDir: stringArg(args, "--output-dir"),
    repeatCount: positiveIntegerArg(args, "--repeat-count", 1),
    requireReady: args.includes("--require-ready")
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

export function buildRepeatArtifactEvidence(preflightRuns, statusJson, repeatCount) {
  const artifactSummary = statusJson?.summary?.artifacts ?? {};
  const reportPaths = preflightRuns
    .map((preflight) => preflight?.artifacts?.reportPath)
    .filter((value) => typeof value === "string");
  const distinctReportPaths = new Set(reportPaths).size;
  const latestPreflightReportPath = reportPaths.at(-1) ?? "";
  const repeatArtifacts = {
    reportPaths,
    distinctReportPaths,
    latestPreflightReportPath,
    latestStatusReportPath: artifactSummary.reportPath ?? "",
    latestPreflightReportMatched: latestPreflightReportPath === artifactSummary.reportPath,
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
      repeatArtifacts.latestPreflightReportMatched
  };
}

export function buildRepeatReadinessEvidence(preflightRuns, options) {
  const findings = [];
  const runs = preflightRuns.map((preflight, index) => {
    const runIndex = index + 1;
    const source = objectField(preflight?.source);
    const findingCodes = codeList(preflight?.findings);
    const warningCodes = codeList(preflight?.warnings);
    const ok = preflight?.ok === true;
    const credentialsMode = stringField(source.credentialsMode);
    const projectCount = numberField(source.projectCount);
    if (options.requireReady && !ok) {
      findings.push(finding("repeat_source_not_ready", `run ${runIndex} source preflight was not ready`));
    }
    if (options.requireReady && credentialsMode !== "explicit") {
      findings.push(finding("repeat_credentials_not_verified", `run ${runIndex} credentialsMode is ${credentialsMode || "missing"}`));
    }
    if (projectCount < options.minProjectCount) {
      findings.push(finding("repeat_project_scope_not_verified", `run ${runIndex} projectCount ${projectCount} is below ${options.minProjectCount}`));
    }
    if (options.failOnWarnings && warningCodes.length) {
      findings.push(finding("repeat_warnings_not_verified", `run ${runIndex} warnings are present: ${warningCodes.join(",")}`));
    }
    return {
      runIndex,
      ok,
      baseUrlConfigured: source.baseUrlConfigured === true,
      credentialsMode,
      projectCount,
      findingCodes,
      warningCodes
    };
  });
  return {
    ok: findings.length === 0,
    repeatCount: options.repeatCount,
    runCount: runs.length,
    readyRuns: runs.filter((run) => run.ok).length,
    notReadyRuns: runs.filter((run) => !run.ok).length,
    warningRuns: runs.filter((run) => run.warningCodes.length > 0).length,
    runs,
    findings
  };
}

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => stringField(objectField(entry).code)).filter(Boolean)
    : [];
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
