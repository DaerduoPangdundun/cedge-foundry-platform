import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_HEALTH_PATH = "/Windchill/servlet/odata/DataAdmin/$metadata";
const DEFAULT_DOMAINS = [
  "DataAdmin",
  "DocMgmt",
  "ProdMgmt",
  "ChangeMgmt",
  "CADDocumentMgmt",
  "PrincipalMgmt"
];
const DEFAULT_OUTPUT_DIR = "artifacts/storage-source-mirror-external-preflight";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = sourceMirrorExternalPreflight(process.env, options);
  const artifacts = options.outputDir ? await writePreflightArtifacts(options.outputDir, result) : undefined;
  const output = artifacts ? { ...result, artifacts } : result;
  console.log(JSON.stringify(output, null, 2));
  if (options.strict && (!result.ok || (options.failOnWarnings && result.warnings.length))) {
    process.exitCode = 1;
  }
}

export function sourceMirrorExternalPreflight(env = process.env, options = {}) {
  const explicitBaseUrl = envValue(env, [
    "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
    "PLATFORM_WINDCHILL_BASE_URL",
    "WINDCHILL_BASE_URL",
    "WINDCHILL_URL"
  ]);
  const explicitUsername = envValue(env, [
    "PLATFORM_WINDCHILL_SOURCE_USERNAME",
    "PLATFORM_WINDCHILL_USERNAME",
    "WINDCHILL_USERNAME"
  ]);
  const explicitPassword = envValue(env, [
    "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
    "PLATFORM_WINDCHILL_PASSWORD",
    "WINDCHILL_PASSWORD"
  ]);
  const apiRoot = normalizePath(envValue(env, [
    "PLATFORM_WINDCHILL_WRS_API_ROOT",
    "WINDCHILL_WRS_API_ROOT"
  ]), DEFAULT_API_ROOT);
  const healthPath = normalizePath(envValue(env, [
    "PLATFORM_WINDCHILL_WRS_HEALTH_PATH",
    "WINDCHILL_WRS_HEALTH_PATH"
  ]), DEFAULT_HEALTH_PATH);
  const domains = listValue(envValue(env, [
    "PLATFORM_WINDCHILL_WRS_DOMAINS",
    "WINDCHILL_WRS_DOMAINS"
  ]), DEFAULT_DOMAINS);
  const projectIds = listValue(envValue(env, [
    "PLATFORM_WINDCHILL_PROJECT_IDS",
    "WINDCHILL_PROJECT_IDS"
  ]), []);
  const timeoutMs = positiveIntegerValue(envValue(env, [
    "PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS",
    "WINDCHILL_TIMEOUT_MS"
  ]), positiveIntegerValue(envValue(env, [
    "PLATFORM_WINDCHILL_TIMEOUT",
    "WINDCHILL_TIMEOUT"
  ]), 2500));
  const warnings = [];
  const findings = [];
  const normalizedBaseUrl = normalizeBaseUrl(explicitBaseUrl);
  const publicEndpoint = normalizedBaseUrl ? `${normalizedBaseUrl}${apiRoot}` : "";
  const healthEndpoint = normalizedBaseUrl ? `${normalizedBaseUrl}${healthPath}` : "";
  const usernameConfigured = Boolean(explicitUsername);
  const passwordConfigured = Boolean(explicitPassword);

  if (!normalizedBaseUrl) {
    findings.push(finding("base_url_missing", "Windchill source base URL is not explicitly configured"));
  } else if (!isHttpUrl(normalizedBaseUrl)) {
    findings.push(finding("base_url_invalid", "Windchill source base URL must be an http(s) URL"));
  }
  if (usernameConfigured !== passwordConfigured) {
    findings.push(finding("credentials_incomplete", "Windchill source credentials must configure username and password together"));
  } else if (!usernameConfigured && !passwordConfigured) {
    findings.push(finding("credentials_missing", "Windchill source credentials are not explicitly configured"));
  }
  if (!projectIds.length) {
    warnings.push(finding("project_scope_missing", "Windchill source project IDs are not configured; source sync may not be scoped to a project"));
  }
  if (!domains.length) {
    warnings.push(finding("domains_missing", "Windchill WRS domains are empty"));
  }

  return {
    ok: findings.length === 0,
    kind: "storage_source_mirror_external_preflight",
    generatedAt: new Date().toISOString(),
    source: {
      provider: "windchill-wrs",
      baseUrlConfigured: Boolean(normalizedBaseUrl),
      baseUrlOrigin: envOrigin(env, [
        "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
        "PLATFORM_WINDCHILL_BASE_URL",
        "WINDCHILL_BASE_URL",
        "WINDCHILL_URL"
      ]),
      target: redactedUrl(normalizedBaseUrl),
      publicEndpoint: redactedUrl(publicEndpoint),
      healthEndpoint: redactedUrl(healthEndpoint),
      apiRoot,
      healthPath,
      timeoutMs,
      domains,
      projectIds,
      projectCount: projectIds.length,
      usernameConfigured,
      passwordConfigured,
      credentialsMode: credentialsMode(usernameConfigured, passwordConfigured)
    },
    findings,
    warnings
  };
}

function parseArgs(args) {
  return {
    failOnWarnings: args.includes("--fail-on-warnings"),
    outputDir: stringArg(args, "--output-dir"),
    strict: args.includes("--strict")
  };
}

async function writePreflightArtifacts(outputDir, result) {
  await mkdir(outputDir, { recursive: true });
  const reportPath = join(outputDir, `storage-source-mirror-external-preflight-${safeTimestamp(result.generatedAt)}.json`);
  const latestPath = join(outputDir, "external-preflight-latest.json");
  const indexPath = join(outputDir, "external-preflight-index.jsonl");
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
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(indexPath, `${JSON.stringify(indexRow(report))}\n`, { encoding: "utf8", flag: "a" });
  return artifacts;
}

function indexRow(report) {
  return {
    kind: "storage_source_mirror_external_preflight_index",
    generatedAt: report.generatedAt,
    reportPath: report.artifacts?.reportPath,
    ok: report.ok === true,
    baseUrlConfigured: report.source?.baseUrlConfigured === true,
    credentialsMode: report.source?.credentialsMode,
    projectCount: report.source?.projectCount,
    findings: Array.isArray(report.findings) ? report.findings.map((finding) => finding.code).filter(Boolean) : [],
    warnings: Array.isArray(report.warnings) ? report.warnings.map((warning) => warning.code).filter(Boolean) : []
  };
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1]?.trim();
  if (!value) throw new Error(`${name} requires a value`);
  return value;
}

function envValue(env, names) {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function envOrigin(env, names) {
  return names.find((name) => Boolean(env[name]?.trim())) ?? "";
}

function normalizeBaseUrl(value) {
  return value?.trim().replace(/\/+$/, "") ?? "";
}

function normalizePath(value, fallback) {
  const path = value?.trim() || fallback;
  return path.startsWith("/") ? path : `/${path}`;
}

function listValue(value, fallback) {
  const values = value
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return values?.length ? values : fallback;
}

function positiveIntegerValue(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function redactedUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return value.replace(/\/\/([^/@]+)@/, "//<redacted>@");
  }
}

function credentialsMode(usernameConfigured, passwordConfigured) {
  if (usernameConfigured && passwordConfigured) return "explicit";
  if (usernameConfigured || passwordConfigured) return "incomplete";
  return "missing";
}

function finding(code, message) {
  return { code, message };
}

function safeTimestamp(value) {
  return value.replace(/[:.]/g, "-");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
