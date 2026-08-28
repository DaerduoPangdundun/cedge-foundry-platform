import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_OUTPUT_DIR = "artifacts/storage-object-store-series";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const latestPath = join(options.outputDir, "real-bucket-preflight-latest.json");
  const findings = [];
  const report = await readJsonIfExists(latestPath);

  if (!report) {
    findings.push(finding(
      "preflight_evidence_missing",
      "object-store real-bucket preflight evidence is missing or invalid"
    ));
  } else {
    verifyReport(report, options, findings);
  }
  const artifactSummary = report && options.requireArtifactIndex
    ? await verifyArtifacts(options.outputDir, report, latestPath, options, findings)
    : {
      distinctIndexReportPaths: 0,
      indexRows: 0,
      latestIndexReportPath: ""
    };

  const result = {
    ok: findings.length === 0,
    kind: "storage_object_store_real_bucket_preflight_status",
    outputDir: options.outputDir,
    latestPath,
    strict: options.strict,
    summary: {
      preflight: {
        ok: report?.preflight?.ok === true,
        phase: stringField(report?.phase),
        backend: stringField(report?.preflight?.backend),
        bucketConfigured: report?.preflight?.bucketConfigured === true,
        credentialsMode: stringField(report?.preflight?.credentialsMode),
        endpointConfigured: report?.preflight?.endpointConfigured === true,
        findings: codeList(report?.preflight?.findings),
        warnings: codeList(report?.preflight?.warnings)
      },
      artifacts: {
        verified: options.requireArtifactIndex && !findings.some((entry) => entry.code === "artifact_index_not_verified"),
        outputDir: stringField(report?.artifacts?.outputDir),
        reportPath: stringField(report?.artifacts?.reportPath),
        latestPath,
        indexPath: stringField(report?.artifacts?.indexPath),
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
  if (report.kind !== "storage_object_store_real_bucket_gate") {
    findings.push(finding("report_kind_not_verified", "object-store real-bucket preflight report has the wrong kind"));
  }
  if (report.phase !== "preflight" && report.phase !== "confirmation") {
    findings.push(finding("phase_not_verified", "object-store real-bucket preflight report has an unsupported phase"));
  }
  const preflight = objectField(report.preflight);
  if (options.requireReady && report.ok !== true) {
    findings.push(finding("report_not_ready", "object-store real-bucket preflight report did not prove ready status"));
  }
  if (options.requireReady && report.phase !== "preflight") {
    findings.push(finding("phase_not_verified", "object-store real-bucket ready status must come from preflight phase"));
  }
  if (options.requireReady && preflight.ok !== true) {
    findings.push(finding("preflight_not_ready", "object-store real-bucket preflight did not prove ready configuration"));
  }
  if (options.requireReady && stringField(preflight.backend) !== "s3" && stringField(preflight.backend) !== "oss") {
    findings.push(finding("backend_not_verified", "object-store backend is not s3 or oss"));
  }
  if (options.requireReady && preflight.bucketConfigured !== true) {
    findings.push(finding("bucket_not_verified", "object-store bucket is not configured"));
  }
  if (options.requireExplicitCredentials && stringField(preflight.credentialsMode) !== "explicit") {
    findings.push(finding("credentials_not_verified", "object-store explicit credentials were not verified"));
  }
  if ((options.requireReady || options.failOnWarnings) && codeList(preflight.warnings).length > 0) {
    findings.push(finding("warnings_not_empty", "object-store real-bucket preflight contains warnings"));
  }
  if (containsSecretMaterial(report)) {
    findings.push(finding("secret_material_leaked", "object-store real-bucket preflight report appears to contain secret material"));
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
    resolve(indexPath) !== resolve(join(outputDir, "real-bucket-preflight-index.jsonl")) ||
    !isPathInside(resolvedOutputDir, reportPath) ||
    !/^storage-object-store-real-bucket-preflight-.+\.json$/.test(basename(reportPath))
  ) {
    findings.push(finding("artifact_index_not_verified", "object-store real-bucket preflight artifact paths do not match outputDir/latest/index contract"));
  }
  const timestampedReport = await readJsonIfExists(reportPath);
  const indexRows = await readJsonlIfExists(indexPath);
  if (indexRows) {
    summary.indexRows = indexRows.length;
    summary.distinctIndexReportPaths = new Set(indexRows.map((row) => stringField(row.reportPath)).filter(Boolean)).size;
    summary.latestIndexReportPath = stringField(indexRows.at(-1)?.reportPath);
  }
  if (!timestampedReport) {
    findings.push(finding("artifact_index_not_verified", "timestamped object-store real-bucket preflight report could not be read"));
  }
  if (!indexRows) {
    findings.push(finding("artifact_index_not_verified", "object-store real-bucket preflight index could not be read"));
  }
  if (!timestampedReport || !indexRows) return summary;
  if (JSON.stringify(coreContract(timestampedReport)) !== JSON.stringify(coreContract(report))) {
    findings.push(finding("artifact_index_not_verified", "timestamped object-store real-bucket preflight summary does not match latest report"));
  }
  const latestRow = indexRows.at(-1) ?? {};
  if (
    stringField(latestRow.reportPath) !== reportPath ||
    latestRow.ok !== (report.ok === true) ||
    stringField(latestRow.phase) !== stringField(report.phase) ||
    stringField(latestRow.backend) !== stringField(report.preflight?.backend) ||
    latestRow.bucketConfigured !== (report.preflight?.bucketConfigured === true) ||
    stringField(latestRow.credentialsMode) !== stringField(report.preflight?.credentialsMode) ||
    latestRow.endpointConfigured !== (report.preflight?.endpointConfigured === true) ||
    JSON.stringify(codeList(latestRow.findings)) !== JSON.stringify(codeList(report.preflight?.findings)) ||
    JSON.stringify(codeList(latestRow.warnings)) !== JSON.stringify(codeList(report.preflight?.warnings))
  ) {
    findings.push(finding("artifact_index_not_verified", "latest object-store real-bucket preflight index row does not match latest report summary"));
  }
  if (summary.indexRows < options.minIndexRows) {
    findings.push(finding("artifact_index_not_verified", `object-store real-bucket preflight index rows ${summary.indexRows} is below ${options.minIndexRows}`));
  }
  if (summary.distinctIndexReportPaths < options.minDistinctIndexReportPaths) {
    findings.push(finding("artifact_index_not_verified", `object-store real-bucket preflight distinct reportPaths ${summary.distinctIndexReportPaths} is below ${options.minDistinctIndexReportPaths}`));
  }
  return summary;
}

function coreContract(report) {
  return {
    ok: report.ok === true,
    kind: report.kind,
    phase: stringField(report.phase),
    preflight: {
      ok: report.preflight?.ok === true,
      backend: stringField(report.preflight?.backend),
      bucketConfigured: report.preflight?.bucketConfigured === true,
      credentialsMode: stringField(report.preflight?.credentialsMode),
      endpointConfigured: report.preflight?.endpointConfigured === true,
      findings: codeList(report.preflight?.findings),
      warnings: codeList(report.preflight?.warnings)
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
    failOnWarnings: args.includes("--fail-on-warnings"),
    minDistinctIndexReportPaths: nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0),
    minIndexRows: nonNegativeIntegerArg(args, "--min-index-rows", 0),
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR || DEFAULT_OUTPUT_DIR),
    requireArtifactIndex: args.includes("--require-artifact-index") ||
      args.includes("--require-ready") ||
      nonNegativeIntegerArg(args, "--min-index-rows", 0) > 0 ||
      nonNegativeIntegerArg(args, "--min-distinct-index-report-paths", 0) > 0,
    requireExplicitCredentials: args.includes("--require-explicit-credentials"),
    requireReady: args.includes("--require-ready"),
    strict: args.includes("--strict")
  };
}

function containsSecretMaterial(report) {
  const serialized = JSON.stringify(report).toLowerCase();
  return [
    "secret-access-key",
    "test-secret-key",
    "secret-password",
    "password=",
    "accesskeysecret"
  ].some((marker) => serialized.includes(marker));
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
