import { createDataConnectionSourceFetch } from "../../egress/source_network_fetch.js";
import {
  DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES,
  readBoundedDataConnectionResponseJson
} from "../bounded_http_response.js";
import { DEFAULT_REST_MAX_RECORDS } from "./rest_connector_config.js";
import type { RestApiRecordFilter, RestApiSourceConfig } from "./rest_connector_config.js";
import {
  boundedRestApiErrorDetail,
  streamRestApiPageRecords,
  type RestApiPageRecordStreamState
} from "./rest_response_stream.js";

const MAX_RATE_LIMIT_RETRIES = 3;
const DEFAULT_RATE_LIMIT_DELAY_MS = 10_000;
const MAX_RATE_LIMIT_DELAY_MS = 30_000;
const OAUTH_EXPIRY_SKEW_MS = 60_000;
const oauthTokenCache = new Map<string, { accessToken: string; expiresAt: number }>();

interface RestApiPage {
  response: Response;
  signal: AbortSignal;
  dispose: () => void;
}

export const REST_API_MAX_IN_MEMORY_SAMPLE_RECORDS = 200;

export interface RestApiRecordSample {
  records: Array<Record<string, unknown>>;
  total: number;
  pages: number;
  totalResponseBytes: number;
  truncated: boolean;
  diagnostics: string[];
}

export interface RestApiRecordStreamState {
  total: number;
  pages: number;
  totalResponseBytes: number;
  emittedRecords: number;
  truncated: boolean;
  diagnostics: string[];
}

export async function loadBoundedRestApiRecordSample(
  config: RestApiSourceConfig,
  options: {
    limit: number;
    maxPages?: number;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  }
): Promise<RestApiRecordSample> {
  if (!Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > REST_API_MAX_IN_MEMORY_SAMPLE_RECORDS) {
    throw new Error(
      `REST API in-memory samples must contain between 1 and ${REST_API_MAX_IN_MEMORY_SAMPLE_RECORDS} records; bulk reads require the reference-backed stream.`
    );
  }
  const state = createRestApiRecordStreamState();
  const records: Array<Record<string, unknown>> = [];
  for await (const record of streamRestApiRecords(config, options, state)) records.push(record);
  return {
    records,
    total: state.total,
    pages: state.pages,
    totalResponseBytes: state.totalResponseBytes,
    truncated: state.truncated,
    diagnostics: state.diagnostics
  };
}

export function createRestApiRecordStreamState(): RestApiRecordStreamState {
  return {
    total: 0,
    pages: 0,
    totalResponseBytes: 0,
    emittedRecords: 0,
    truncated: false,
    diagnostics: []
  };
}

export async function* streamRestApiRecords(
  config: RestApiSourceConfig,
  options: {
    limit?: number;
    maxPages?: number;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  } = {},
  state: RestApiRecordStreamState = createRestApiRecordStreamState()
): AsyncGenerator<Record<string, unknown>> {
  if (!config.requestUrl || !config.networkRoute || config.diagnostics.length) {
    throw new Error(config.diagnostics.join(" ") || "REST API source is not executable.");
  }
  const fetchImpl = options.fetchImpl ?? createDataConnectionSourceFetch({
    connectorId: `platform.rest-api.instance.${config.sourceId}`,
    route: config.networkRoute,
    maxResponseBytes: config.maxResponseBytes
  });
  const maxRecords = Math.max(1, Math.min(options.limit ?? config.maxRecords ?? DEFAULT_REST_MAX_RECORDS, config.maxRecords ?? DEFAULT_REST_MAX_RECORDS));
  const maxPages = Math.max(1, Math.min(options.maxPages ?? config.maxPages, config.maxPages));
  const diagnostics: string[] = [];
  let total: number | undefined;
  let filteredTotal = 0;
  let pages = 0;
  let totalResponseBytes = 0;
  let nextUrl: URL | undefined = new URL(config.requestUrl);
  const configuredOrigin = nextUrl.origin;
  let hasMore = false;
  const seenUrls = new Set<string>();
  let lastRequestAt = 0;

  let emittedRecords = 0;
  while (nextUrl && pages < maxPages && emittedRecords < maxRecords) {
    if (seenUrls.has(nextUrl.toString())) throw new Error("REST API pagination returned a repeated page URL.");
    seenUrls.add(nextUrl.toString());
    if (config.paginationMode === "offset") {
      nextUrl.searchParams.set(config.limitParameter, String(Math.min(config.pageSize, maxRecords - emittedRecords)));
      if (!nextUrl.searchParams.has(config.offsetParameter)) nextUrl.searchParams.set(config.offsetParameter, "0");
    }
    if (lastRequestAt) {
      await abortableDelay(Math.max(0, config.minimumRequestIntervalMs - (Date.now() - lastRequestAt)), options.signal);
    }
    const headers = await requestHeaders(fetchImpl, config, options.signal);
    const pageState: RestApiPageRecordStreamState = {
      responseBytes: 0,
      sourceRecordCount: 0
    };
    let pageOverflow = false;
    try {
      const page = await fetchPage(fetchImpl, nextUrl, config, headers, options.signal);
      try {
        page.signal.throwIfAborted();
        if (page.response.status >= 300 && page.response.status < 400) {
          await page.response.body?.cancel().catch(() => undefined);
          throw new Error(`REST API redirected the governed request (${page.response.status}); redirects must be configured as a new exact endpoint.`);
        }
        if (!page.response.ok) {
          const detail = clip(await boundedRestApiErrorDetail(page.response).catch(() => ""), 240);
          throw new Error(`REST API request failed with HTTP ${page.response.status}${detail ? `: ${detail}` : "."}`);
        }
        for await (const sourceRecord of streamRestApiPageRecords(
          page.response,
          config,
          config.maxTotalResponseBytes - totalResponseBytes,
          pageState
        )) {
          page.signal.throwIfAborted();
          const normalized = normalizedRecord(projectRecordFields(sourceRecord, config.recordFieldsPath));
          if (!matchesRestApiRecordFilters(normalized, config.recordFilters)) continue;
          filteredTotal += 1;
          if (emittedRecords < maxRecords) {
            emittedRecords += 1;
            yield normalized;
          } else {
            pageOverflow = true;
          }
        }
        page.signal.throwIfAborted();
      } catch (error) {
        if (page.signal.aborted) throw new Error("REST API request timed out or was aborted.");
        throw error;
      } finally {
        page.dispose();
        if (!page.response.bodyUsed) await page.response.body?.cancel().catch(() => undefined);
      }
    } catch (error) {
      const pageNumber = pages + 1;
      const offset = config.paginationMode === "offset"
        ? ` offset ${integerQueryValue(nextUrl, config.offsetParameter)}`
        : "";
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`REST API page ${pageNumber}${offset} failed: ${clip(reason, 220)}`);
    }
    lastRequestAt = Date.now();
    pages += 1;
    totalResponseBytes += pageState.responseBytes;
    total = pageState.total ?? total;
    hasMore = pageOverflow;

    if (config.paginationMode === "next_link") {
      const link = pageState.nextLink;
      if (!link) {
        nextUrl = undefined;
        hasMore = false;
      } else {
        const resolved: URL = new URL(link, nextUrl);
        if (resolved.origin !== configuredOrigin) {
          throw new Error("REST API pagination next_link must remain on the configured origin.");
        }
        if (resolved.username || resolved.password) {
          throw new Error("REST API pagination next_link must not contain URL credentials.");
        }
        nextUrl = resolved;
        hasMore = true;
      }
      continue;
    }
    if (config.paginationMode === "offset") {
      const currentOffset = integerQueryValue(nextUrl, config.offsetParameter);
      const consumed = pageState.sourceRecordCount;
      if (!consumed || (typeof total === "number" && currentOffset + consumed >= total) || consumed < config.pageSize) {
        nextUrl = undefined;
        hasMore = false;
      } else {
        nextUrl = new URL(nextUrl);
        nextUrl.searchParams.set(config.offsetParameter, String(currentOffset + consumed));
        hasMore = true;
      }
      continue;
    }
    nextUrl = undefined;
    hasMore = pageOverflow;
    if (emittedRecords >= maxRecords) break;
  }

  if (pages === maxPages && hasMore) diagnostics.push(`REST API snapshot stopped at the configured ${maxPages}-page limit.`);
  const resolvedTotal = config.recordFilters.length
    ? filteredTotal
    : typeof total === "number" ? total : emittedRecords;
  if (config.recordFilters.length) {
    diagnostics.push(`Applied ${config.recordFilters.length} governed client-side record filter(s).`);
  }
  state.total = resolvedTotal;
  state.pages = pages;
  state.totalResponseBytes = totalResponseBytes;
  state.emittedRecords = emittedRecords;
  state.truncated = hasMore || resolvedTotal > emittedRecords;
  state.diagnostics = diagnostics;
}

export function matchesRestApiRecordFilters(
  record: Record<string, unknown>,
  filters: RestApiRecordFilter[]
): boolean {
  return filters.every((filter) => {
    const actual = recordValue(record, filter.path);
    return filter.values.some((expected) => filterValueEquals(actual, expected, filter.caseSensitive));
  });
}

function filterValueEquals(actual: unknown, expected: string | number | boolean, caseSensitive: boolean): boolean {
  if (typeof actual === "string" && typeof expected === "string") {
    return caseSensitive ? actual === expected : actual.toLocaleLowerCase("en-US") === expected.toLocaleLowerCase("en-US");
  }
  return actual === expected;
}

function recordValue(record: Record<string, unknown>, path: string): unknown {
  if (Object.hasOwn(record, path)) return record[path];
  let current: unknown = record;
  for (const segment of path.split(".").map((item) => item.trim()).filter(Boolean)) {
    if (Array.isArray(current) && /^\d+$/u.test(segment)) current = current[Number(segment)];
    else if (current && typeof current === "object" && !Array.isArray(current)) current = (current as Record<string, unknown>)[segment];
    else return undefined;
  }
  return current;
}

async function fetchPage(
  fetchImpl: typeof fetch,
  url: URL,
  config: RestApiSourceConfig,
  headers: Record<string, string>,
  externalSignal?: AbortSignal
): Promise<RestApiPage> {
  let rateLimitRetries = 0;
  let authenticationRetries = 0;
  let requestHeadersForAttempt = headers;
  while (true) {
    const result = await fetchPageAttempt(fetchImpl, url, config, requestHeadersForAttempt, externalSignal);
    if (result.response.status === 401 && config.oauth2 && authenticationRetries < 1) {
      await result.response.body?.cancel().catch(() => undefined);
      result.dispose();
      authenticationRetries += 1;
      oauthTokenCache.delete(oauthTokenCacheKey(config));
      requestHeadersForAttempt = await requestHeaders(fetchImpl, config, externalSignal);
      continue;
    }
    if (result.response.status !== 429 || rateLimitRetries >= MAX_RATE_LIMIT_RETRIES) {
      return result;
    }
    await result.response.body?.cancel().catch(() => undefined);
    result.dispose();
    rateLimitRetries += 1;
    await abortableDelay(rateLimitDelayMs(result.response), externalSignal);
  }
}

async function fetchPageAttempt(
  fetchImpl: typeof fetch,
  url: URL,
  config: RestApiSourceConfig,
  headers: Record<string, string>,
  externalSignal?: AbortSignal
): Promise<RestApiPage> {
  externalSignal?.throwIfAborted();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  timeout.unref?.();
  const abort = () => controller.abort();
  const dispose = () => {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abort);
  };
  externalSignal?.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: responseAcceptHeader(config.responseFormat), ...headers },
      redirect: "manual",
      signal: controller.signal
    });
    return { response, signal: controller.signal, dispose };
  } catch (error) {
    dispose();
    if (controller.signal.aborted) throw new Error("REST API request timed out or was aborted.");
    throw error;
  }
}

async function requestHeaders(
  fetchImpl: typeof fetch,
  config: RestApiSourceConfig,
  signal?: AbortSignal
): Promise<Record<string, string>> {
  signal?.throwIfAborted();
  if (!config.oauth2) return config.headers;
  const cacheKey = oauthTokenCacheKey(config);
  const cached = oauthTokenCache.get(cacheKey);
  if (cached && cached.expiresAt - OAUTH_EXPIRY_SKEW_MS > Date.now()) {
    return { ...config.headers, authorization: `Bearer ${cached.accessToken}` };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  timeout.unref?.();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const basic = Buffer.from(`${config.oauth2.consumerKey}:${config.oauth2.consumerSecret}`, "utf8").toString("base64");
    const response = await fetchImpl(config.oauth2.tokenUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Basic ${basic}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: "grant_type=client_credentials",
      redirect: "manual",
      signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`OAuth2 token request failed with HTTP ${response.status}.`);
    }
    const payload = await readBoundedDataConnectionResponseJson(
      response,
      DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES,
      "OAuth2 token"
    ) as Record<string, unknown>;
    controller.signal.throwIfAborted();
    const accessToken = typeof payload.access_token === "string" ? payload.access_token.trim() : "";
    const expiresIn = Number(payload.expires_in);
    if (!accessToken) throw new Error("OAuth2 token response did not contain an access_token.");
    oauthTokenCache.set(cacheKey, {
      accessToken,
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1_000 : 3_600_000)
    });
    return { ...config.headers, authorization: `Bearer ${accessToken}` };
  } catch (error) {
    if (controller.signal.aborted) throw new Error("OAuth2 token request timed out or was aborted.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function oauthTokenCacheKey(config: RestApiSourceConfig): string {
  if (!config.oauth2) return "";
  return `${config.oauth2.tokenUrl}:${config.oauth2.consumerKey}`;
}

function responseAcceptHeader(responseFormat: RestApiSourceConfig["responseFormat"]): string {
  if (responseFormat === "csv") return "text/csv, text/plain;q=0.9, */*;q=0.1";
  if (responseFormat === "xml") return "application/xml, text/xml, text/plain;q=0.9, */*;q=0.1";
  return "application/json";
}

function rateLimitDelayMs(response: Response): number {
  const retryAfter = response.headers.get("retry-after")?.trim();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RATE_LIMIT_DELAY_MS, Math.max(0, Math.ceil(seconds * 1_000)));
    }
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) {
      return Math.min(MAX_RATE_LIMIT_DELAY_MS, Math.max(0, date - Date.now()));
    }
  }
  return DEFAULT_RATE_LIMIT_DELAY_MS;
}

async function abortableDelay(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error("REST API request timed out or was aborted.");
  await new Promise<void>((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener("abort", abort);
      resolve();
    };
    const timeout = setTimeout(finish, delayMs);
    const abort = () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      reject(new Error("REST API request timed out or was aborted."));
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function valueAtPath(value: unknown, path: string): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)
    && Object.hasOwn(value as Record<string, unknown>, path)) {
    return (value as Record<string, unknown>)[path];
  }
  const segments = path.split(".").map((segment) => segment.trim()).filter(Boolean);
  let current = value;
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;
    if (["__proto__", "prototype", "constructor"].includes(segment)) {
      return undefined;
    }
    if (Array.isArray(current)) {
      if (!/^(0|[1-9]\d*)$/.test(segment)) return undefined;
      const index = Number(segment);
      if (!Number.isSafeInteger(index) || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!current || typeof current !== "object") return undefined;
    const object = current as Record<string, unknown>;
    const remainingPath = segments.slice(index).join(".");
    if (Object.hasOwn(object, remainingPath)) {
      current = object[remainingPath];
      break;
    }
    current = object[segment];
  }
  return current;
}

function normalizedRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : { value };
}

function projectRecordFields(value: unknown, path: string | undefined): unknown {
  if (!path) return value;
  const projected = valueAtPath(value, path);
  if (!projected || typeof projected !== "object" || Array.isArray(projected)) {
    throw new Error(`REST API record fields path ${path} did not resolve to an object.`);
  }
  return projected;
}

function integerQueryValue(url: URL, key: string): number {
  const parsed = Number(url.searchParams.get(key));
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function clip(value: string, limit: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > limit ? `${normalized.slice(0, limit - 3)}...` : normalized;
}
