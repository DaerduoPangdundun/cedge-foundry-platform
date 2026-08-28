import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-readiness-quick";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "quick-latest.json");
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
    kind: "storage_readiness_quick_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      quick: {
        ok: report.ok === true,
        requireReady: report.requireReady === true,
        requiredQuickCheckIds: requiredQuickCheckIds(report),
        requiredCheckCoverage: requiredCheckCoverage(report),
        findings: codeList(report.findings),
        total: numberField(objectField(report.summary).total),
        ready: numberField(objectField(report.summary).ready),
        notReady: numberField(objectField(report.summary).notReady),
        warning: numberField(objectField(report.summary).warning),
        failed: numberField(objectField(report.summary).failed)
      },
      checks: Array.isArray(report.checks)
        ? report.checks.map((check) => ({
          id: stringField(check.id),
          ok: check.ok === true,
          status: stringField(check.status),
          findings: codeList(check.findings)
        }))
        : [],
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
  if (report.kind !== "storage_readiness_quick_gate") {
    findings.push(finding("report_kind_not_verified", "storage readiness quick report has the wrong kind"));
  }
  const checks = Array.isArray(report.checks) ? report.checks : [];
  const checkIds = new Set(checks.map((check) => stringField(check.id)).filter(Boolean));
  const reportRequiredChecks = requiredQuickCheckIds(report);
  const missingRequiredChecks = reportRequiredChecks.filter((requiredCheck) => !checkIds.has(requiredCheck));
  for (const requiredCheck of reportRequiredChecks) {
    if (!checkIds.has(requiredCheck)) {
      findings.push(finding("required_check_missing", `storage readiness quick report is missing recorded required check ${requiredCheck}`));
    }
  }
  for (const requiredCheck of options.requiredChecks) {
    const requiredListOk = reportRequiredChecks.length === 0 || reportRequiredChecks.includes(requiredCheck);
    if (!checkIds.has(requiredCheck) || !requiredListOk) {
      findings.push(finding("required_check_missing", `storage readiness quick report is missing required check ${requiredCheck}`));
    }
  }
  const summary = summarizeChecks(checks);
  if (JSON.stringify(requiredCheckCoverage(report)) !== JSON.stringify(summarizeRequiredCheckCoverage(checks, reportRequiredChecks))) {
    findings.push(finding("required_check_coverage_not_verified", "storage readiness quick required-check coverage does not match checks"));
  }
  if (JSON.stringify(summary) !== JSON.stringify(objectField(report.summary))) {
    findings.push(finding("summary_not_verified", "storage readiness quick summary does not match check statuses"));
  }
  if (summary.failed > options.maxFailed) {
    findings.push(finding("readiness_failed_checks", `storage readiness quick failed checks ${summary.failed} exceeds ${options.maxFailed}`));
  }
  if (options.requireReady && summary.notReady > 0) {
    findings.push(finding("readiness_not_ready", `storage readiness quick not_ready checks ${summary.notReady} exceeds 0`));
  }
  if (options.requireReady && summary.warning > 0) {
    findings.push(finding("readiness_has_warnings", `storage readiness quick warning checks ${summary.warning} exceeds 0`));
  }
  if (options.requireReady && report.requireReady !== true) {
    findings.push(finding("readiness_mode_not_verified", "storage readiness quick report was not generated with require-ready mode"));
  }
  const expectedOk = missingRequiredChecks.length === 0 && summary.failed === 0 && (report.requireReady !== true || summary.notReady === 0);
  if ((report.ok === true) !== expectedOk) {
    findings.push(finding("ok_not_verified", "storage readiness quick ok flag does not match summary and requireReady contract"));
  }
  if (containsSecretMaterial(report)) {
    findings.push(finding("secret_material_leaked", "storage readiness quick report appears to contain secret material"));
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
    resolve(indexPath) !== resolve(join(outputDir, "quick-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-readiness-quick-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "storage readiness quick artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped storage readiness quick report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "storage readiness quick index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped storage readiness quick summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== (report.ok === true) ||
    (latestRow.requireReady === true) !== (report.requireReady === true) ||
    JSON.stringify(requiredQuickCheckIds(latestRow)) !== JSON.stringify(requiredQuickCheckIds(report)) ||
    JSON.stringify(requiredCheckCoverage(latestRow)) !== JSON.stringify(requiredCheckCoverage(report)) ||
    JSON.stringify(objectField(latestRow.summary)) !== JSON.stringify(objectField(report.summary)) ||
    JSON.stringify(codeList(latestRow.findings)) !== JSON.stringify(codeList(report.findings)) ||
    JSON.stringify(checkContract(latestRow.checks)) !== JSON.stringify(checkContract(report.checks))
  ) {
    findings.push(finding("artifact_index_not_verified", "latest storage readiness quick index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `storage readiness quick index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `storage readiness quick distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  return {
    ok: report.ok === true,
    kind: report.kind,
    requireReady: report.requireReady === true,
    requiredQuickCheckIds: requiredQuickCheckIds(report),
    requiredCheckCoverage: requiredCheckCoverage(report),
    summary: objectField(report.summary),
    findings: codeList(report.findings),
    checks: checkContract(report.checks)
  };
}

function checkContract(value) {
  return Array.isArray(value)
    ? value.map((check) => ({
      id: stringField(check.id),
      ok: check.ok === true,
      status: stringField(check.status),
      findings: codeList(check.findings)
    }))
    : [];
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
  const checkIds = new Set(checkContract(checks).map((check) => check.id).filter(Boolean));
  return {
    required: requiredCheckIds,
    present: requiredCheckIds.filter((id) => checkIds.has(id)),
    missing: requiredCheckIds.filter((id) => !checkIds.has(id))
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
    maxFailed: nonNegativeIntegerArg(args, "--max-failed", 0),
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_READINESS_QUICK_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      args.includes("--require-ready") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireReady: args.includes("--require-ready"),
    requiredChecks: stringArgs(args, "--require-check"),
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

function requiredQuickCheckIds(value) {
  return Array.isArray(value?.requiredQuickCheckIds)
    ? value.requiredQuickCheckIds.map((entry) => stringField(entry)).filter(Boolean)
    : [];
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
  parseArgs,
  summarizeRequiredCheckCoverage,
  summarizeChecks
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
