import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-readiness-quick";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "quick-repeat-latest.json");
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
    kind: "storage_readiness_quick_repeat_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      repeat: {
        ok: report.ok === true,
        repeatCount: numberField(report.repeatCount),
        completedRuns: Array.isArray(report.runs) ? report.runs.length : 0,
        durationMs: numberField(report.durationMs),
        intervalMs: numberField(report.intervalMs),
        requireMinDurationMs: numberField(report.requireMinDurationMs),
        requireReady: report.requireReady === true,
        requiredQuickCheckIds: requiredQuickCheckIds(report),
        findings: codeList(report.findings)
      },
      childQuickArtifacts: {
        verified: objectField(report.repeatArtifacts).verified === true,
        statusIndexRows: numberField(objectField(report.repeatArtifacts).statusIndexRows),
        statusDistinctIndexReportPaths: numberField(objectField(report.repeatArtifacts).statusDistinctIndexReportPaths),
        latestIndexReportPath: stringField(objectField(report.repeatArtifacts).latestIndexReportPath)
      },
      childQuickRequiredCheckIds: childQuickRequiredCheckIds(report),
      childQuickRequiredCheckCoverage: childQuickRequiredCheckCoverage(report),
      childQuickChecks: childQuickChecks(report),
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
  if (report.kind !== "storage_readiness_quick_repeat_gate") {
    findings.push(finding("report_kind_not_verified", "storage readiness quick repeat report has the wrong kind"));
  }
  const runs = Array.isArray(report.runs) ? report.runs : [];
  if (runs.length !== numberField(report.repeatCount)) {
    findings.push(finding("repeat_count_not_verified", `quick repeat completed runs ${runs.length} does not match repeatCount ${numberField(report.repeatCount)}`));
  }
  if (!runs.every((run) => run.ok === true)) {
    findings.push(finding("quick_run_not_verified", "one or more quick repeat child runs are not ok"));
  }
  if (numberField(report.durationMs) < Math.max(options.requireMinDurationMs, numberField(report.requireMinDurationMs))) {
    findings.push(finding("duration_below_minimum", "quick repeat duration does not satisfy required minimum"));
  }
  if (options.requireReady && report.ok !== true) {
    findings.push(finding("repeat_not_ready", "quick repeat report did not prove ready status"));
  }
  if (options.requireReady && report.requireReady !== true) {
    findings.push(finding("readiness_mode_not_verified", "quick repeat report was not generated with require-ready mode"));
  }
  const reportRequiredChecks = new Set(requiredQuickCheckIds(report));
  const childRequiredChecks = childQuickRequiredCheckIds(report);
  const childCoverage = childQuickRequiredCheckCoverage(report);
  if (childRequiredChecks.length > 0 && JSON.stringify([...reportRequiredChecks]) !== JSON.stringify(childRequiredChecks)) {
    findings.push(finding("required_child_quick_check_mismatch", "quick repeat required check list does not match child quick status summary"));
  }
  if (childCoverage.required.length > 0 && JSON.stringify(childCoverage.required) !== JSON.stringify(childRequiredChecks)) {
    findings.push(finding("required_child_quick_coverage_mismatch", "quick repeat child quick required coverage does not match child required checks"));
  }
  if (childCoverage.missing.length > 0) {
    findings.push(finding("required_child_quick_coverage_missing", "quick repeat child quick required coverage has missing checks"));
  }
  for (const requiredCheck of options.requiredChildQuickChecks) {
    if (!reportRequiredChecks.has(requiredCheck)) {
      findings.push(finding("required_child_quick_check_missing", `quick repeat report is missing required child quick check ${requiredCheck}`));
    }
  }
  if (options.requireNoFindings && codeList(report.findings).length > 0) {
    findings.push(finding("repeat_findings_not_empty", "quick repeat report contains findings"));
  }
  const repeatArtifacts = objectField(report.repeatArtifacts);
  if (options.requireChildQuickArtifacts && repeatArtifacts.verified !== true) {
    findings.push(finding("child_quick_artifacts_not_verified", "quick repeat did not verify child quick artifacts"));
  }
  if (numberField(repeatArtifacts.statusIndexRows) < options.minChildQuickIndexRows) {
    findings.push(finding("child_quick_artifacts_not_verified", `child quick index rows ${numberField(repeatArtifacts.statusIndexRows)} is below ${options.minChildQuickIndexRows}`));
  }
  if (numberField(repeatArtifacts.statusDistinctIndexReportPaths) < options.minChildQuickDistinctIndexReportPaths) {
    findings.push(finding("child_quick_artifacts_not_verified", `child quick distinct report paths ${numberField(repeatArtifacts.statusDistinctIndexReportPaths)} is below ${options.minChildQuickDistinctIndexReportPaths}`));
  }
  if (containsSecretMaterial(report)) {
    findings.push(finding("secret_material_leaked", "storage readiness quick repeat report appears to contain secret material"));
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
    resolve(indexPath) !== resolve(join(outputDir, "quick-repeat-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-readiness-quick-repeat-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "quick repeat artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped quick repeat report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "quick repeat index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped quick repeat summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== (report.ok === true) ||
    numberField(latestRow.repeatCount) !== numberField(report.repeatCount) ||
    numberField(latestRow.durationMs) !== numberField(report.durationMs) ||
    numberField(latestRow.intervalMs) !== numberField(report.intervalMs) ||
    numberField(latestRow.requireMinDurationMs) !== numberField(report.requireMinDurationMs) ||
    (latestRow.requireReady === true) !== (report.requireReady === true) ||
    JSON.stringify(requiredQuickCheckIds(latestRow)) !== JSON.stringify(requiredQuickCheckIds(report)) ||
    numberField(latestRow.statusIndexRows) !== numberField(objectField(report.repeatArtifacts).statusIndexRows) ||
    numberField(latestRow.statusDistinctIndexReportPaths) !== numberField(objectField(report.repeatArtifacts).statusDistinctIndexReportPaths) ||
    JSON.stringify(codeList(latestRow.findings)) !== JSON.stringify(codeList(report.findings))
  ) {
    findings.push(finding("artifact_index_not_verified", "latest quick repeat index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `quick repeat index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `quick repeat distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  return {
    ok: report.ok === true,
    kind: report.kind,
    repeatCount: numberField(report.repeatCount),
    durationMs: numberField(report.durationMs),
    intervalMs: numberField(report.intervalMs),
    requireMinDurationMs: numberField(report.requireMinDurationMs),
    requireReady: report.requireReady === true,
    requiredQuickCheckIds: requiredQuickCheckIds(report),
    completedRuns: Array.isArray(report.runs) ? report.runs.length : 0,
    findings: codeList(report.findings),
    repeatArtifacts: {
      verified: objectField(report.repeatArtifacts).verified === true,
      statusIndexRows: numberField(objectField(report.repeatArtifacts).statusIndexRows),
      statusDistinctIndexReportPaths: numberField(objectField(report.repeatArtifacts).statusDistinctIndexReportPaths),
      latestIndexReportPath: stringField(objectField(report.repeatArtifacts).latestIndexReportPath)
    }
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
    minChildQuickDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-child-quick-distinct-index-report-paths", 0),
    minChildQuickIndexRows: nonNegativeIntegerArg(args, "--min-child-quick-index-rows", 0),
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      args.includes("--require-ready") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireChildQuickArtifacts: args.includes("--require-child-quick-artifacts") ||
      nonNegativeIntegerArg(args, "--min-child-quick-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-child-quick-distinct-index-report-paths", 0) > 0,
    requireMinDurationMs: nonNegativeIntegerArg(args, "--require-min-duration-ms", 0),
    requireNoFindings: args.includes("--require-no-findings"),
    requireReady: args.includes("--require-ready"),
    requiredChildQuickChecks: stringArgs(args, "--require-child-quick-check"),
    strict: args.includes("--strict")
  };
}

function containsSecretMaterial(report) {
  const serialized = JSON.stringify(report).toLowerCase();
  return [
    "secret-password",
    "password=",
    "alice:secret",
    "manager"
  ].some((marker) => serialized.includes(marker));
}

function codeList(value) {
  return Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : stringField(objectField(entry).code)).filter(Boolean)
    : [];
}

function requiredQuickCheckIds(report) {
  return Array.isArray(report.requiredQuickCheckIds)
    ? report.requiredQuickCheckIds.map((value) => stringField(value)).filter(Boolean)
    : [];
}

function childQuickChecks(report) {
  const checks = objectField(objectField(report.status).summary).checks;
  return Array.isArray(checks)
    ? checks.map((check) => ({
      id: stringField(check.id),
      ok: check.ok === true,
      status: stringField(check.status),
      findings: codeList(check.findings)
    }))
    : [];
}

function childQuickRequiredCheckIds(report) {
  return requiredQuickCheckIds(objectField(objectField(objectField(report.status).summary).quick));
}

function childQuickRequiredCheckCoverage(report) {
  return requiredCheckCoverage(objectField(objectField(objectField(report.status).summary).quick));
}

function requiredCheckCoverage(value) {
  const coverage = objectField(value.requiredCheckCoverage);
  return {
    required: codeList(coverage.required),
    present: codeList(coverage.present),
    missing: codeList(coverage.missing)
  };
}

function stringArg(args, name, fallback = undefined) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1]?.trim();
  if (!value) throw new Error(`${name} requires a value`);
  return value;
}

function stringArgs(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const value = args[index + 1]?.trim();
    if (!value) throw new Error(`${name} requires a value`);
    values.push(value);
  }
  return values;
}

function nonNegativeIntegerArg(args, name, fallback) {
  const value = Number(stringArg(args, name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer`);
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
