import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-readiness-quick";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "monitor-latest.json");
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
    kind: "storage_readiness_monitor_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      monitor: {
        ok: report.ok === true,
        repeatCount: numberField(report.repeatCount),
        intervalMs: numberField(report.intervalMs),
        requireMinDurationMs: numberField(report.requireMinDurationMs),
        requireReady: report.requireReady === true,
        findings: codeList(report.findings)
      },
      repeat: {
        ok: objectField(report.repeat).ok === true,
        durationMs: numberField(objectField(report.repeat).durationMs),
        requiredQuickCheckIds: requiredQuickCheckIds(report.repeat),
        childQuickRequiredCheckIds: requiredQuickCheckIds(report.repeat, "childQuickRequiredCheckIds"),
        childQuickRequiredCheckCoverage: requiredCheckCoverage(report.repeat, "childQuickRequiredCheckCoverage"),
        childQuickChecks: childQuickChecks(objectField(report.repeat).childQuickChecks),
        childQuickIndexRows: numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusIndexRows),
        childQuickDistinctIndexReportPaths: numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusDistinctIndexReportPaths)
      },
      status: {
        ok: objectField(report.status).ok === true,
        artifactIndexRows: numberField(objectField(objectField(report.status).artifacts).indexRows),
        artifactDistinctIndexReportPaths: numberField(objectField(objectField(report.status).artifacts).distinctIndexReportPaths),
        requiredQuickCheckIds: requiredQuickCheckIds(objectField(report.status).repeat),
        childQuickRequiredCheckIds: requiredQuickCheckIds(objectField(report.status).repeat, "childQuickRequiredCheckIds"),
        childQuickRequiredCheckCoverage: requiredCheckCoverage(objectField(report.status).repeat, "childQuickRequiredCheckCoverage"),
        childQuickChecks: childQuickChecks(objectField(report.status).childQuickChecks),
        childQuickIndexRows: numberField(objectField(objectField(report.status).childQuickArtifacts).statusIndexRows),
        childQuickDistinctIndexReportPaths: numberField(objectField(objectField(report.status).childQuickArtifacts).statusDistinctIndexReportPaths)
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
  if (report.kind !== "storage_readiness_monitor_gate") {
    findings.push(finding("report_kind_not_verified", "storage readiness monitor report has the wrong kind"));
  }
  if (report.ok !== true) {
    findings.push(finding("monitor_not_ok", "storage readiness monitor report is not ok"));
  }
  if (options.requireReady && report.requireReady !== true) {
    findings.push(finding("readiness_mode_not_verified", "storage readiness monitor report was not generated with require-ready mode"));
  }
  if (codeList(report.findings).length > 0) {
    findings.push(finding("monitor_findings_not_empty", "storage readiness monitor report contains findings"));
  }
  if (objectField(report.repeat).ok !== true) {
    findings.push(finding("repeat_not_verified", "storage readiness monitor repeat summary is not ok"));
  }
  if (objectField(report.status).ok !== true) {
    findings.push(finding("status_not_verified", "storage readiness monitor status summary is not ok"));
  }
  const repeatRequiredChecks = requiredQuickCheckIds(report.repeat);
  const repeatChildRequiredChecks = requiredQuickCheckIds(report.repeat, "childQuickRequiredCheckIds");
  const repeatChildCoverage = requiredCheckCoverage(report.repeat, "childQuickRequiredCheckCoverage");
  const statusRequiredChecks = requiredQuickCheckIds(objectField(report.status).repeat);
  const statusChildRequiredChecks = requiredQuickCheckIds(objectField(report.status).repeat, "childQuickRequiredCheckIds");
  const statusChildCoverage = requiredCheckCoverage(objectField(report.status).repeat, "childQuickRequiredCheckCoverage");
  const requiredCheckContracts = [repeatRequiredChecks, statusRequiredChecks];
  if (repeatChildRequiredChecks.length > 0) requiredCheckContracts.push(repeatChildRequiredChecks);
  if (statusChildRequiredChecks.length > 0) requiredCheckContracts.push(statusChildRequiredChecks);
  if (!requiredCheckContracts.every((checks) => JSON.stringify(checks) === JSON.stringify(repeatRequiredChecks))) {
    findings.push(finding("required_child_quick_check_mismatch", "storage readiness monitor repeat/status required quick check lists do not match"));
  }
  if (repeatChildCoverage.required.length > 0 && JSON.stringify(repeatChildCoverage.required) !== JSON.stringify(repeatChildRequiredChecks)) {
    findings.push(finding("required_child_quick_coverage_mismatch", "storage readiness monitor repeat child quick coverage does not match required checks"));
  }
  if (statusChildCoverage.required.length > 0 && JSON.stringify(statusChildCoverage.required) !== JSON.stringify(statusChildRequiredChecks)) {
    findings.push(finding("required_child_quick_coverage_mismatch", "storage readiness monitor status child quick coverage does not match required checks"));
  }
  if (JSON.stringify(repeatChildCoverage) !== JSON.stringify(statusChildCoverage)) {
    findings.push(finding("required_child_quick_coverage_mismatch", "storage readiness monitor repeat/status child quick coverage does not match"));
  }
  if (repeatChildCoverage.missing.length > 0 || statusChildCoverage.missing.length > 0) {
    findings.push(finding("required_child_quick_coverage_missing", "storage readiness monitor child quick coverage has missing checks"));
  }
  for (const requiredCheck of options.requiredChildQuickChecks) {
    if (!repeatRequiredChecks.includes(requiredCheck) || !statusRequiredChecks.includes(requiredCheck)) {
      findings.push(finding("required_child_quick_check_missing", `storage readiness monitor report is missing required child quick check ${requiredCheck}`));
    }
  }
  if (numberField(objectField(report.repeat).durationMs) < Math.max(options.requireMinDurationMs, numberField(report.requireMinDurationMs))) {
    findings.push(finding("duration_below_minimum", "storage readiness monitor repeat duration does not satisfy required minimum"));
  }
  if (numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusIndexRows) < options.minChildQuickIndexRows) {
    findings.push(finding("child_quick_artifacts_not_verified", "storage readiness monitor repeat child quick index rows are below threshold"));
  }
  if (numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusDistinctIndexReportPaths) < options.minChildQuickDistinctIndexReportPaths) {
    findings.push(finding("child_quick_artifacts_not_verified", "storage readiness monitor repeat child quick distinct report paths are below threshold"));
  }
  if (numberField(objectField(objectField(report.status).artifacts).indexRows) < options.minRepeatIndexRows) {
    findings.push(finding("repeat_artifacts_not_verified", "storage readiness monitor status repeat index rows are below threshold"));
  }
  if (numberField(objectField(objectField(report.status).artifacts).distinctIndexReportPaths) < options.minRepeatDistinctIndexReportPaths) {
    findings.push(finding("repeat_artifacts_not_verified", "storage readiness monitor status repeat distinct report paths are below threshold"));
  }
  if (containsSecretMaterial(report)) {
    findings.push(finding("secret_material_leaked", "storage readiness monitor report appears to contain secret material"));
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
    resolve(indexPath) !== resolve(join(outputDir, "monitor-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-readiness-monitor-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "monitor artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped monitor report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "monitor index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped monitor summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== (report.ok === true) ||
    numberField(latestRow.repeatCount) !== numberField(report.repeatCount) ||
    numberField(latestRow.intervalMs) !== numberField(report.intervalMs) ||
    numberField(latestRow.requireMinDurationMs) !== numberField(report.requireMinDurationMs) ||
    (latestRow.requireReady === true) !== (report.requireReady === true) ||
    numberField(latestRow.repeatDurationMs) !== numberField(objectField(report.repeat).durationMs) ||
    JSON.stringify(requiredQuickCheckIds(latestRow, "repeatRequiredQuickCheckIds")) !== JSON.stringify(requiredQuickCheckIds(report.repeat)) ||
    JSON.stringify(requiredQuickCheckIds(latestRow, "repeatChildQuickRequiredCheckIds")) !== JSON.stringify(requiredQuickCheckIds(report.repeat, "childQuickRequiredCheckIds")) ||
    JSON.stringify(requiredCheckCoverage(latestRow, "repeatChildQuickRequiredCheckCoverage")) !== JSON.stringify(requiredCheckCoverage(report.repeat, "childQuickRequiredCheckCoverage")) ||
    numberField(latestRow.repeatChildQuickIndexRows) !== numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusIndexRows) ||
    numberField(latestRow.repeatChildQuickDistinctIndexReportPaths) !== numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusDistinctIndexReportPaths) ||
    numberField(latestRow.statusArtifactIndexRows) !== numberField(objectField(objectField(report.status).artifacts).indexRows) ||
    numberField(latestRow.statusArtifactDistinctIndexReportPaths) !== numberField(objectField(objectField(report.status).artifacts).distinctIndexReportPaths) ||
    JSON.stringify(requiredQuickCheckIds(latestRow, "statusRequiredQuickCheckIds")) !== JSON.stringify(requiredQuickCheckIds(objectField(report.status).repeat)) ||
    JSON.stringify(requiredQuickCheckIds(latestRow, "statusChildQuickRequiredCheckIds")) !== JSON.stringify(requiredQuickCheckIds(objectField(report.status).repeat, "childQuickRequiredCheckIds")) ||
    JSON.stringify(requiredCheckCoverage(latestRow, "statusChildQuickRequiredCheckCoverage")) !== JSON.stringify(requiredCheckCoverage(objectField(report.status).repeat, "childQuickRequiredCheckCoverage")) ||
    JSON.stringify(codeList(latestRow.findings)) !== JSON.stringify(codeList(report.findings))
  ) {
    findings.push(finding("artifact_index_not_verified", "latest monitor index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `monitor index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `monitor distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  return {
    ok: report.ok === true,
    kind: report.kind,
    repeatCount: numberField(report.repeatCount),
    intervalMs: numberField(report.intervalMs),
    requireMinDurationMs: numberField(report.requireMinDurationMs),
    requireReady: report.requireReady === true,
    repeatDurationMs: numberField(objectField(report.repeat).durationMs),
    repeatRequiredQuickCheckIds: requiredQuickCheckIds(report.repeat),
    repeatChildQuickRequiredCheckIds: requiredQuickCheckIds(report.repeat, "childQuickRequiredCheckIds"),
    repeatChildQuickRequiredCheckCoverage: requiredCheckCoverage(report.repeat, "childQuickRequiredCheckCoverage"),
    repeatChildQuickIndexRows: numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusIndexRows),
    repeatChildQuickDistinctIndexReportPaths: numberField(objectField(objectField(report.repeat).childQuickArtifacts).statusDistinctIndexReportPaths),
    statusArtifactIndexRows: numberField(objectField(objectField(report.status).artifacts).indexRows),
    statusArtifactDistinctIndexReportPaths: numberField(objectField(objectField(report.status).artifacts).distinctIndexReportPaths),
    statusRequiredQuickCheckIds: requiredQuickCheckIds(objectField(report.status).repeat),
    statusChildQuickRequiredCheckIds: requiredQuickCheckIds(objectField(report.status).repeat, "childQuickRequiredCheckIds"),
    statusChildQuickRequiredCheckCoverage: requiredCheckCoverage(objectField(report.status).repeat, "childQuickRequiredCheckCoverage"),
    findings: codeList(report.findings)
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
    minRepeatDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-repeat-distinct-index-report-paths", 0),
    minRepeatIndexRows: nonNegativeIntegerArg(args, "--min-repeat-index-rows", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      args.includes("--require-ready") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireMinDurationMs: nonNegativeIntegerArg(args, "--require-min-duration-ms", 0),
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
