import type { SourceConnectionMode, SourceSetupCredentialModeId, SourceType } from "../domain/sourceCreationModel";

export const SOURCE_BLUEPRINT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export type SourceBlueprintImportPreview = {
  sourceId: string;
  sourceName: string;
  sourceTypeId: string;
  connectionMode: SourceConnectionMode;
  credentialMode: SourceSetupCredentialModeId;
  connectionFieldValues: Record<string, string>;
  summary: {
    endpoint: string;
    apiRoot: string;
    paginationMode: string;
    recordProjection: string;
    pageSize: number;
    maxPages: number;
    expectedRecords?: number;
    expectedPages?: number;
    targetObjectTypeId?: string;
  };
  warnings: string[];
};

export function parseSourceBlueprintImport(
  text: string,
  options: {
    projectId: string;
    sourceType: SourceType;
    existingSourceIds?: string[];
    existingSourceNames?: string[];
  }
): SourceBlueprintImportPreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Source blueprint is not valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("Source blueprint must be a JSON object.");
  if (parsed.schemaVersion !== 1) throw new Error("Source blueprint schemaVersion must be 1.");

  const projectId = stringValue(parsed.projectId);
  if (projectId !== options.projectId) {
    throw new Error(`Source blueprint belongs to project ${projectId || "(missing)"}, not ${options.projectId}.`);
  }
  const sourceTypeId = stringValue(parsed.sourceTypeId);
  if (sourceTypeId !== options.sourceType.id) {
    throw new Error(`Source blueprint requires source type ${sourceTypeId || "(missing)"}, not ${options.sourceType.id}.`);
  }
  const contract = options.sourceType.configuration;
  if (!contract) throw new Error(`Source type ${sourceTypeId} does not publish a configuration contract.`);

  const sourceId = stringValue(parsed.sourceId);
  if (!/^source-[a-z0-9][a-z0-9-]{7,127}$/i.test(sourceId)) throw new Error("Source blueprint sourceId is invalid.");
  const sourceName = stringValue(parsed.sourceName);
  if (!sourceName) throw new Error("Source blueprint sourceName is required.");
  const existingIds = new Set((options.existingSourceIds ?? []).map((value) => value.toLowerCase()));
  const existingNames = new Set((options.existingSourceNames ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean));
  const sourceIdSlug = sourceId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if ([...existingIds].some((id) => id === sourceId.toLowerCase() || id.endsWith(`-${sourceIdSlug}`))) {
    throw new Error(`Source ${sourceId} already exists in the current project; import will not overwrite it.`);
  }
  if (existingNames.has(sourceName.toLowerCase())) {
    throw new Error(`Source named ${sourceName} already exists in the current project; import will not overwrite it.`);
  }

  const connectionMode = stringValue(parsed.connectionMode);
  if (connectionMode !== "direct" && connectionMode !== "agent") {
    throw new Error("Source blueprint connectionMode must be direct or agent.");
  }
  if (!contract.connectionModes.includes(connectionMode)) {
    throw new Error(`Source type ${sourceTypeId} does not support ${connectionMode} connections.`);
  }
  const credentialMode = stringValue(parsed.credentialMode);
  if (!contract.credentialModes.some((mode) => mode.id === credentialMode)) {
    throw new Error(`Source type ${sourceTypeId} does not support credential mode ${credentialMode || "(missing)"}.`);
  }

  const policy = isRecord(parsed.policy) ? parsed.policy : {};
  if (policy.readOnly !== true) throw new Error("Source blueprint must explicitly declare readOnly=true.");
  if (policy.productionWriteback === true) throw new Error("Source blueprint cannot enable production writeback.");
  if (policy.credentialSecretsIncluded !== false) {
    throw new Error("Source blueprint must declare that it contains no credential secrets.");
  }

  if (!isRecord(parsed.configuration)) throw new Error("Source blueprint configuration is required.");
  const fieldsByKey = new Map(contract.fields.map((field) => [field.key, field]));
  const unknownKeys = Object.keys(parsed.configuration).filter((key) => !fieldsByKey.has(key));
  if (unknownKeys.length) throw new Error(`Source blueprint contains unknown configuration fields: ${unknownKeys.join(", ")}.`);
  const connectionFieldValues = Object.fromEntries(Object.entries(parsed.configuration).map(([key, value]) => {
    if (typeof value !== "string") throw new Error(`Source blueprint field ${key} must be a string.`);
    return [key, value.trim()];
  }));
  const missing = contract.fields.filter((field) => field.required && !connectionFieldValues[field.key]);
  if (missing.length) throw new Error(`Source blueprint is missing required fields: ${missing.map((field) => field.key).join(", ")}.`);
  for (const [key, value] of Object.entries(connectionFieldValues)) {
    const field = fieldsByKey.get(key);
    if (field?.type === "select" && field.options?.length && !field.options.includes(value)) {
      throw new Error(`Source blueprint field ${key} has unsupported value ${value}.`);
    }
  }

  const endpoint = connectionFieldValues.endpoint ?? "";
  let endpointUrl: URL;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error("Source blueprint endpoint must be an absolute URL.");
  }
  if (endpointUrl.protocol !== "https:") throw new Error("Imported REST Source blueprints must use HTTPS.");
  if (endpointUrl.username || endpointUrl.password) throw new Error("Source blueprint endpoint cannot embed credentials.");
  if (endpointUrl.pathname !== "/" || endpointUrl.search || endpointUrl.hash) {
    throw new Error("Source blueprint endpoint must contain only the HTTPS origin; use apiRoot for the request path.");
  }
  const allowedOrigin = stringValue(policy.allowedOrigin);
  if (!allowedOrigin || endpointUrl.origin !== allowedOrigin) {
    throw new Error(`Source blueprint allowedOrigin must exactly match ${endpointUrl.origin}.`);
  }
  const apiRoot = connectionFieldValues.apiRoot ?? "";
  if (apiRoot && (!apiRoot.startsWith("/") || apiRoot.startsWith("//"))) {
    throw new Error("Source blueprint apiRoot must be a same-origin relative path.");
  }
  validatePathParameters(apiRoot, connectionFieldValues.pathParameters);
  validateQueryParameters(connectionFieldValues.queryParameters);
  const pageSize = boundedInteger(connectionFieldValues.pageSize, "pageSize", 1, 1_000);
  const maxPages = boundedInteger(connectionFieldValues.maxPages, "maxPages", 1, 100);
  boundedInteger(connectionFieldValues.previewLimit, "previewLimit", 1, 1_000);
  if (connectionFieldValues.maxObservationAgeMinutes) {
    boundedInteger(connectionFieldValues.maxObservationAgeMinutes, "maxObservationAgeMinutes", 1, 43_200);
  }
  boundedInteger(connectionFieldValues.timeoutMs, "timeoutMs", 250, 30_000);

  const expected = isRecord(parsed.expectedSnapshot) ? parsed.expectedSnapshot : {};
  const expectedRecords = optionalInteger(expected.records, "expectedSnapshot.records");
  const expectedPages = optionalInteger(expected.pages, "expectedSnapshot.pages");
  if (expected.truncated === true) throw new Error("Source blueprint cannot accept a truncated expected snapshot.");
  const targetObjectTypeId = stringValue(expected.targetObjectTypeId);
  const warnings: string[] = [];
  if (expectedRecords === undefined) warnings.push("Expected record count is not declared; verify the live total before mapping.");
  if (credentialMode !== "none") {
    warnings.push("The blueprint declares an authentication mode but contains no secret; enter the credential in the platform secret boundary before saving.");
  }
  warnings.push("Import only pre-fills the Source wizard. Review the configuration and explicitly save before any network request or sync.");

  return {
    sourceId,
    sourceName,
    sourceTypeId,
    connectionMode,
    credentialMode,
    connectionFieldValues,
    summary: {
      endpoint: endpointUrl.origin,
      apiRoot,
      paginationMode: connectionFieldValues.paginationMode || "single",
      recordProjection: connectionFieldValues.recordProjection || "none",
      pageSize,
      maxPages,
      ...(expectedRecords !== undefined ? { expectedRecords } : {}),
      ...(expectedPages !== undefined ? { expectedPages } : {}),
      ...(targetObjectTypeId ? { targetObjectTypeId } : {})
    },
    warnings
  };
}

function validatePathParameters(apiRoot: string, value: string | undefined): void {
  const placeholders = [...apiRoot.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map((match) => match[1]);
  if (!value) {
    if (placeholders.length) throw new Error(`Source blueprint pathParameters is required for: ${placeholders.join(", ")}.`);
    return;
  }
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new Error("Source blueprint pathParameters must contain valid JSON."); }
  if (!isRecord(parsed)) throw new Error("Source blueprint pathParameters must be a JSON object.");
  const names = Object.keys(parsed);
  for (const name of names) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error(`Source blueprint path parameter ${name} is invalid.`);
    const parameter = parsed[name];
    if (["string", "number", "boolean"].includes(typeof parameter)) continue;
    if (!isRecord(parameter) || parameter.dynamic !== "current_datetime"
      || typeof parameter.timeZone !== "string"
      || !["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd"].includes(String(parameter.format))) {
      throw new Error(`Source blueprint path parameter ${name} must be a scalar or governed current_datetime value.`);
    }
    try { new Intl.DateTimeFormat("en", { timeZone: parameter.timeZone }); } catch {
      throw new Error(`Source blueprint path parameter ${name} has an invalid IANA timeZone.`);
    }
  }
  const missing = placeholders.filter((name) => !(name in parsed));
  const unused = names.filter((name) => !placeholders.includes(name));
  if (missing.length) throw new Error(`Source blueprint pathParameters is missing: ${missing.join(", ")}.`);
  if (unused.length) throw new Error(`Source blueprint has unused pathParameters: ${unused.join(", ")}.`);
}

function validateQueryParameters(value: string | undefined): void {
  if (!value) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Source blueprint queryParameters must contain valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("Source blueprint queryParameters must be a JSON object.");
}

function boundedInteger(value: string | undefined, label: string, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`Source blueprint ${label} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function optionalInteger(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || Number(value) < 0) throw new Error(`${label} must be a non-negative integer.`);
  return Number(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
