import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorOperation,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionStatus
} from "#shared/data-connection";
import { DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE, singleUseConnectorRequestBody } from "#shared/data-connection";
import type { ConnectorServiceDispatch } from "./service_client_adapter.js";
import type { DataConnectionConnectorExecutionOptions } from "./adapter.js";
import {
  CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES,
  readConnectorServiceSyncStream
} from "./connector_service_sync_stream.js";

export interface ConnectorServiceHttpTransportOptions {
  endpoint: string;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  expectedManifest?: Pick<DataConnectionConnectorManifest, "id" | "sourceTypeId">;
  maxResponseBytes?: number;
  maxSyncStreamBytes?: number;
  timeoutMs?: number;
  /**
   * Per-connector upper bound for a request timeout. Most connector services
   * stay on the platform default; large, stateful source snapshots may need a
   * longer bounded budget without changing every connector's safety limit.
   */
  maxTimeoutMs?: number;
  /** Exact HTTP origins trusted as isolated service-network peers. */
  trustedPlaintextOrigins?: string[];
  /**
   * How long a successful manifest probe stays cached for dispatches that do
   * not carry an abort signal. Short TTLs bound how long a redeployed
   * connector service can serve against a stale cached identity.
   */
  manifestCacheTtlMs?: number;
}

// Includes the envelope around the CAD connector's 10 MB inline payload.
const DEFAULT_CONNECTOR_SERVICE_MAX_RESPONSE_BYTES = 12 * 1024 * 1024;
const DEFAULT_CONNECTOR_SERVICE_TIMEOUT_MS = 15_000;
const DEFAULT_CONNECTOR_SERVICE_MAX_TIMEOUT_MS = 120_000;
const CONNECTOR_SERVICE_MANIFEST_CACHE_TTL_MS = 60_000;

export interface ConnectorServiceHealthResponse {
  ok: boolean;
  kind: "connector_service_health";
  generatedAt: string;
  connectorId: string;
  sourceTypeId: string;
  status: DataConnectionStatus;
  operations: DataConnectionConnectorOperation[];
  gaps: string[];
}

export interface ConnectorServiceManifestResponse {
  ok: true;
  kind: "connector_service_manifest";
  generatedAt: string;
  manifest: DataConnectionConnectorManifest;
}

export interface ConnectorServiceHttpClient {
  dispatch: ConnectorServiceDispatch;
  health(): Promise<ConnectorServiceHealthResponse | null>;
  manifest(): Promise<ConnectorServiceManifestResponse | null>;
}

export function createConnectorServiceHttpDispatch(
  options: ConnectorServiceHttpTransportOptions
): ConnectorServiceDispatch {
  return createConnectorServiceHttpClient(options).dispatch;
}

export function createConnectorServiceHttpClient(
  options: ConnectorServiceHttpTransportOptions
): ConnectorServiceHttpClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const headers = {
    "content-type": "application/json",
    ...(options.headers ?? {})
  };
  const maxResponseBytes = Math.max(1, Math.floor(options.maxResponseBytes ?? DEFAULT_CONNECTOR_SERVICE_MAX_RESPONSE_BYTES));
  const maxSyncStreamBytes = Math.max(
    1,
    Math.min(
      CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES,
      Math.floor(options.maxSyncStreamBytes ?? CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES)
    )
  );
  const maxTimeoutMs = Math.max(
    1,
    Math.floor(options.maxTimeoutMs ?? DEFAULT_CONNECTOR_SERVICE_MAX_TIMEOUT_MS)
  );
  const timeoutMs = Math.max(1, Math.min(maxTimeoutMs, Math.floor(options.timeoutMs ?? DEFAULT_CONNECTOR_SERVICE_TIMEOUT_MS)));
  if (!fetchImpl) {
    return {
      dispatch: (request) => transportFailureResponse(request, "connector.service.fetch_unavailable", "Global fetch is not available."),
      health: async () => null,
      manifest: async () => null
    };
  }

  let manifestPromise: Promise<ConnectorServiceManifestResponse | null> | undefined;
  let manifestFetchedAtMs = 0;
  let lastManifestFailureReason: string | undefined;
  const manifestCacheTtlMs = Math.max(0, Math.floor(options.manifestCacheTtlMs ?? CONNECTOR_SERVICE_MANIFEST_CACHE_TTL_MS));
  const recordManifestFailure = (reason: string) => { lastManifestFailureReason = reason; };
  const readManifest = async (executionOptions: DataConnectionConnectorExecutionOptions = {}) => {
    if (executionOptions.signal) {
      return fetchConnectorServiceManifest(options.endpoint, fetchImpl, headers, maxResponseBytes, timeoutMs, executionOptions);
    }
    if (!manifestPromise || Date.now() - manifestFetchedAtMs >= manifestCacheTtlMs) {
      manifestPromise = fetchConnectorServiceManifest(
        options.endpoint,
        fetchImpl,
        headers,
        maxResponseBytes,
        timeoutMs,
        {},
        recordManifestFailure,
        options.trustedPlaintextOrigins
      ).then((manifest) => {
        manifestFetchedAtMs = manifest ? Date.now() : 0;
        if (manifest) lastManifestFailureReason = undefined;
        return manifest;
      });
    }
    const manifest = await manifestPromise;
    if (!manifest) manifestPromise = undefined;
    return manifest;
  };

  return {
    dispatch: async (request, executionOptions = {}) => {
      const liveWrite = request.operation === "writeBackRecords" && request.dryRun === false;
      const syncManifest = request.operation === "runSync"
        ? await readManifest(executionOptions)
        : undefined;
      const manifestMismatch = await connectorServiceManifestMismatch(
        options.expectedManifest,
        () => syncManifest ? Promise.resolve(syncManifest) : readManifest(executionOptions),
        () => lastManifestFailureReason
      );
      if (manifestMismatch) {
        return transportFailureResponse(request, "connector.service.manifest_mismatch", manifestMismatch);
      }

      if (request.operation === "runSync") {
        if (syncManifest?.manifest.runtime.artifactTransport !== "platform_blob_ndjson_v1") {
          return transportFailureResponse(
            request,
            "connector.service.streaming_transport_required",
            "Connector service runSync is blocked until the manifest declares platform_blob_ndjson_v1."
          );
        }
        if (!executionOptions.artifactStore) {
          return transportFailureResponse(
            request,
            "connector.service.artifact_store_required",
            "Connector service streaming runSync requires the governed connector artifact store."
          );
        }
      }

      try {
        const outboundHeaders = request.operation === "runSync"
          ? { ...headers, accept: DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE }
          : headers;
        const payload = JSON.stringify(request);
        const dispatchFetch = () => fetchConnectorService(
          fetchImpl,
          connectorDispatchUrl(options.endpoint, options.trustedPlaintextOrigins),
          {
            method: "POST",
            ...(liveWrite ? singleUseConnectorRequestBody(payload, outboundHeaders) : { headers: outboundHeaders, body: payload })
          },
          timeoutMs,
          executionOptions.signal
        );
        // A lost reply can follow a successful mutation. Retry only repeatable requests.
        let response: Response;
        try {
          response = await dispatchFetch();
        } catch (fetchError) {
          if (liveWrite || request.operation === "runSync" || !isTransientNetworkError(fetchError)) throw fetchError;
          await new Promise((resolveRetry) => setTimeout(resolveRetry, TRANSPORT_RETRY_DELAY_MS));
          response = await dispatchFetch();
        }
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          return transportFailureResponse(
            request,
            "connector.service.http_error",
            `Connector service returned HTTP ${response.status}.`,
            liveWrite
          );
        }
        const body = request.operation === "runSync"
          ? await readConnectorServiceSyncResponse(
            response,
            executionOptions,
            maxResponseBytes,
            maxSyncStreamBytes,
            timeoutMs
          )
          : await readConnectorServiceJson(response, maxResponseBytes, timeoutMs);
        if (!isConnectorResponse(body, request)) {
          return transportFailureResponse(
            request,
            "connector.service.invalid_response",
            "Connector service returned an invalid connector response.",
            liveWrite
          );
        }
        return body;
      } catch (err) {
        return transportFailureResponse(
          request,
          "connector.service.request_failed",
          err instanceof Error ? err.message : "Connector service request failed.",
          liveWrite
        );
      }
    },
    health: () => fetchConnectorServiceHealth(
      options.endpoint,
      fetchImpl,
      headers,
      maxResponseBytes,
      timeoutMs,
      {},
      options.trustedPlaintextOrigins
    ),
    manifest: () => readManifest()
  };
}

async function readConnectorServiceSyncResponse(
  response: Response,
  executionOptions: DataConnectionConnectorExecutionOptions,
  maxLineBytes: number,
  maxTotalBytes: number,
  inactivityTimeoutMs: number
): Promise<DataConnectionConnectorRunSyncResponse> {
  const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Connector service runSync must return ${DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE}.`);
  }
  return readConnectorServiceSyncStream(response, {
    artifactStore: executionOptions.artifactStore!,
    inactivityTimeoutMs,
    maxLineBytes,
    maxTotalBytes,
    signal: executionOptions.signal
  });
}

export function connectorServiceUrl(
  endpoint: string,
  path: "/dispatch" | "/health" | "/manifest",
  trustedPlaintextOrigins: readonly string[] = []
): string {
  const trimmed = endpoint.trim();
  if (!trimmed) throw new Error("Connector service endpoint is required.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Connector service endpoint must be an absolute URL: ${trimmed}`);
  }
  // Connector dispatch payloads carry provider credentials; plaintext HTTP is
  // only acceptable for loopback-hosted local connector services.
  if (url.protocol !== "https:"
      && !isLoopbackConnectorServiceHost(url.hostname)
      && !isTrustedPlaintextConnectorServiceOrigin(url, trustedPlaintextOrigins)) {
    throw new Error("Connector service endpoint must use HTTPS except on loopback hosts.");
  }
  if (trimmed.endsWith(path)) return trimmed;
  return `${trimmed.replace(/\/+$/, "")}${path}`;
}

function isTrustedPlaintextConnectorServiceOrigin(url: URL, trustedOrigins: readonly string[]): boolean {
  if (url.protocol !== "http:") return false;
  return trustedOrigins.some((value) => {
    try {
      const trusted = new URL(value);
      return trusted.protocol === "http:"
        && !trusted.username
        && !trusted.password
        && trusted.pathname === "/"
        && !trusted.search
        && !trusted.hash
        && trusted.origin.toLowerCase() === url.origin.toLowerCase();
    } catch {
      return false;
    }
  });
}

function isLoopbackConnectorServiceHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return host === "localhost"
    || host.endsWith(".localhost")
    || host === "::1"
    || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(host);
}

export function connectorDispatchUrl(endpoint: string, trustedPlaintextOrigins: readonly string[] = []): string {
  return connectorServiceUrl(endpoint, "/dispatch", trustedPlaintextOrigins);
}

async function fetchConnectorServiceManifest(
  endpoint: string,
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  maxResponseBytes: number,
  timeoutMs: number,
  options: DataConnectionConnectorExecutionOptions = {},
  onFailure?: (reason: string) => void,
  trustedPlaintextOrigins: readonly string[] = []
): Promise<ConnectorServiceManifestResponse | null> {
  try {
    const response = await fetchConnectorService(
      fetchImpl,
      connectorServiceUrl(endpoint, "/manifest", trustedPlaintextOrigins),
      {
      method: "GET",
      headers
      },
      timeoutMs,
      options.signal
    );
    let body: unknown = null;
    let bodyError: string | undefined;
    try {
      body = await readConnectorServiceJson(response, maxResponseBytes, timeoutMs);
    } catch (error) {
      bodyError = error instanceof Error ? error.message : String(error);
      body = null;
    }
    if (!response.ok) onFailure?.(`manifest returned HTTP ${response.status}`);
    else if (!isConnectorServiceManifestResponse(body)) {
      onFailure?.(`manifest response failed validation${bodyError ? ` (${bodyError})` : ""}`);
    }
    return response.ok && isConnectorServiceManifestResponse(body) ? body : null;
  } catch (error) {
    onFailure?.(error instanceof Error ? error.message : String(error));
    return null;
  }
}

async function fetchConnectorServiceHealth(
  endpoint: string,
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  maxResponseBytes: number,
  timeoutMs: number,
  options: DataConnectionConnectorExecutionOptions = {},
  trustedPlaintextOrigins: readonly string[] = []
): Promise<ConnectorServiceHealthResponse | null> {
  try {
    const response = await fetchConnectorService(
      fetchImpl,
      connectorServiceUrl(endpoint, "/health", trustedPlaintextOrigins),
      {
      method: "GET",
      headers
      },
      timeoutMs,
      options.signal
    );
    const body = await readConnectorServiceJson(response, maxResponseBytes, timeoutMs).catch(() => null);
    return response.ok && isConnectorServiceHealthResponse(body) ? body : null;
  } catch {
    return null;
  }
}

async function fetchConnectorService(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) abortFromCaller();
  else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(
    () => controller.abort(new Error(`Connector service request timed out after ${timeoutMs}ms.`)),
    timeoutMs
  );
  timeout.unref?.();
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Connector service redirects are not allowed.");
    }
    return response;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}

const CONNECTOR_SERVICE_BODY_INACTIVITY_MIN_MS = 1_000;
const CONNECTOR_SERVICE_BODY_INACTIVITY_MAX_MS = 10 * 60 * 1_000;
const TRANSPORT_RETRY_DELAY_MS = 200;
const TRANSIENT_NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN"
]);

function isTransientNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const errnoException = error as NodeJS.ErrnoException;
  if (errnoException.code && TRANSIENT_NETWORK_ERROR_CODES.has(errnoException.code)) return true;
  // undici wraps socket failures as TypeError: fetch failed (cause carries code)
  const cause = (error as { cause?: unknown }).cause as NodeJS.ErrnoException | undefined;
  return error.name === "TypeError" && !!cause?.code && TRANSIENT_NETWORK_ERROR_CODES.has(cause.code);
}

function bodyInactivityTimeoutMs(timeoutMs: number): number {
  return Math.min(
    CONNECTOR_SERVICE_BODY_INACTIVITY_MAX_MS,
    Math.max(CONNECTOR_SERVICE_BODY_INACTIVITY_MIN_MS, Math.floor(timeoutMs))
  );
}

async function readConnectorServiceJson(response: Response, maxBytes: number, timeoutMs: number): Promise<unknown> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Connector service response exceeded ${maxBytes} bytes.`);
  }
  if (!response.body) return null;
  const reader = response.body.getReader();
  const inactivityTimeoutMs = bodyInactivityTimeoutMs(timeoutMs);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let inactivity: ReturnType<typeof setTimeout> | undefined;
  try {
    while (true) {
      const { done, value } = await Promise.race([
        reader.read(),
        new Promise<never>((_resolve, reject) => {
          inactivity = setTimeout(
            () => reject(new Error(`Connector service response body made no progress for ${inactivityTimeoutMs}ms.`)),
            inactivityTimeoutMs
          );
          inactivity.unref?.();
        })
      ]);
      if (done) break;
      if (inactivity) clearTimeout(inactivity);
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Connector service response exceeded ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    if (inactivity) clearTimeout(inactivity);
    reader.releaseLock();
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(body)) as unknown;
}

async function connectorServiceManifestMismatch(
  expectedManifest: ConnectorServiceHttpTransportOptions["expectedManifest"],
  readManifest: () => Promise<ConnectorServiceManifestResponse | null>,
  failureReason?: () => string | undefined
): Promise<string | null> {
  if (!expectedManifest) return null;
  const response = await readManifest();
  if (!response) {
    const reason = failureReason?.();
    return `Connector service manifest could not be read before dispatch.${reason ? ` Last failure: ${reason}.` : ""}`;
  }
  const actual = response.manifest;
  if (actual.id !== expectedManifest.id || actual.sourceTypeId !== expectedManifest.sourceTypeId) {
    return `Connector service manifest mismatch: expected ${expectedManifest.id}/${expectedManifest.sourceTypeId}, received ${actual.id}/${actual.sourceTypeId}.`;
  }
  return null;
}

function isConnectorServiceManifestResponse(value: unknown): value is ConnectorServiceManifestResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<ConnectorServiceManifestResponse>;
  const manifest = response.manifest as Partial<DataConnectionConnectorManifest> | undefined;
  return response.ok === true
    && response.kind === "connector_service_manifest"
    && typeof response.generatedAt === "string"
    && !!manifest
    && typeof manifest.id === "string"
    && typeof manifest.sourceTypeId === "string"
    && Array.isArray(manifest.operations);
}

function isConnectorServiceHealthResponse(value: unknown): value is ConnectorServiceHealthResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<ConnectorServiceHealthResponse>;
  return response.kind === "connector_service_health"
    && typeof response.ok === "boolean"
    && typeof response.generatedAt === "string"
    && typeof response.connectorId === "string"
    && typeof response.sourceTypeId === "string"
    && typeof response.status === "string"
    && Array.isArray(response.operations)
    && Array.isArray(response.gaps);
}

function isConnectorResponse(value: unknown, request: DataConnectionConnectorRequest): value is DataConnectionConnectorResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<DataConnectionConnectorResponse>;
  return response.kind === "data_connection_connector_response"
    && response.connectorId === request.connectorId
    && response.sourceTypeId === request.sourceTypeId
    && response.operation === request.operation
    && Array.isArray(response.diagnostics)
    && typeof response.ok === "boolean";
}

function transportFailureResponse(
  request: DataConnectionConnectorRequest,
  code: string,
  message: string,
  outcomeUncertain = false
): DataConnectionConnectorResponse {
  const base = {
    ok: false,
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    diagnostics: [{
      severity: "error" as const,
      code,
      message
    }]
  };

  switch (request.operation) {
    case "testConnection":
      return {
        ...base,
        operation: "testConnection",
        status: "blocked",
        summary: message
      } satisfies DataConnectionConnectorTestConnectionResponse;
    case "discoverSources":
      return {
        ...base,
        operation: "discoverSources",
        sources: []
      } satisfies DataConnectionConnectorDiscoverSourcesResponse;
    case "inspectSchema":
      return {
        ...base,
        operation: "inspectSchema",
        schema: []
      } satisfies DataConnectionConnectorInspectSchemaResponse;
    case "previewRecords":
      return {
        ...base,
        operation: "previewRecords",
        fields: [],
        rows: [],
        rowCount: 0,
        masked: true
      } satisfies DataConnectionConnectorPreviewRecordsResponse;
    case "planSync":
      return {
        ...base,
        operation: "planSync",
        plans: []
      } satisfies DataConnectionConnectorPlanSyncResponse;
    case "runSync":
      return {
        ...base,
        operation: "runSync",
        runs: []
      } satisfies DataConnectionConnectorRunSyncResponse;
    case "writeBackRecords":
      return {
        ...base,
        operation: "writeBackRecords",
        action: request.action,
        dryRun: request.dryRun ?? true,
        writes: request.records.map((record) => ({
          ...(record.recordId ? { recordId: record.recordId } : {}),
          objectRef: request.objectRef,
          status: "blocked",
          dryRun: request.dryRun ?? true,
          ...(outcomeUncertain ? { outcomeUncertain: true } : {}),
          detail: message,
          blockers: [message]
        }))
      } satisfies DataConnectionConnectorWriteBackResponse;
  }
}
