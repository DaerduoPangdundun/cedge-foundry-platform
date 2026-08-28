import { isIP } from "node:net";
import type { DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import {
  dataConnectionSourceNetworkRoute,
  type DataConnectionSourceNetworkRoute
} from "../../egress/source_network_route.js";

const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_PAGE_SIZE = 100;
const DEFAULT_MAX_PAGES = 10;
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_PAGE_SIZE = 5_000;
export const DEFAULT_REST_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const MAX_REST_MAX_RESPONSE_BYTES = 256 * 1024 * 1024;
export const DEFAULT_REST_MAX_TOTAL_RESPONSE_BYTES = 64 * 1024 * 1024;
export const MAX_REST_MAX_TOTAL_RESPONSE_BYTES = 1024 * 1024 * 1024;
export const DEFAULT_REST_MAX_RECORD_BYTES = 4 * 1024 * 1024;
export const MAX_REST_MAX_RECORD_BYTES = 8 * 1024 * 1024;
export const DEFAULT_REST_MAX_RECORDS = 10_000;
export const MAX_REST_MAX_RECORDS = 100_000;

export type RestApiPaginationMode = "single" | "offset" | "next_link";
export type RestApiRecordProjection = "none" | "station_readings" | "geojson_features";
export type RestApiResponseFormat = "json" | "csv" | "xml";
export type RestApiCsvDelimiter = "," | "\t" | ";" | "|" | "^";
export type RestApiTextEncoding = "auto" | "utf8" | "utf16le" | "utf16be" | "windows1252" | "big5";
export type RestApiCsvEncoding = RestApiTextEncoding;
export type RestApiXmlEncoding = RestApiTextEncoding;
export type RestApiMissingIdentityPolicy = "error" | "skip";
export type RestApiRecordFilterOperator = "equals" | "in";

export interface RestApiRecordFilter {
  path: string;
  operator: RestApiRecordFilterOperator;
  values: Array<string | number | boolean>;
  caseSensitive: boolean;
}

export interface RestApiProjectCredential {
  apiKey?: string;
  consumerKey?: string;
  consumerSecret?: string;
}

export interface RestApiOAuth2ClientCredentials {
  tokenUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

export interface RestApiSourceConfig {
  sourceId: string;
  sourceName: string;
  requestUrl?: string;
  publicEndpoint?: string;
  /** Optional governed semantic binding for the materialized snapshot. */
  targetObjectTypeId?: string;
  /** Response format is declared by the source contract; CSV is parsed into records without source-specific code. */
  responseFormat: RestApiResponseFormat;
  /** Optional delimiter override for CSV; omitted means the header is inspected. */
  csvDelimiter?: RestApiCsvDelimiter;
  /** Optional character encoding override for CSV; auto detects UTF byte-order marks. */
  csvEncoding?: RestApiCsvEncoding;
  /** 1-based row containing CSV field names; defaults to the first row. */
  csvHeaderRow: number;
  /** Optional compatibility mode for CSV files that wrap each complete row in one pair of quotes. */
  csvWholeRowQuoted?: boolean;
  /** Optional character encoding override for XML; auto detects UTF byte-order marks. */
  xmlEncoding?: RestApiXmlEncoding;
  /** Maximum response size permitted for this governed source. */
  maxResponseBytes: number;
  /** Maximum cumulative decoded response bytes permitted across every page in one governed read. */
  maxTotalResponseBytes: number;
  /** Maximum serialized bytes retained for one record or one bounded projection state. */
  maxRecordBytes: number;
  /** Maximum records materialized by one governed snapshot. */
  maxRecords: number;
  /** Optional source field populated from the configured primary key paths for semantic object identity. */
  recordIdentityField?: string;
  /** Policy for source rows that cannot satisfy the configured identity paths. */
  missingIdentityPolicy: RestApiMissingIdentityPolicy;
  recordsPath?: string;
  /** Optional dot path to the object containing semantic fields inside each source record. */
  recordFieldsPath?: string;
  /** Governed client-side allowlist filters applied before identity and materialization. */
  recordFilters: RestApiRecordFilter[];
  /** Ordered dot paths that form the source-owned record identity. Empty means deterministic content identity. */
  primaryKeyPaths: string[];
  recordProjection: RestApiRecordProjection;
  totalPath?: string;
  nextLinkPath?: string;
  paginationMode: RestApiPaginationMode;
  offsetParameter: string;
  limitParameter: string;
  pageSize: number;
  maxPages: number;
  previewLimit: number;
  timeoutMs: number;
  minimumRequestIntervalMs: number;
  maxObservationAgeMinutes?: number;
  headers: Record<string, string>;
  oauth2?: RestApiOAuth2ClientCredentials;
  networkRoute: DataConnectionSourceNetworkRoute | null;
  diagnostics: string[];
}

export function restApiProjectCredential(value: string | null): RestApiProjectCredential | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "";
    const consumerKey = typeof parsed.consumerKey === "string" ? parsed.consumerKey.trim() : "";
    const consumerSecret = typeof parsed.consumerSecret === "string" ? parsed.consumerSecret.trim() : "";
    return apiKey || (consumerKey && consumerSecret)
      ? {
          ...(apiKey ? { apiKey } : {}),
          ...(consumerKey && consumerSecret ? { consumerKey, consumerSecret } : {})
        }
      : null;
  } catch {
    return null;
  }
}

export function restApiSourceConfigFromProject(
  configuration: Record<string, string>,
  credential: RestApiProjectCredential | null,
  options: {
    sourceId: string;
    sourceName: string;
    credentialMode: string;
    egressPolicyId: string;
    connectionMode: "direct" | "agent";
    policy?: DataConnectionNetworkEgressPolicy;
    attachedBy?: string;
    now?: Date;
  }
): RestApiSourceConfig {
  const diagnostics: string[] = [];
  const requestUrl = restApiRequestUrl(configuration, diagnostics, options.now ?? new Date());
  const targetObjectTypeId = ontologyObjectTypeId(configuration.targetObjectTypeId, diagnostics);
  const responseFormat = responseFormatValue(configuration.responseFormat, diagnostics);
  const csvDelimiter = csvDelimiterValue(configuration.csvDelimiter, diagnostics);
  const csvEncoding = csvEncodingValue(configuration.csvEncoding, diagnostics);
  const csvHeaderRow = csvHeaderRowValue(configuration.csvHeaderRow, diagnostics);
  const csvWholeRowQuoted = csvWholeRowQuotedValue(configuration.csvWholeRowQuoted, diagnostics);
  const xmlEncoding = xmlEncodingValue(configuration.xmlEncoding, diagnostics);
  const maxResponseBytes = maxResponseBytesValue(configuration.maxResponseBytes, diagnostics);
  const maxTotalResponseBytes = maxTotalResponseBytesValue(configuration.maxTotalResponseBytes, diagnostics);
  const maxRecordBytes = maxRecordBytesValue(configuration.maxRecordBytes, diagnostics);
  const maxRecords = maxRecordsValue(configuration.maxRecords, diagnostics);
  const paginationMode = paginationModeValue(configuration.paginationMode, diagnostics);
  const apiKeyHeader = headerName(configuration.apiKeyHeader, diagnostics);
  const primaryKeyPaths = primaryKeyPathList(configuration.primaryKeyPaths, diagnostics);
  const recordFilters = recordFilterList(configuration.recordFiltersJson, diagnostics);
  const recordIdentityField = recordIdentityFieldValue(configuration.recordIdentityField, primaryKeyPaths, diagnostics);
  const missingIdentityPolicy = missingIdentityPolicyValue(configuration.missingIdentityPolicy, diagnostics);
  if (options.credentialMode === "apiKey" && !credential?.apiKey) {
    diagnostics.push("An API key is required by the selected credential mode but no source-scoped key is configured.");
  }
  if (options.credentialMode === "oauth2ClientCredentials"
    && (!credential?.consumerKey || !credential.consumerSecret)) {
    diagnostics.push("OAuth2 client credentials require a source-scoped Consumer Key and Consumer Secret.");
  }
  const oauth2 = options.credentialMode === "oauth2ClientCredentials" && requestUrl
    && credential?.consumerKey && credential.consumerSecret
    ? oauth2ClientCredentials(configuration, requestUrl, {
        consumerKey: credential.consumerKey,
        consumerSecret: credential.consumerSecret
      }, diagnostics)
    : undefined;
  const policy = options.policy ?? (requestUrl
    ? exactRestApiEgressPolicy({
        policyId: options.egressPolicyId,
        url: requestUrl,
        connectionMode: options.connectionMode,
        createdBy: options.attachedBy
      })
    : undefined);
  let networkRoute: DataConnectionSourceNetworkRoute | null = null;
  if (requestUrl && policy) {
    try {
      networkRoute = dataConnectionSourceNetworkRoute({
        sourceId: options.sourceId,
        url: requestUrl,
        policy,
        allowedProtocols: ["http", "https"],
        attachedBy: options.attachedBy
      });
    } catch (error) {
      diagnostics.push(errorMessage(error));
    }
  }
  if (requestUrl && !networkRoute) {
    diagnostics.push("No active exact-destination network egress route is available for this REST API source.");
  }
  return {
    sourceId: options.sourceId,
    sourceName: options.sourceName,
    requestUrl,
    publicEndpoint: requestUrl,
    ...(targetObjectTypeId ? { targetObjectTypeId } : {}),
    responseFormat,
    ...(csvDelimiter ? { csvDelimiter } : {}),
    ...(csvEncoding !== "auto" ? { csvEncoding } : {}),
    csvHeaderRow,
    ...(csvWholeRowQuoted ? { csvWholeRowQuoted } : {}),
    ...(xmlEncoding !== "auto" ? { xmlEncoding } : {}),
    maxResponseBytes,
    maxTotalResponseBytes,
    maxRecordBytes,
    maxRecords,
    ...(recordIdentityField ? { recordIdentityField } : {}),
    missingIdentityPolicy,
    recordsPath: pathValue(configuration.recordsPath),
    recordFieldsPath: pathValue(configuration.recordFieldsPath),
    primaryKeyPaths,
    recordFilters,
    recordProjection: recordProjectionValue(configuration.recordProjection, diagnostics),
    totalPath: pathValue(configuration.totalPath),
    nextLinkPath: pathValue(configuration.nextLinkPath),
    paginationMode,
    offsetParameter: parameterName(configuration.offsetParameter, "offset", diagnostics),
    limitParameter: parameterName(configuration.limitParameter, "limit", diagnostics),
    pageSize: boundedInteger(configuration.pageSize, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE),
    maxPages: boundedInteger(configuration.maxPages, DEFAULT_MAX_PAGES, 1, 100),
    previewLimit: boundedInteger(configuration.previewLimit, DEFAULT_PREVIEW_LIMIT, 1, 200),
    timeoutMs: boundedInteger(configuration.timeoutMs, DEFAULT_TIMEOUT_MS, 250, 30_000),
    minimumRequestIntervalMs: boundedInteger(configuration.minimumRequestIntervalMs, 0, 0, 60_000),
    maxObservationAgeMinutes: optionalBoundedInteger(configuration.maxObservationAgeMinutes, 1, 43_200, diagnostics),
    headers: options.credentialMode === "apiKey" && credential?.apiKey && apiKeyHeader
      ? { [apiKeyHeader]: credential.apiKey }
      : {},
    ...(oauth2 ? { oauth2 } : {}),
    networkRoute,
    diagnostics: unique(diagnostics)
  };
}

function responseFormatValue(value: string | undefined, diagnostics: string[]): RestApiResponseFormat {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === "json") return "json";
  if (normalized === "csv" || normalized === "xml") return normalized;
  diagnostics.push("REST API response format must be json, csv, or xml.");
  return "json";
}

function csvDelimiterValue(value: string | undefined, diagnostics: string[]): RestApiCsvDelimiter | undefined {
  const normalized = value === "\\t" ? "\t" : value?.trim();
  if (!normalized || normalized === "auto") return undefined;
  if ([",", "\t", ";", "|", "^"].includes(normalized)) return normalized as RestApiCsvDelimiter;
  diagnostics.push("REST API CSV delimiter must be comma, tab, semicolon, pipe, or caret.");
  return undefined;
}

function csvEncodingValue(value: string | undefined, diagnostics: string[]): RestApiCsvEncoding {
  const normalized = value?.trim().toLowerCase() || "auto";
  if (normalized === "auto" || normalized === "utf8" || normalized === "utf16le" || normalized === "utf16be" || normalized === "windows1252" || normalized === "big5") {
    return normalized;
  }
  diagnostics.push("REST API CSV encoding must be auto, utf8, utf16le, utf16be, windows1252, or big5.");
  return "auto";
}

function csvHeaderRowValue(value: string | undefined, diagnostics: string[]): number {
  if (!value?.trim()) return 1;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 1_000) return parsed;
  diagnostics.push("REST API CSV header row must be an integer between 1 and 1000.");
  return 1;
}

function csvWholeRowQuotedValue(value: string | undefined, diagnostics: string[]): boolean {
  const normalized = value?.trim().toLowerCase() || "false";
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  diagnostics.push("REST API CSV whole-row quoted mode must be true or false.");
  return false;
}

function xmlEncodingValue(value: string | undefined, diagnostics: string[]): RestApiXmlEncoding {
  const normalized = value?.trim().toLowerCase() || "auto";
  if (normalized === "auto" || normalized === "utf8" || normalized === "utf16le" || normalized === "utf16be" || normalized === "windows1252" || normalized === "big5") {
    return normalized;
  }
  diagnostics.push("REST API XML encoding must be auto, utf8, utf16le, utf16be, windows1252, or big5.");
  return "auto";
}

function maxResponseBytesValue(value: string | undefined, diagnostics: string[]): number {
  if (!value?.trim()) return DEFAULT_REST_MAX_RESPONSE_BYTES;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 1 * 1024 * 1024 && parsed <= MAX_REST_MAX_RESPONSE_BYTES) return parsed;
  diagnostics.push(`REST API maximum response bytes must be an integer between ${1 * 1024 * 1024} and ${MAX_REST_MAX_RESPONSE_BYTES}.`);
  return DEFAULT_REST_MAX_RESPONSE_BYTES;
}

function maxTotalResponseBytesValue(value: string | undefined, diagnostics: string[]): number {
  if (!value?.trim()) return DEFAULT_REST_MAX_TOTAL_RESPONSE_BYTES;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 1 * 1024 * 1024 && parsed <= MAX_REST_MAX_TOTAL_RESPONSE_BYTES) return parsed;
  diagnostics.push(`REST API maximum total response bytes must be an integer between ${1 * 1024 * 1024} and ${MAX_REST_MAX_TOTAL_RESPONSE_BYTES}.`);
  return DEFAULT_REST_MAX_TOTAL_RESPONSE_BYTES;
}

function maxRecordBytesValue(value: string | undefined, diagnostics: string[]): number {
  if (!value?.trim()) return DEFAULT_REST_MAX_RECORD_BYTES;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 64 * 1024 && parsed <= MAX_REST_MAX_RECORD_BYTES) return parsed;
  diagnostics.push(`REST API maximum record bytes must be an integer between ${64 * 1024} and ${MAX_REST_MAX_RECORD_BYTES}.`);
  return DEFAULT_REST_MAX_RECORD_BYTES;
}

function maxRecordsValue(value: string | undefined, diagnostics: string[]): number {
  if (!value?.trim()) return DEFAULT_REST_MAX_RECORDS;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_REST_MAX_RECORDS) return parsed;
  diagnostics.push(`REST API maximum records must be an integer between 1 and ${MAX_REST_MAX_RECORDS}.`);
  return DEFAULT_REST_MAX_RECORDS;
}

function recordIdentityFieldValue(
  value: string | undefined,
  primaryKeyPaths: string[],
  diagnostics: string[]
): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/u.test(normalized)) {
    diagnostics.push("REST API record identity field must start with a letter and contain only letters, numbers, or underscores.");
    return undefined;
  }
  if (!primaryKeyPaths.length) {
    diagnostics.push("REST API record identity field requires configured primary key paths.");
    return undefined;
  }
  if (primaryKeyPaths.some((path) => path.trim() === normalized)) {
    diagnostics.push("REST API record identity field must not overwrite a configured primary key source field.");
    return undefined;
  }
  return normalized;
}

function missingIdentityPolicyValue(
  value: string | undefined,
  diagnostics: string[]
): RestApiMissingIdentityPolicy {
  const normalized = value?.trim().toLowerCase() || "error";
  if (normalized === "error" || normalized === "skip") return normalized;
  diagnostics.push("REST API missing identity policy must be error or skip.");
  return "error";
}

function ontologyObjectTypeId(value: string | undefined, diagnostics: string[]): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  if (/^[A-Za-z][A-Za-z0-9_.-]*$/u.test(normalized)) return normalized;
  diagnostics.push("REST API target Object type ID must start with a letter and contain only letters, numbers, dot, underscore, or dash.");
  return undefined;
}

function primaryKeyPathList(value: string | undefined, diagnostics: string[]): string[] {
  const trimmed = value?.trim();
  if (!trimmed) return [];
  let values: unknown[];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(parsed)) throw new Error("not an array");
      values = parsed;
    } catch {
      diagnostics.push("REST API primary key paths must be a comma-separated list or a JSON string array.");
      return [];
    }
  } else {
    values = trimmed.split(",");
  }
  const paths = unique(values
    .map((item) => typeof item === "string" ? item.trim() : "")
    .filter(Boolean));
  if (paths.length !== values.length) {
    diagnostics.push("REST API primary key paths must contain unique non-empty dot paths.");
  }
  return paths;
}

function recordFilterList(value: string | undefined, diagnostics: string[]): RestApiRecordFilter[] {
  const trimmed = value?.trim();
  if (!trimmed) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    diagnostics.push("REST API governed record filters must be a valid JSON array.");
    return [];
  }
  if (!Array.isArray(parsed) || parsed.length > 20) {
    diagnostics.push("REST API governed record filters must be a JSON array containing at most 20 filters.");
    return [];
  }
  const filters: RestApiRecordFilter[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      diagnostics.push("Every REST API governed record filter must be an object.");
      continue;
    }
    const candidate = item as Record<string, unknown>;
    const path = typeof candidate.path === "string" ? candidate.path.trim() : "";
    const operator = candidate.operator === "equals" || candidate.operator === "in" ? candidate.operator : undefined;
    const rawValues = operator === "equals" && candidate.value !== undefined
      ? [candidate.value]
      : Array.isArray(candidate.values) ? candidate.values : [];
    const values = rawValues.filter((entry): entry is string | number | boolean =>
      typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean"
    );
    if (!path || !operator || values.length !== rawValues.length || values.length < 1 || values.length > 100) {
      diagnostics.push("Every REST API governed record filter requires path, equals/in operator, and 1-100 scalar value(s).");
      continue;
    }
    filters.push({
      path,
      operator,
      values,
      caseSensitive: candidate.caseSensitive === true
    });
  }
  return filters;
}

function oauth2ClientCredentials(
  configuration: Record<string, string>,
  requestUrl: string,
  credential: Required<Pick<RestApiProjectCredential, "consumerKey" | "consumerSecret">>,
  diagnostics: string[]
): RestApiOAuth2ClientCredentials | undefined {
  try {
    const request = new URL(requestUrl);
    const token = new URL(configuration.tokenEndpoint?.trim() || "/oauth2/token", request.origin);
    if (token.origin !== request.origin || token.username || token.password || token.protocol !== "https:") {
      diagnostics.push("OAuth2 token endpoint must be an HTTPS URL on the same origin as the API request.");
      return undefined;
    }
    token.hash = "";
    return {
      tokenUrl: token.toString(),
      consumerKey: credential.consumerKey,
      consumerSecret: credential.consumerSecret
    };
  } catch {
    diagnostics.push("OAuth2 token endpoint is not a valid URL.");
    return undefined;
  }
}

function restApiRequestUrl(
  configuration: Record<string, string>,
  diagnostics: string[],
  now: Date
): string | undefined {
  const endpoint = configuration.endpoint?.trim();
  if (!endpoint) {
    diagnostics.push("REST API endpoint is required.");
    return undefined;
  }
  try {
    const base = new URL(endpoint);
    if (base.protocol !== "https:" && base.protocol !== "http:") {
      diagnostics.push("REST API endpoint must use HTTP or HTTPS.");
      return undefined;
    }
    if (base.username || base.password) {
      diagnostics.push("REST API endpoint must not embed credentials in the URL.");
      return undefined;
    }
    base.hash = "";
    const apiRoot = renderedApiRoot(configuration.apiRoot?.trim(), configuration.pathParameters, now, diagnostics);
    if (diagnostics.length) return undefined;
    const request = joinedApiUrl(base, apiRoot, diagnostics);
    if (!request) return undefined;
    const parameters = queryParameters(configuration.queryParameters, diagnostics);
    for (const [key, values] of Object.entries(parameters)) {
      request.searchParams.delete(key);
      for (const value of values) request.searchParams.append(key, value);
    }
    return request.toString();
  } catch {
    diagnostics.push("REST API endpoint is not a valid URL.");
    return undefined;
  }
}

function renderedApiRoot(
  apiRoot: string | undefined,
  rawParameters: string | undefined,
  now: Date,
  diagnostics: string[]
): string | undefined {
  if (!apiRoot) return apiRoot;
  const placeholders = [...apiRoot.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map((match) => match[1]);
  if (!placeholders.length) {
    if (rawParameters?.trim()) diagnostics.push("Path parameters were configured but the API path has no named placeholders.");
    return apiRoot;
  }
  const parameters = pathParameters(rawParameters, now, diagnostics);
  let rendered = apiRoot;
  for (const name of new Set(placeholders)) {
    const value = parameters[name];
    if (value === undefined) {
      diagnostics.push(`API path placeholder {${name}} requires a path parameter.`);
      continue;
    }
    rendered = rendered.replaceAll(`{${name}}`, encodeURIComponent(value));
  }
  const unused = Object.keys(parameters).filter((name) => !placeholders.includes(name));
  if (unused.length) diagnostics.push(`Unused path parameters: ${unused.join(", ")}.`);
  return diagnostics.length ? undefined : rendered;
}

function pathParameters(
  value: string | undefined,
  now: Date,
  diagnostics: string[]
): Record<string, string> {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    const result: Record<string, string> = {};
    for (const [rawName, rawValue] of Object.entries(parsed)) {
      const name = rawName.trim();
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error(`invalid name ${rawName}`);
      if (["string", "number", "boolean"].includes(typeof rawValue)) {
        result[name] = String(rawValue);
        continue;
      }
      if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) throw new Error(`invalid value for ${name}`);
      const dynamic = rawValue as Record<string, unknown>;
      if (dynamic.dynamic !== "current_datetime") throw new Error(`unsupported dynamic value for ${name}`);
      const timeZone = typeof dynamic.timeZone === "string" ? dynamic.timeZone.trim() : "";
      const format = typeof dynamic.format === "string" ? dynamic.format.trim() : "";
      result[name] = currentDateTimeValue(now, timeZone, format);
    }
    return result;
  } catch (error) {
    diagnostics.push(`Path parameters must be a JSON object containing scalar values or governed current_datetime values: ${errorMessage(error)}`);
    return {};
  }
}

function currentDateTimeValue(now: Date, timeZone: string, format: string): string {
  if (!timeZone) throw new Error("current_datetime requires an IANA timeZone");
  if (format !== "yyyy-MM-dd HH:mm:ss" && format !== "yyyy-MM-dd") {
    throw new Error("current_datetime format must be yyyy-MM-dd HH:mm:ss or yyyy-MM-dd");
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(format.includes("HH") ? {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23" as const
    } : {})
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((candidate) => candidate.type === type)?.value ?? "";
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  return format === "yyyy-MM-dd" ? date : `${date} ${part("hour")}:${part("minute")}:${part("second")}`;
}

function joinedApiUrl(base: URL, apiRoot: string | undefined, diagnostics: string[]): URL | undefined {
  if (!apiRoot) return new URL(base);
  try {
    const baseForRelativePath = new URL(base);
    if (!baseForRelativePath.pathname.endsWith("/")) baseForRelativePath.pathname += "/";
    const joined = new URL(apiRoot, baseForRelativePath);
    if (joined.origin !== base.origin) {
      diagnostics.push("REST API root must remain on the endpoint origin.");
      return undefined;
    }
    if (joined.username || joined.password) {
      diagnostics.push("REST API root must not embed credentials in the URL.");
      return undefined;
    }
    joined.hash = "";
    return joined;
  } catch {
    diagnostics.push("REST API root is not a valid relative or same-origin URL.");
    return undefined;
  }
}

function queryParameters(value: string | undefined, diagnostics: string[]): Record<string, string[]> {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    const result: Record<string, string[]> = {};
    for (const [rawKey, rawValue] of Object.entries(parsed)) {
      const key = rawKey.trim();
      if (!key || !/^[A-Za-z0-9_.~-]+$/.test(key)) throw new Error(`invalid key ${rawKey}`);
      const values = Array.isArray(rawValue) ? rawValue : [rawValue];
      if (!values.every((item) => item === null || ["string", "number", "boolean"].includes(typeof item))) {
        throw new Error(`invalid value for ${key}`);
      }
      result[key] = values.filter((item) => item !== null).map(String);
    }
    return result;
  } catch {
    diagnostics.push("Query parameters must be a JSON object containing only scalar values or scalar arrays.");
    return {};
  }
}

function exactRestApiEgressPolicy(input: {
  policyId: string;
  url: string;
  connectionMode: "direct" | "agent";
  createdBy?: string;
}): DataConnectionNetworkEgressPolicy | undefined {
  try {
    const url = new URL(input.url);
    const protocol = url.protocol === "http:" ? "http" as const : url.protocol === "https:" ? "https" as const : null;
    if (!protocol) return undefined;
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    const port = url.port ? Number.parseInt(url.port, 10) : protocol === "https" ? 443 : 80;
    if (!hostname || !Number.isInteger(port)) return undefined;
    return {
      kind: "data_connection_network_egress_policy",
      policyId: input.policyId,
      name: `${hostname}:${port} project REST API`,
      mode: input.connectionMode === "agent" ? "agent_proxy" : "direct_egress",
      status: "active",
      address: { type: isIP(hostname) ? "ip" : "dns", value: hostname },
      ports: { from: port, to: port },
      protocols: [protocol],
      agentIds: [],
      tcpLevelAllowlisting: true,
      markings: ["project-configured", "read-only"],
      importers: { actors: [], groups: [] },
      createdAt: new Date().toISOString(),
      ...(input.createdBy ? { createdBy: input.createdBy } : {})
    };
  } catch {
    return undefined;
  }
}

function paginationModeValue(value: string | undefined, diagnostics: string[]): RestApiPaginationMode {
  const normalized = value?.trim() || "single";
  if (normalized === "single" || normalized === "offset" || normalized === "next_link") return normalized;
  diagnostics.push("Pagination mode must be single, offset, or next_link.");
  return "single";
}

function recordProjectionValue(value: string | undefined, diagnostics: string[]): RestApiRecordProjection {
  const normalized = value?.trim() || "none";
  if (normalized === "none" || normalized === "station_readings" || normalized === "geojson_features") return normalized;
  diagnostics.push("Record projection must be none, station_readings, or geojson_features.");
  return "none";
}

function headerName(value: string | undefined, diagnostics: string[]): string | undefined {
  const normalized = value?.trim() || "X-API-Key";
  if (/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(normalized)
    && !["host", "content-length", "connection", "transfer-encoding"].includes(normalized.toLowerCase())) {
    return normalized;
  }
  diagnostics.push("API key header name is invalid or reserved.");
  return undefined;
}

function parameterName(value: string | undefined, fallback: string, diagnostics: string[]): string {
  const normalized = value?.trim() || fallback;
  if (/^[A-Za-z0-9_.~-]+$/.test(normalized)) return normalized;
  diagnostics.push(`Pagination parameter ${normalized} is invalid; ${fallback} will be used.`);
  return fallback;
}

function pathValue(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function boundedInteger(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function optionalBoundedInteger(
  value: string | undefined,
  minimum: number,
  maximum: number,
  diagnostics: string[]
): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum) return parsed;
  diagnostics.push(`Maximum observation age must be an integer between ${minimum} and ${maximum} minutes.`);
  return undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unique(values: string[]): string[] {
  return values.filter((value, index) => Boolean(value) && values.indexOf(value) === index);
}
