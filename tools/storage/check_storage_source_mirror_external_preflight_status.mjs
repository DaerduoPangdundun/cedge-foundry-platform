import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-source-mirror-external-preflight";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "external-preflight-latest.json");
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
  const source = objectField(report.source);
  const result = {
    ok: findings.length === 0,
    kind: "storage_source_mirror_external_preflight_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      source: {
        provider: stringField(source.provider),
        baseUrlConfigured: source.baseUrlConfigured === true,
        target: stringField(source.target),
        publicEndpoint: stringField(source.publicEndpoint),
        healthEndpoint: stringField(source.healthEndpoint),
        credentialsMode: stringField(source.credentialsMode),
        projectCount: numberField(source.projectCount),
        domains: Array.isArray(source.domains) ? source.domains : [],
        timeoutMs: numberField(source.timeoutMs)
      },
      findings: codeList(report.findings),
      warnings: codeList(report.warnings),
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
  if (report.kind !== "storage_source_mirror_external_preflight") {
    findings.push(finding("report_kind_not_verified", "source mirror external preflight report has the wrong kind"));
  }
  const source = objectField(report.source);
  if (stringField(source.provider) !== "windchill-wrs") {
    findings.push(finding("provider_not_verified", "source mirror external preflight provider is not windchill-wrs"));
  }
  if (options.requireReady && report.ok !== true) {
    findings.push(finding("source_not_ready", "source mirror external preflight did not prove ready external source configuration"));
  }
  if (options.requireReady && stringField(source.credentialsMode) !== "explicit") {
    findings.push(finding("credentials_not_verified", "source mirror external preflight did not prove explicit credentials"));
  }
  const minProjectCount = options.requireReady ? Math.max(options.minProjectCount, 1) : options.minProjectCount;
  if (numberField(source.projectCount) < minProjectCount) {
    findings.push(finding("project_scope_not_verified", `source mirror external preflight projectCount ${numberField(source.projectCount)} is below ${minProjectCount}`));
  }
  if (options.requireReady && codeList(report.warnings).length > 0) {
    findings.push(finding("warnings_not_verified", "source mirror external preflight warnings are not empty"));
  }
  if (containsSecretMaterial(report)) {
    findings.push(finding("secret_material_leaked", "source mirror external preflight report appears to contain secret material"));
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
    resolve(indexPath) !== resolve(join(outputDir, "external-preflight-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-source-mirror-external-preflight-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "source mirror external preflight artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped source mirror external preflight report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "source mirror external preflight index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped source mirror external preflight summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== report.ok ||
    stringField(latestRow.credentialsMode) !== stringField(objectField(report.source).credentialsMode) ||
    numberField(latestRow.projectCount) !== numberField(objectField(report.source).projectCount) ||
    JSON.stringify(latestRow.findings ?? []) !== JSON.stringify(codeList(report.findings)) ||
    JSON.stringify(latestRow.warnings ?? []) !== JSON.stringify(codeList(report.warnings))
  ) {
    findings.push(finding("artifact_index_not_verified", "latest source mirror external preflight index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `source mirror external preflight index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `source mirror external preflight distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  const source = objectField(report.source);
  return {
    ok: report.ok === true,
    kind: report.kind,
    provider: stringField(source.provider),
    baseUrlConfigured: source.baseUrlConfigured === true,
    credentialsMode: stringField(source.credentialsMode),
    projectCount: numberField(source.projectCount),
    findings: codeList(report.findings),
    warnings: codeList(report.warnings)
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
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    minProjectCount: nonNegativeIntegerArg(args, "--min-project-count", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_SOURCE_MIRROR_EXTERNAL_PREFLIGHT_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      args.includes("--require-ready") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireReady: args.includes("--require-ready"),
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
    ? value.map((entry) => stringField(objectField(entry).code)).filter(Boolean)
    : [];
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
