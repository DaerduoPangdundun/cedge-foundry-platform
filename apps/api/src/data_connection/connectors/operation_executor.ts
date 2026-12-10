import { randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorResponse,
  DataConnectionOperationRecord,
  DataConnectionOperationRequest,
  DataConnectionOperationStatus,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionWebhook,
  DataConnectionWebhookDeliveryOutcome,
  DataConnectionWebhookExecutionPolicy
} from "#shared/data-connection";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../core/limits/platform_rate_limit.js";
import {
  createPlatformAuthExternalFetch,
  type PlatformAuthExternalAddress
} from "../../platform/identity/login/platform_auth_external_http.js";
import { dataConnectionScopeFromRecord } from "../scope/scope.js";
import {
  requireDataConnectionTenantScope,
  type DataConnectionProjectScope
} from "../scope/project_scope.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES,
  readBoundedDataConnectionResponseText
} from "./bounded_http_response.js";
import {
  connectorBudgetBlocker,
  createDataConnectionConnectorBudgetRuntime,
  type DataConnectionConnectorExecutionBudget
} from "./execution_budget.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";

export interface ConnectorOperationExecutorOptions {
  now?: () => string;
  randomId?: () => string;
  signal?: AbortSignal;
  budget?: DataConnectionConnectorExecutionBudget;
  rateLimits?: PlatformRateLimitService;
  webhookFetch?: typeof fetch;
  webhookResolve?: (hostname: string) => Promise<readonly PlatformAuthExternalAddress[]>;
  authorizeWebhookDispatch?: () => Promise<void>;
}

interface ConnectorOperationExecutionContext {
  now: () => string;
  randomId: () => string;
}

interface WebhookPayloadValidation {
  payload: Record<string, unknown>;
  body: string;
  bytes: number;
  diagnostics: string[];
  errors: string[];
}

interface WebhookRateLimitDecision {
  allowed: boolean;
  windowMs: number;
  maxRequests: number;
  remaining: number;
  resetAt: string;
  diagnostic?: string;
}

const fallbackWebhookRateLimits = createInMemoryPlatformRateLimitService();

export async function executeConnectorBackedDataConnectionOperation(
  registry: DataConnectionRegistryResponse,
  adapters: DataConnectionConnectorAdapter[],
  request: DataConnectionOperationRequest & DataConnectionProjectScope,
  options: ConnectorOperationExecutorOptions = {}
): Promise<DataConnectionOperationRecord | null> {
  if (request.operationType === "test_webhook") {
    return executeGovernedWebhookOperation(registry, request, options);
  }
  if (request.operationType === "function_source_request") {
    return executeFunctionSourceRequest(registry, request, options);
  }
  if (request.operationType !== "test_source") return null;
  const source = registry.sources.find((candidate) => candidate.id === String(request.targetId ?? "").trim());
  if (!source) return null;

  const instanceAdapter = adapters.find((adapter) => adapter.sourceIds?.includes(source.id));

  if (source.projectBindings?.some((binding) => binding.origin === "configured_source") && !source.health.configured && !instanceAdapter) {
    return runtimeUnboundConnectorOperationRecord(registry, request, source, {
      now: options.now ?? (() => new Date().toISOString()),
      randomId: options.randomId ?? randomUUID
    });
  }

  const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
  const adapter = instanceAdapter ?? connectorRegistry.findBySourceTypeId(source.kind);
  if (!adapter?.testConnection) return null;

  const budgetRuntime = createDataConnectionConnectorBudgetRuntime(options.budget, options.signal);
  let response: DataConnectionConnectorResponse;
  try {
    const budgetError = budgetRuntime.consumeConnectorCall();
    response = budgetError
      ? budgetExceededConnectorResponse(adapter, budgetError)
      : await adapter.testConnection({
          operation: "testConnection",
          connectorId: adapter.manifest.id,
          sourceTypeId: adapter.manifest.sourceTypeId,
          ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
          sourceId: source.id,
          ...(request.projectId ? { projectId: request.projectId } : {}),
          ...(request.resourceId ? { resourceId: request.resourceId } : {}),
          ...(request.resourceType ? { resourceType: request.resourceType } : {}),
          ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
        }, {
          signal: budgetRuntime.signal
        });
  } finally {
    budgetRuntime.dispose();
  }

  return connectorOperationRecord(registry, request, source, response, {
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID
  });
}

function runtimeUnboundConnectorOperationRecord(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  source: DataConnectionSource,
  context: ConnectorOperationExecutionContext
): DataConnectionOperationRecord {
  const createdAt = context.now();
  return {
    operationId: context.randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: request.operationType,
    targetKind: "source",
    targetId: source.id,
    targetName: source.name,
    sourceId: source.id,
    status: "blocked",
    detail: "Source configuration is saved, but its connector runtime is not bound.",
    diagnostics: [
      `Bind connector runtime configuration for source ${source.id} before testing this connection.`,
      "The platform-level connector adapter was not used for this source-scoped test."
    ],
    icon: "error",
    createdAt,
    finishedAt: createdAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  };
}

async function executeGovernedWebhookOperation(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  options: ConnectorOperationExecutorOptions
): Promise<DataConnectionOperationRecord | null> {
  const webhook = registry.webhooks.find((candidate) => candidate.id === String(request.targetId ?? "").trim());
  if (!webhook?.execution) return null;

  const context: ConnectorOperationExecutionContext = {
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID
  };
  const validation = validateWebhookPayload(webhook, request);
  const rateLimit = validation.errors.length
    ? undefined
    : await consumeWebhookRateLimit(webhook, request, context.now(), webhook.execution, options.rateLimits);
  const liveRequested = request.dryRun === false;
  const dryRun = !liveRequested || webhook.execution.dispatchMode !== "live";
  const dispatchBase = {
    dispatchMode: webhook.execution.dispatchMode,
    dryRun,
    deliveryOutcome: "not_sent" as const,
    method: webhook.execution.method,
    contentType: "application/json" as const,
    payloadBytes: validation.bytes,
    schemaValidated: validation.errors.length === 0,
    ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
    ...(rateLimit ? {
      rateLimit: {
        windowMs: rateLimit.windowMs,
        maxRequests: rateLimit.maxRequests,
        remaining: rateLimit.remaining,
        resetAt: rateLimit.resetAt
      }
    } : {})
  };
  if (validation.errors.length) {
    return webhookOperationRecord(registry, request, webhook, context, {
      status: "blocked",
      detail: validation.errors[0] ?? "Webhook request payload failed validation.",
      diagnostics: [...validation.errors, ...validation.diagnostics],
      icon: "error",
      webhookDispatch: dispatchBase
    });
  }
  if (rateLimit && !rateLimit.allowed) {
    return webhookOperationRecord(registry, request, webhook, context, {
      status: "blocked",
      detail: rateLimit.diagnostic ?? "Webhook rate limit exceeded.",
      diagnostics: [rateLimit.diagnostic ?? "Webhook rate limit exceeded.", ...webhook.guardrails],
      icon: "error",
      webhookDispatch: dispatchBase
    });
  }
  if (liveRequested && webhook.execution.dispatchMode !== "live") {
    return webhookOperationRecord(registry, request, webhook, context, {
      status: "blocked",
      detail: "Webhook policy allows dry-run validation only; live dispatch is not enabled.",
      diagnostics: ["Live dispatch requires an execution policy with dispatchMode live.", ...webhook.guardrails],
      icon: "error",
      webhookDispatch: dispatchBase
    });
  }
  if (dryRun) {
    return webhookOperationRecord(registry, request, webhook, context, {
      status: "completed",
      detail: `Webhook dry-run validated ${validation.bytes} byte JSON payload; no outbound HTTP request was sent.`,
      diagnostics: ["Dry-run mode prevented outbound HTTP dispatch.", ...validation.diagnostics, ...webhook.guardrails],
      icon: "exchange",
      webhookDispatch: dispatchBase
    });
  }
  if (webhook.execution.auth?.mode === "source_credential_ref") {
    return webhookOperationRecord(registry, request, webhook, context, {
      status: "blocked",
      detail: "Live webhook dispatch requires credential material resolution, which is not wired for generic webhooks.",
      diagnostics: ["Source credential refs are stored as secret references only; generic webhook dispatch will not read secret material.", ...webhook.guardrails],
      icon: "error",
      webhookDispatch: dispatchBase
    });
  }

  const dispatched = await dispatchLiveWebhook(webhook.execution, validation.body, request, options);
  return webhookOperationRecord(registry, request, webhook, context, {
    status: dispatched.status,
    detail: dispatched.detail,
    diagnostics: [...dispatched.diagnostics, ...webhook.guardrails],
    icon: dispatched.status === "blocked" ? "error" : "exchange",
    webhookDispatch: {
      ...dispatchBase,
      deliveryOutcome: dispatched.deliveryOutcome,
      statusCode: dispatched.statusCode,
      ...(dispatched.responseBody !== undefined ? { responseBody: dispatched.responseBody } : {})
    }
  });
}

function connectorOperationRecord(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  source: DataConnectionSource,
  response: DataConnectionConnectorResponse,
  context: ConnectorOperationExecutionContext
): DataConnectionOperationRecord {
  const createdAt = context.now();
  const status = operationStatusFromConnectorStatus(
    "status" in response ? response.status : response.ok ? "ready" : "blocked"
  );
  return {
    operationId: context.randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: request.operationType,
    targetKind: "source",
    targetId: source.id,
    targetName: source.name,
    sourceId: source.id,
    status,
    detail: connectorResponseDetail(response),
    diagnostics: response.diagnostics.map((diagnostic) => diagnostic.message),
    ...("healthEvidence" in response && response.healthEvidence
      ? { connectorHealthEvidence: response.healthEvidence }
      : {}),
    icon: status === "blocked" ? "error" : status === "queued" ? "time" : "pulse",
    createdAt,
    finishedAt: createdAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  };
}

function budgetExceededConnectorResponse(
  adapter: DataConnectionConnectorAdapter,
  error: Error
): DataConnectionConnectorResponse {
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: adapter.manifest.id,
    sourceTypeId: adapter.manifest.sourceTypeId,
    operation: "testConnection",
    status: "blocked",
    summary: connectorBudgetBlocker(error),
    diagnostics: [{
      severity: "error",
      code: "connector.execution_budget_exceeded",
      message: connectorBudgetBlocker(error)
    }]
  };
}

function operationStatusFromConnectorStatus(status: DataConnectionStatus): DataConnectionOperationStatus {
  if (status === "blocked") return "blocked";
  if (status === "planned") return "queued";
  return "completed";
}

function connectorResponseDetail(response: DataConnectionConnectorResponse): string {
  if ("summary" in response) return response.summary;
  const firstDiagnostic = response.diagnostics[0]?.message;
  return firstDiagnostic ?? `${response.operation} completed through connector ${response.connectorId}.`;
}

function webhookOperationRecord(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  webhook: DataConnectionWebhook,
  context: ConnectorOperationExecutionContext,
  values: Pick<DataConnectionOperationRecord, "status" | "detail" | "diagnostics" | "icon" | "webhookDispatch">
): DataConnectionOperationRecord {
  const createdAt = context.now();
  return {
    operationId: context.randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: request.operationType,
    targetKind: "webhook",
    targetId: webhook.id,
    targetName: webhook.name,
    sourceId: webhook.sourceId,
    status: values.status,
    detail: values.detail,
    diagnostics: values.diagnostics,
    icon: values.icon,
    webhookDispatch: values.webhookDispatch,
    createdAt,
    finishedAt: createdAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  };
}

async function executeFunctionSourceRequest(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest,
  options: ConnectorOperationExecutorOptions
): Promise<DataConnectionOperationRecord | null> {
  const source = registry.sources.find((candidate) => candidate.id === String(request.targetId ?? "").trim());
  if (!source) return null;
  const context: ConnectorOperationExecutionContext = {
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID
  };
  const createdAt = context.now();
  const finish = (
    status: DataConnectionOperationStatus,
    detail: string,
    diagnostics: string[],
    sourceRequest?: DataConnectionOperationRecord["sourceRequest"]
  ): DataConnectionOperationRecord => ({
    operationId: context.randomId(),
    ...dataConnectionScopeFromRecord(request),
    operationType: request.operationType,
    targetKind: "source",
    targetId: source.id,
    targetName: source.name,
    sourceId: source.id,
    status,
    detail,
    diagnostics,
    icon: status === "completed" ? "exchange" : "error",
    ...(sourceRequest ? { sourceRequest } : {}),
    createdAt,
    finishedAt: context.now(),
    provenance: {
      provider: "data_connection_operation",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode,
      ...(request.requestedBy ? { requestedBy: request.requestedBy } : {})
    }
  });
  if (
    source.status !== "ready"
    || !source.capabilities.includes("use_in_code")
    || !source.codeImport?.allowImport
    || !source.codeImport.enableExports
    || !source.codeImport.certificateChainConfigured
    || !source.endpoint
  ) {
    return finish("blocked", "Source is not eligible for Function API calls.", [
      "The source must be ready, importable, export-enabled, use-in-code capable, and have a complete certificate chain."
    ]);
  }
  if (source.authMode !== "none") {
    return finish("blocked", "Source credentials are not available to the generic Function source broker.", [
      `Source ${source.id} uses ${source.authMode}; credential and OAuth session resolution must be configured.`
    ]);
  }
  const payload = plainObjectPayload(request.payload) ? request.payload : {};
  const method = String(payload.method ?? "GET").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].includes(method)) {
    return finish("blocked", `Function source request method ${method} is not allowed.`, []);
  }
  let base: URL;
  let target: URL;
  try {
    base = new URL(source.endpoint);
    target = new URL(String(payload.url ?? source.endpoint), base);
  } catch {
    return finish("blocked", "Function source request URL is invalid.", []);
  }
  if (base.protocol !== "https:" || target.protocol !== "https:" || target.origin !== base.origin) {
    return finish("blocked", "Function source request must remain on the imported source HTTPS origin.", []);
  }
  const body = typeof payload.body === "string"
    ? payload.body
    : payload.body === undefined
      ? undefined
      : JSON.stringify(payload.body);
  if (body && Buffer.byteLength(body) > 1_048_576) {
    return finish("blocked", "Function source request body exceeds 1 MiB.", []);
  }
  const requestedHeaders = plainObjectPayload(payload.headers) ? payload.headers : {};
  const headers = Object.fromEntries(Object.entries(requestedHeaders).flatMap(([name, value]) => {
    const normalized = name.trim().toLowerCase();
    if (
      !normalized
      || ["authorization", "cookie", "host", "proxy-authorization", "connection"].includes(normalized)
      || typeof value !== "string"
    ) return [];
    return [[normalized, value]];
  }));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    const guardedFetch = createPlatformAuthExternalFetch({
      ...(options.webhookFetch ? { fetch: options.webhookFetch } : {}),
      ...(options.webhookResolve ? { resolve: options.webhookResolve } : {}),
      allowedHosts: [base.hostname]
    });
    const response = await guardedFetch(target, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: controller.signal
    });
    const responseText = await readBoundedDataConnectionResponseText(
      response,
      DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES,
      "Function source"
    );
    let responseBody: unknown;
    if (responseText) {
      try {
        responseBody = JSON.parse(responseText);
      } catch {
        responseBody = responseText;
      }
    }
    const responseHeaders = Object.fromEntries(
      [...response.headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie")
    );
    const sourceRequest = {
      method: method as NonNullable<DataConnectionOperationRecord["sourceRequest"]>["method"],
      url: target.toString(),
      statusCode: response.status,
      responseHeaders,
      ...(responseBody !== undefined ? { responseBody } : {}),
      responseText
    };
    return finish(
      response.ok ? "completed" : "blocked",
      `Function source request returned HTTP ${response.status}.`,
      [`Function egress was restricted to imported source ${source.id}.`],
      sourceRequest
    );
  } catch (error) {
    return finish("blocked", error instanceof Error ? error.message : "Function source request failed.", [
      error instanceof Error ? error.message : "Unknown Function source request error."
    ]);
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}

function validateWebhookPayload(
  webhook: DataConnectionWebhook,
  request: DataConnectionOperationRequest
): WebhookPayloadValidation {
  const diagnostics: string[] = [];
  const errors: string[] = [];
  if (webhook.direction !== "outbound") {
    errors.push(`Webhook ${webhook.id} is ${webhook.direction}; generic execution only supports outbound webhooks.`);
  }
  if (!validWebhookUrl(webhook.execution?.url)) {
    errors.push(`Webhook ${webhook.id} is missing a valid http(s) execution URL.`);
  }
  const payload = request.payload === undefined ? {} : request.payload;
  if (!plainObjectPayload(payload)) {
    errors.push("Webhook payload must be a JSON object.");
  }
  const objectPayload = plainObjectPayload(payload) ? payload : {};
  const body = JSON.stringify(objectPayload);
  const bytes = Buffer.byteLength(body, "utf8");
  const schema = webhook.execution?.payloadSchema;
  if (schema && schema.contentType !== "application/json") {
    errors.push(`Webhook ${webhook.id} only supports application/json payload validation.`);
  }
  for (const field of schema?.requiredFields ?? []) {
    if (!Object.prototype.hasOwnProperty.call(objectPayload, field) || objectPayload[field] === undefined) {
      errors.push(`Webhook payload is missing required field: ${field}.`);
    }
  }
  const maxBytes = schema?.maxPayloadBytes ?? 16_384;
  if (bytes > maxBytes) {
    errors.push(`Webhook payload is ${bytes} bytes, exceeding the ${maxBytes} byte limit.`);
  }
  if (!errors.length) diagnostics.push(`Webhook payload schema validated as application/json (${bytes} bytes).`);
  return {
    payload: objectPayload,
    body,
    bytes,
    diagnostics,
    errors
  };
}

function plainObjectPayload(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validWebhookUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

async function consumeWebhookRateLimit(
  webhook: DataConnectionWebhook,
  request: DataConnectionOperationRequest & DataConnectionProjectScope,
  now: string,
  policy: DataConnectionWebhookExecutionPolicy,
  rateLimits: PlatformRateLimitService | undefined
): Promise<WebhookRateLimitDecision | undefined> {
  const rateLimit = policy.rateLimit;
  if (!rateLimit) return undefined;
  const windowMs = Math.max(1_000, rateLimit.windowMs);
  const maxRequests = Math.max(1, rateLimit.maxRequests);
  const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
  const tenant = requireDataConnectionTenantScope(request);
  const key = [
    "data-connection-webhook",
    tenant.organizationId,
    tenant.spaceId,
    request.projectId ?? "global-project",
    request.resourceType ?? "global-resource-type",
    request.resourceId ?? "global-resource",
    webhook.id
  ].join(":");
  const consume = async (service: PlatformRateLimitService) => service.consume(key, {
    limit: maxRequests,
    windowSeconds: Math.ceil(windowMs / 1_000)
  });
  let decision;
  try {
    decision = await consume(rateLimits ?? fallbackWebhookRateLimits);
  } catch {
    decision = await consume(fallbackWebhookRateLimits);
  }
  const resetAt = new Date(nowMs + decision.retryAfterSeconds * 1_000).toISOString();
  const remaining = Math.max(0, maxRequests - decision.count);
  if (!decision.allowed) {
    return {
      allowed: false,
      windowMs,
      maxRequests,
      remaining,
      resetAt,
      diagnostic: `Webhook ${webhook.id} exceeded rate limit ${maxRequests}/${windowMs}ms; retry after ${resetAt}.`
    };
  }
  return {
    allowed: true,
    windowMs,
    maxRequests,
    remaining,
    resetAt
  };
}

async function dispatchLiveWebhook(
  policy: DataConnectionWebhookExecutionPolicy,
  body: string,
  request: DataConnectionOperationRequest,
  options: ConnectorOperationExecutorOptions
): Promise<{
  status: DataConnectionOperationStatus;
  deliveryOutcome: DataConnectionWebhookDeliveryOutcome;
  statusCode?: number;
  responseBody?: unknown;
  detail: string;
  diagnostics: string[];
}> {
  const controller = new AbortController();
  const timeoutMs = Math.max(1_000, Math.min(policy.timeoutMs ?? 5_000, 30_000));
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  const fetchImpl = options.webhookFetch ?? globalThis.fetch;
  let deliveryOutcome: DataConnectionWebhookDeliveryOutcome = "not_sent";
  let statusCode: number | undefined;
  try {
    const guardedFetch = createPlatformAuthExternalFetch({
      fetch: async (input, init) => {
        controller.signal.throwIfAborted();
        await options.authorizeWebhookDispatch?.();
        controller.signal.throwIfAborted();
        deliveryOutcome = "unknown";
        return fetchImpl(input, init);
      },
      ...(options.webhookResolve ? { resolve: options.webhookResolve } : {}),
      allowedHosts: configuredWebhookAllowedHosts()
    });
    const response = await guardedFetch(policy.url, {
      method: policy.method,
      headers: {
        "content-type": "application/json",
        ...(request.idempotencyKey ? { "idempotency-key": request.idempotencyKey } : {})
      },
      body,
      signal: controller.signal
    });
    statusCode = response.status;
    const status = statusCode >= 200 && statusCode < 300 ? "completed" : "blocked";
    deliveryOutcome = status === "completed" ? "acknowledged"
      : statusCode >= 400 && statusCode < 500 && statusCode !== 408 ? "rejected" : "unknown";
    const responseText = await readBoundedDataConnectionResponseText(
      response,
      DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES,
      "Webhook"
    );
    let responseBody: unknown;
    if (responseText) {
      try {
        responseBody = JSON.parse(responseText);
      } catch {
        responseBody = responseText;
      }
    }
    return {
      status,
      deliveryOutcome,
      statusCode,
      ...(responseBody !== undefined ? { responseBody } : {}),
      detail: status === "completed"
        ? `Webhook dispatch completed with HTTP ${response.status}.`
        : `Webhook dispatch failed with HTTP ${response.status}.`,
      diagnostics: [`Webhook HTTP response status: ${response.status}.`]
    };
  } catch (error) {
    return {
      status: "blocked",
      deliveryOutcome,
      ...(statusCode !== undefined ? { statusCode } : {}),
      detail: error instanceof Error ? `Webhook dispatch failed: ${error.message}` : "Webhook dispatch failed.",
      diagnostics: [error instanceof Error ? error.message : "Unknown webhook dispatch error."]
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}

function configuredWebhookAllowedHosts(): string[] {
  return (process.env.PLATFORM_DATA_CONNECTION_WEBHOOK_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}
