import { setTimeout as delay } from "node:timers/promises";
import { Buffer } from "node:buffer";
import type {
  DataConnectionConnectorManifest,
  DataConnectionSchemaField
} from "#shared/data-connection";
import { singleUseConnectorRequestBody } from "#shared/data-connection";
import {
  CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
  CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson,
  readBoundedConnectorResponseText
} from "../../bounded_http_response.js";

export const CODEBEAMER_CONNECTOR_ID = "platform.codebeamer";
export const CODEBEAMER_SOURCE_TYPE_ID = "codebeamer-rest";
export const CODEBEAMER_SOURCE_ID = "source-codebeamer-rest";
export const CODEBEAMER_SYNC_ID = "sync-codebeamer-tracker-items";
export const CODEBEAMER_TRACE_SYNC_ID = "sync-codebeamer-traceability";

const DEFAULT_API_ROOT = "/api/v3";
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_SYNC_MAX_PAGES = 5;
const MAX_SYNC_MAX_PAGES = 1_000_000;

export const CODEBEAMER_FIELDS: DataConnectionSchemaField[] = [
  { name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 4, sourceField: "id" },
  { name: "Project", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "project" },
  { name: "Tracker", type: "CHAR", origin: "Codebeamer", linked: 3, sourceField: "tracker" },
  { name: "Type", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "type" },
  { name: "Name", type: "TEXT", origin: "Codebeamer", linked: 4, sourceField: "name" },
  { name: "Description", type: "TEXT", origin: "Codebeamer", linked: 3, nullable: true, sourceField: "description" },
  { name: "Status", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "status" },
  { name: "Priority", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "priority" },
  { name: "Assigned To", type: "CHAR", origin: "Codebeamer", linked: 1, sourceField: "assignedTo" },
  { name: "Created At", type: "DATETIME", origin: "Codebeamer", linked: 1, sourceField: "createdAt" },
  { name: "Modified At", type: "DATETIME", origin: "Codebeamer", linked: 1, sourceField: "modifiedAt" },
  { name: "Trace Link", type: "CHAR", origin: "Codebeamer", linked: 3, nullable: true, sourceField: "traceLink" },
  { name: "Upstream Links", type: "CHAR", origin: "Codebeamer", linked: 3, nullable: true, sourceField: "upstreamLinks" },
  { name: "Downstream Links", type: "CHAR", origin: "Codebeamer", linked: 3, nullable: true, sourceField: "downstreamLinks" },
  { name: "Related Links", type: "CHAR", origin: "Codebeamer", linked: 2, nullable: true, sourceField: "relatedLinks" },
  { name: "Trace Relation Types", type: "CHAR", origin: "Codebeamer", linked: 2, nullable: true, sourceField: "traceRelationTypes" },
  { name: "URL", type: "URI", origin: "Codebeamer", linked: 1, sourceField: "url" }
];

export const TRACEABILITY_SAMPLE_FIELDS: DataConnectionSchemaField[] = [
  { name: "Source Item ID", type: "CHAR", origin: "Codebeamer", linked: 4, sourceField: "sourceItemId" },
  { name: "Source Name", type: "TEXT", origin: "Codebeamer", linked: 3, sourceField: "sourceName" },
  { name: "Source Tracker", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "sourceTracker" },
  { name: "Direction", type: "CHAR", origin: "Codebeamer", linked: 3, sourceField: "direction" },
  { name: "Relation Type", type: "CHAR", origin: "Codebeamer", linked: 3, sourceField: "relationType" },
  { name: "Target Item ID", type: "CHAR", origin: "Codebeamer", linked: 4, sourceField: "targetItemId" },
  { name: "Target Name", type: "TEXT", origin: "Codebeamer", linked: 3, sourceField: "targetName" },
  { name: "Target Ref", type: "CHAR", origin: "Codebeamer", linked: 2, sourceField: "targetRef" }
];

export interface CodebeamerConnectorServiceConfig {
  baseUrl?: string;
  apiRoot: string;
  authMode?: "basic" | "bearer" | "form";
  username?: string;
  password?: string;
  token?: string;
  projectId?: string;
  trackerId?: string;
  trackerIds?: string[];
  syncModifiedSince?: string;
  writebackEnabled: boolean;
  timeoutMs: number;
  previewLimit: number;
  syncMaxPages: number;
}

export interface CodebeamerRuntimeOptions {
  config?: CodebeamerConnectorServiceConfig;
  fetch?: typeof fetch;
}

export type JsonRecord = Record<string, unknown>;

export interface CodebeamerTrackerTarget {
  trackerId: string;
  name?: string;
}

export interface CodebeamerPreviewItem {
  trackerId: string;
  item: JsonRecord;
}

export function codebeamerConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: CODEBEAMER_CONNECTOR_ID,
    sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
    name: "PTC Codebeamer",
    vendor: "PTC",
    family: "ALM and requirements",
    protocol: "REST",
    version: "0.1.0",
    status: "beta",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync", "governed_writeback"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: [
        {
          name: "baseUrl",
          label: "Codebeamer base URL",
          secret: false,
          required: true,
          description: "Codebeamer base URL, for example http://host:8080/cb or https://tenant.codebeamer.example.com."
        },
        {
          name: "authMode",
          label: "Authentication mode",
          secret: false,
          required: false,
          description: "Optional authentication mode: bearer, basic, or form for session-cookie login."
        },
        {
          name: "token",
          label: "REST token",
          secret: true,
          required: false,
          description: "Bearer token used by the connector service when configured."
        },
        {
          name: "username",
          label: "REST username",
          secret: false,
          required: false,
          description: "Basic authentication username when token auth is not used."
        },
        {
          name: "password",
          label: "REST password",
          secret: true,
          required: false,
          description: "Basic authentication password when token auth is not used."
        }
      ]
    },
    runtime: {
      placement: "connector_service",
      adapterId: CODEBEAMER_CONNECTOR_ID,
      artifactTransport: "platform_blob_ndjson_v1",
      serviceName: "codebeamer-connector-service",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "Runtime owns Codebeamer REST credentials and network access.",
        "The platform API dispatches connector operations through the service boundary."
      ]
    },
    tags: ["alm", "requirements", "traceability"],
    governance: {
      dataClassification: ["engineering", "requirements", "alm"],
      networkPolicy: "Runtime must reach Codebeamer REST from an approved network zone.",
      writebackPolicy: "Governed writeback. Dry-run is always available; live Codebeamer item create/update requires CODEBEAMER_ENABLE_WRITEBACK=true.",
      auditEvents: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync",
        "connector.writeBackRecords"
      ]
    }
  };
}

export function codebeamerServiceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): CodebeamerConnectorServiceConfig {
  return {
    baseUrl: normalizeBaseUrl(firstEnv(env, "CODEBEAMER_BASE_URL", "CB_BASE_URL")),
    apiRoot: firstEnv(env, "CODEBEAMER_API_ROOT") ?? DEFAULT_API_ROOT,
    authMode: codebeamerAuthMode(firstEnv(env, "CODEBEAMER_AUTH_MODE", "CB_AUTH_MODE")),
    username: firstEnv(env, "CODEBEAMER_USERNAME", "CB_USERNAME"),
    password: firstEnv(env, "CODEBEAMER_PASSWORD", "CB_PASSWORD"),
    token: firstEnv(env, "CODEBEAMER_TOKEN", "CB_TOKEN"),
    projectId: firstEnv(env, "CODEBEAMER_PROJECT_ID", "CB_PROJECT_ID"),
    trackerId: firstEnv(env, "CODEBEAMER_TRACKER_ID", "CB_TRACKER_ID"),
    trackerIds: trackerIdsFromEnv(env),
    syncModifiedSince: firstEnv(env, "CODEBEAMER_SYNC_MODIFIED_SINCE", "CB_SYNC_MODIFIED_SINCE"),
    writebackEnabled: truthyEnv(firstEnv(env, "CODEBEAMER_ENABLE_WRITEBACK", "CB_ENABLE_WRITEBACK")),
    timeoutMs: positiveInt(firstEnv(env, "CODEBEAMER_TIMEOUT_MS"), DEFAULT_TIMEOUT_MS),
    previewLimit: positiveInt(firstEnv(env, "CODEBEAMER_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT),
    syncMaxPages: Math.min(
      positiveInt(firstEnv(env, "CODEBEAMER_SYNC_MAX_PAGES"), DEFAULT_SYNC_MAX_PAGES),
      MAX_SYNC_MAX_PAGES
    )
  };
}


export class CodebeamerRestClient {
  constructor(
    private readonly config: CodebeamerConnectorServiceConfig,
    private readonly fetchImpl: typeof fetch,
    private readonly signal?: AbortSignal,
    private readonly session: { cookie: string | undefined } = { cookie: undefined }
  ) {}

  withSignal(signal?: AbortSignal): CodebeamerRestClient {
    return signal ? new CodebeamerRestClient(this.config, this.fetchImpl, signal, this.session) : this;
  }

  async get(path: string): Promise<JsonRecord> {
    return this.request("GET", path);
  }

  async post(path: string, body: JsonRecord): Promise<JsonRecord> {
    return this.request("POST", path, body);
  }

  async patch(path: string, body: JsonRecord): Promise<JsonRecord> {
    return this.request("PATCH", path, body);
  }

  async put(path: string, body: JsonRecord): Promise<JsonRecord> {
    return this.request("PUT", path, body);
  }

  private async request(method: "GET" | "POST" | "PATCH" | "PUT", path: string, body?: JsonRecord): Promise<JsonRecord> {
    const baseUrl = this.config.baseUrl;
    if (!baseUrl) throw new Error("CODEBEAMER_BASE_URL is not configured.");
    const authorization = authHeader(this.config);
    if (!authorization && !authConfigured(this.config)) {
      throw new Error("CODEBEAMER_TOKEN or CODEBEAMER_USERNAME/CODEBEAMER_PASSWORD is not configured.");
    }

    const url = codebeamerUrl(baseUrl, this.config.apiRoot, path);
    const maxAttempts = method === "GET" ? 4 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      this.signal?.throwIfAborted();
      if (formAuthEnabled(this.config)) await this.ensureSession();
      this.signal?.throwIfAborted();
      const controller = new AbortController();
      const signal = this.signal ? AbortSignal.any([this.signal, controller.signal]) : controller.signal;
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const headers = {
          accept: "application/json",
          "accept-language": "en_US",
          ...(authorization ? { authorization } : {}),
          ...(this.session.cookie ? { cookie: this.session.cookie } : {}),
          ...(body ? { "content-type": "application/json" } : {})
        };
        const response = await this.fetchImpl(url, {
          method,
          ...(method === "GET" ? { headers } : {
            ...singleUseConnectorRequestBody(body ? JSON.stringify(body) : "", headers),
            redirect: "error" as const
          }),
          signal
        });
        if (response.status === 429 && attempt < maxAttempts - 1) {
          await response.body?.cancel().catch(() => undefined);
          await delay(retryAfterMs(response.headers.get("retry-after")) ?? retryBackoffMs(attempt), undefined, { signal: this.signal });
          continue;
        }
        if (response.status === 401 && formAuthEnabled(this.config)) {
          this.session.cookie = undefined;
          if (attempt < maxAttempts - 1) {
            await response.body?.cancel().catch(() => undefined);
            continue;
          }
        }
        if (!response.ok) {
          throw new Error(await codebeamerHttpErrorMessage(response));
        }
        if (response.status === 204) return {};
        const parsed = await readBoundedConnectorResponseJson(
          response,
          CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
          "Codebeamer REST", { signal }
        );
        return isRecord(parsed) ? parsed : { value: parsed };
      } finally {
        clearTimeout(timeout);
      }
    }
    throw new Error("Codebeamer REST retry failed.");
  }

  private async ensureSession(): Promise<void> {
    if (this.session.cookie) return;
    if (!this.config.baseUrl) throw new Error("CODEBEAMER_BASE_URL is not configured.");
    if (!this.config.username || !this.config.password) {
      throw new Error("CODEBEAMER_USERNAME/CODEBEAMER_PASSWORD is required for Codebeamer form authentication.");
    }
    const controller = new AbortController();
    const signal = this.signal ? AbortSignal.any([this.signal, controller.signal]) : controller.signal;
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    timeout.unref?.();
    try {
      const login = await this.fetchImpl(codebeamerPageUrl(this.config.baseUrl, "/login"), {
        method: "GET",
        headers: { accept: "text/html" },
        signal
      });
      if (!login.ok) throw new Error(await codebeamerHttpErrorMessage(login));
      const loginCookie = cookieHeader(login.headers);
      const loginHtml = await readBoundedConnectorResponseText(
        login,
        CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
        "Codebeamer login page", { signal }
      );
      const csrf = csrfToken(loginHtml);
      const body = new URLSearchParams({
        user: this.config.username,
        password: this.config.password,
        targetURL: "/",
        ...(csrf ? { _csrf: csrf } : {})
      });
      const response = await this.fetchImpl(codebeamerPageUrl(this.config.baseUrl, "/login.spr"), {
        method: "POST",
        headers: {
          accept: "text/html,application/json",
          "content-type": "application/x-www-form-urlencoded",
          ...(loginCookie ? { cookie: loginCookie } : {}),
          ...(csrf ? { "x-csrf-token": csrf } : {})
        },
        body: body.toString(),
        signal
      });
      if (!response.ok) throw new Error(await codebeamerHttpErrorMessage(response));
      const responseCookie = cookieHeader(response.headers);
      await response.body?.cancel().catch(() => undefined);
      this.session.cookie = mergeCookieHeaders(loginCookie, responseCookie);
      if (!this.session.cookie) throw new Error("Codebeamer form authentication did not return a session cookie.");
    } finally {
      clearTimeout(timeout);
    }
  }

  async probeIdentity(): Promise<JsonRecord> {
    try {
      return await this.get("/users/self");
    } catch (error) {
      const projects = await this.get("/projects?pageSize=1");
      return {
        connectionProbe: "projects",
        projectCount: extractCollection(projects).length,
        usersSelfError: errorMessage(error)
      };
    }
  }
}

async function codebeamerHttpErrorMessage(response: Response): Promise<string> {
  const body = await readBoundedConnectorResponseText(
    response,
    CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
    "Codebeamer error"
  ).catch(() => "");
  const detail = compactHttpErrorBody(body);
  return `Codebeamer REST returned HTTP ${response.status}${detail ? `: ${detail}` : ""}.`;
}

function compactHttpErrorBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isRecord(parsed)) {
      const message = stringValue(parsed.message)
        ?? stringValue(parsed.error)
        ?? stringValue(parsed.detail)
        ?? stringValue(parsed.exception);
      if (message) return truncateErrorDetail(message);
    }
  } catch {
    // Fall back to the raw response text below.
  }
  return truncateErrorDetail(trimmed.replace(/\s+/g, " "));
}

function truncateErrorDetail(value: string): string {
  return value.length > 280 ? `${value.slice(0, 277)}...` : value;
}

function extractCollection(response: JsonRecord): JsonRecord[] {
  const candidates = [response.items, response.itemRefs, response.projects, response.trackers, response.fields, response.data, response.value];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter(isRecord);
  }
  return Array.isArray(response) ? response.filter(isRecord) : [];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  return value?.replace(/\/+$/, "");
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function truthyEnv(value: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(value ?? "");
}

function codebeamerAuthMode(value: string | undefined): CodebeamerConnectorServiceConfig["authMode"] {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "bearer" || normalized === "token") return "bearer";
  if (normalized === "basic") return "basic";
  if (normalized === "form" || normalized === "session") return "form";
  return undefined;
}

function trackerIdsFromEnv(env: NodeJS.ProcessEnv): string[] | undefined {
  const ids = uniqueStrings([
    ...(csvEnv(firstEnv(env, "CODEBEAMER_TRACKER_IDS", "CB_TRACKER_IDS")) ?? []),
    firstEnv(env, "CODEBEAMER_TRACKER_ID", "CB_TRACKER_ID")
  ]);
  return ids.length ? ids : undefined;
}

function csvEnv(value: string | undefined): string[] | undefined {
  const values = value?.split(",").map((entry) => entry.trim()).filter(Boolean);
  return values?.length ? values : undefined;
}

export function uniqueStrings(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 5000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - Date.now(), 5000));
  return undefined;
}

function retryBackoffMs(attempt: number): number {
  return Math.min(750 * 2 ** attempt, 5000);
}

function authHeader(config: CodebeamerConnectorServiceConfig): string | undefined {
  if (config.authMode === "form") return undefined;
  if (config.token && config.authMode !== "basic") return `Bearer ${config.token}`;
  if (config.username && config.password && config.authMode !== "bearer") {
    return `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}`;
  }
  return undefined;
}

function formAuthEnabled(config: CodebeamerConnectorServiceConfig): boolean {
  return config.authMode === "form";
}

export function authConfigured(config: CodebeamerConnectorServiceConfig): boolean {
  return Boolean(authHeader(config) || (formAuthEnabled(config) && config.username && config.password));
}

function codebeamerUrl(baseUrl: string, apiRoot: string, path: string): string {
  return `${baseUrl}${normalizeApiRoot(apiRoot)}${path.startsWith("/") ? path : `/${path}`}`;
}

function codebeamerPageUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

function normalizeApiRoot(value: string): string {
  const path = value.trim() || DEFAULT_API_ROOT;
  return path.startsWith("/") ? path.replace(/\/+$/, "") : `/${path.replace(/\/+$/, "")}`;
}

function csrfToken(html: string): string | undefined {
  return /csrfToken\s*=\s*"([^"]+)"/.exec(html)?.[1]
    ?? /name=["']_csrf["'][^>]*value=["']([^"']+)["']/.exec(html)?.[1];
}

function cookieHeader(headers: Headers): string | undefined {
  const raw = headers.get("set-cookie");
  if (!raw) return undefined;
  const cookies = raw.split(/,(?=[^;,]+=)/)
    .map((entry) => entry.split(";")[0]?.trim())
    .filter(Boolean);
  return cookies.length ? cookies.join("; ") : undefined;
}

function mergeCookieHeaders(...headers: Array<string | undefined>): string | undefined {
  const cookies = new Map<string, string>();
  for (const header of headers) {
    for (const cookie of header?.split(";") ?? []) {
      const trimmed = cookie.trim();
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      cookies.set(trimmed.slice(0, index), trimmed);
    }
  }
  return cookies.size ? Array.from(cookies.values()).join("; ") : undefined;
}
