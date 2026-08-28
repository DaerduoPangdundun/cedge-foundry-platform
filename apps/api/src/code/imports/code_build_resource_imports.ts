import type {
  CodeBuildFunctionsConfiguration,
  CodeBuildResourceImport,
  CodeBuildResourceImports,
  CodeDiagnostic,
  CodeFile
} from "#shared/code";

const VERSIONED = new Set(["functions", "valueTypes", "functionInterfaces"]);
const COLLECTIONS = [
  "objectTypes",
  "linkTypes",
  "sources",
  "functions",
  "valueTypes",
  "functionInterfaces"
] as const;

export function extractCodeBuildResourceImports(
  files: CodeFile[]
): {
  imports?: CodeBuildResourceImports;
  configuration?: CodeBuildFunctionsConfiguration;
  diagnostics: CodeDiagnostic[];
} {
  const manifests = files.filter((file) => file.path.replaceAll("\\", "/").toLowerCase() === "resources.json");
  if (!manifests.length) return { diagnostics: [] };
  if (manifests.length !== 1) {
    return { diagnostics: [error("resources.json must exist exactly once at the repository root.")] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(manifests[0]!.content);
  } catch {
    return { diagnostics: [error("resources.json must contain valid JSON.")] };
  }
  if (!isRecord(raw) || raw.version !== 1) {
    return { diagnostics: [error("resources.json must be an object with version: 1.")] };
  }

  const imports = { formatVersion: 1 } as CodeBuildResourceImports;
  const diagnostics: CodeDiagnostic[] = [];
  for (const collection of COLLECTIONS) {
    const value = raw[collection] ?? [];
    if (!Array.isArray(value)) {
      diagnostics.push(error(`resources.json ${collection} must be an array.`));
      continue;
    }
    const seen = new Set<string>();
    const versionByRid = new Map<string, string>();
    const parsed: CodeBuildResourceImport[] = [];
    for (const [index, entry] of value.entries()) {
      if (!isRecord(entry) || typeof entry.rid !== "string" || !entry.rid.trim()) {
        diagnostics.push(error(`resources.json ${collection}[${index}] must contain a non-empty rid.`));
        continue;
      }
      const rid = entry.rid.trim();
      const version = typeof entry.version === "string" ? entry.version.trim() : "";
      if (VERSIONED.has(collection) && !version) {
        diagnostics.push(error(`resources.json ${collection}[${index}] must contain a version.`));
        continue;
      }
      if (!VERSIONED.has(collection) && entry.version !== undefined) {
        diagnostics.push(error(`resources.json ${collection}[${index}] must not contain a version.`));
        continue;
      }
      const identity = `${rid}\0${version}`;
      const priorVersion = versionByRid.get(rid);
      if (VERSIONED.has(collection) && priorVersion && priorVersion !== version) {
        diagnostics.push(error(
          `resources.json ${collection} imports ${rid} at conflicting versions ${priorVersion} and ${version}.`
        ));
        continue;
      }
      if (seen.has(identity)) {
        diagnostics.push(error(`resources.json contains duplicate ${collection} import ${rid}.`));
        continue;
      }
      seen.add(identity);
      if (VERSIONED.has(collection)) versionByRid.set(rid, version);
      parsed.push({ rid, ...(version ? { version } : {}) });
    }
    imports[collection] = parsed;
  }
  const configuration = parseFunctionsConfiguration(files, diagnostics);
  if (imports.sources.length && configuration && !configuration.enableExternalSystems) {
    diagnostics.push(error("functions.json must enableExternalSystems when resources.json imports sources."));
  }
  if (imports.functions.length && configuration && !configuration.enableQueries) {
    diagnostics.push(error("functions.json must enableQueries when resources.json imports functions."));
  }
  return diagnostics.length
    ? { diagnostics }
    : { imports, ...(configuration ? { configuration } : {}), diagnostics };
}

function parseFunctionsConfiguration(
  files: CodeFile[],
  diagnostics: CodeDiagnostic[]
): CodeBuildFunctionsConfiguration | undefined {
  const file = files.find((candidate) =>
    candidate.path.replaceAll("\\", "/").toLowerCase() === "functions.json"
  );
  if (!file) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(file.content);
  } catch {
    diagnostics.push({ ...error("functions.json must contain valid JSON."), path: "functions.json" });
    return undefined;
  }
  if (!isRecord(raw)) {
    diagnostics.push({ ...error("functions.json must contain one JSON object."), path: "functions.json" });
    return undefined;
  }
  const keys = [
    "useOntologyApiNames",
    "enableModelFunctions",
    "enableModelGraphFunctions",
    "enableDiscoverImproperOntologyAccess",
    "enableQueries",
    "enableModelMetadata",
    "useDeploymentApiNames",
    "enableVectorProperties",
    "enableTimeSeriesProperties",
    "enableExternalSystems",
    "enableMediaReferenceProperties"
  ] as const;
  const configuration = {} as CodeBuildFunctionsConfiguration;
  for (const key of keys) {
    const value = raw[key];
    if (value !== undefined && typeof value !== "boolean") {
      diagnostics.push({
        severity: "error",
        path: "functions.json",
        message: `functions.json ${key} must be a boolean.`
      });
    }
    configuration[key] = value === true;
  }
  return configuration;
}

function error(message: string): CodeDiagnostic {
  return { severity: "error", path: "resources.json", message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
