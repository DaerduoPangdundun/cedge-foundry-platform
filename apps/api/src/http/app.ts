import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import {CAD_STEP_WORKBENCH_FRAME_PATH} from "#shared/cad-model-preview";
import {cadStepWorkbenchShell} from "../platform/mcp/apps/platform_mcp_apps_resource.js";
import Fastify, { LogController, type FastifyContentTypeParser, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fastifyCors from "@fastify/cors";
import { allowedCorsOriginValue } from "./cors.js";
import { PLATFORM_MCP_HTTP_PATH, PLATFORM_MCP_HTTP_BODY_LIMIT, platformMcpHttpBoundaryError, isPlatformMcpCredentialPath } from "./platform_mcp_http_security.js";
import { HttpBodyError, MAX_REQUEST_BODY_BYTES, type ParsedBodyRequest, readBody, readBuffer, sendJson } from "./http.js";
import { signedHttpCallbackForRequest, type PlatformSignedHttpCallback } from "./signed_http_callbacks.js";
import {
  MAX_MULTIPART_REQUEST_BODY_BYTES,
  parseSingleFileMultipart,
  type ParsedMultipartRequest,
  type PlatformMultipartFile
} from "./multipart.js";
import { sendRouteError } from "./route_helpers.js";
import { PLATFORM_IDENTITY_SESSION_COOKIE } from "../platform/identity/platform_identity.js";
import {
  constantTimeStringEqual,
  PLATFORM_AUTH_CSRF_COOKIE,
  PLATFORM_AUTH_CSRF_HEADER,
  requestIp
} from "../platform/identity/sessions/platform_auth_session_model.js";
import type { PlatformRuntimeReadinessResponse } from "../core/runtime/lifecycle/platform_runtime_shutdown.js";
import { PLATFORM_RUNTIME_CONTROL_HEADER, PLATFORM_RUNTIME_SHUTDOWN_PATH } from "../core/runtime/lifecycle/platform_runtime_control.js";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitDecision,
  type PlatformRateLimitService
} from "../core/limits/platform_rate_limit.js";
import { isPublicPlatformMapAssetRoute } from "../platform/maps/platform_map_public_routes.js";
import {
  platformHttpRequestId,
  platformHttpSpanId,
  platformHttpTraceId,
  platformHttpTraceparent,
  exportPlatformHttpTrace,
  runWithPlatformHttpRequestContext
} from "./platform_http_observability.js";

type ApiHandler = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>;
type StaticHandler = (urlPath: string, response: ServerResponse) => Promise<void>;
const API_ALLOWED_HEADERS = [
  "Content-Type",
  "Authorization",
  "X-Requested-With",
  "X-Request-Id",
  "Traceparent",
  "MCP-Protocol-Version",
  "Mcp-Method",
  "Mcp-Name",
  "Idempotency-Key",
  "If-Match",
  "If-None-Match",
  "X-Platform-API-Key",
  "X-API-Key",
  "X-Platform-CSRF-Token",
  "X-Platform-Approval-Secret",
  "X-PLATFORM-Approval-Secret",
  "X-Foundry-Application-Token",
  "X-Agent-Lite-Access-Token",
  "X-Agent-Lite-Visitor-Token"
];

interface CreateAppOptions {
  handleApi: ApiHandler;
  signedCallbacks?: readonly PlatformSignedHttpCallback[];
  readiness?: () => PlatformRuntimeReadinessResponse;
  rateLimit?: {
    maxRequests?: number;
    networkGuardMultiplier?: number;
    onRejected?: (event: PlatformHttpRateLimitRejection) => void | Promise<void>;
    service?: PlatformRateLimitService;
    windowMs?: number;
  };
  serveStatic: StaticHandler;
}

export interface PlatformHttpRateLimitRejection {
  count: number;
  limit: number;
  method: string;
  pathname: string;
  retryAfterSeconds: number;
  scope: string;
  subjectKind: "network" | "session";
}

const DEFAULT_RATE_LIMIT_WINDOW_MS = 60000;
const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 200; // 200 per minute
const ACCOUNT_USAGE_WRITE_SCOPE = "account-usage:mutation";
const ACCOUNT_USAGE_WRITE_LIMIT = 12;
const ACCOUNT_USAGE_WRITE_WINDOW_SECONDS = 60;

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

function shouldApplyRateLimit(method: string, pathname: string): boolean {
  if (method !== "GET") return true;
  if (/^\/api\/public\/agent-lite\/[^/]+\/app$/u.test(pathname)) return false;
  if (isPublicPlatformMapAssetRoute(method, pathname)) return false;
  return ![
    "/api/health",
    "/api/ready",
    "/api/auth/status",
    "/api/auth/session"
  ].includes(pathname);
}

function rateLimitPartition(method: string, pathname: string): string {
  if (method === "POST" && pathname === "/api/auth/me/usage/heartbeat") return ACCOUNT_USAGE_WRITE_SCOPE;
  const surface = pathname.startsWith("/api/public/agent-lite/")
    ? "agent-lite-public"
    : pathname === "/api/projects" || /^\/api\/projects\/[^/]+$/u.test(pathname)
      ? "project-directory"
    : /^\/api\/projects\/[^/]+\/resources(?:\/|$)/u.test(pathname)
      ? "project-resources"
    : pathname.startsWith("/api/control-panel/")
      ? "control-panel"
    : pathname.startsWith("/api/aip-control/")
      ? "aip-control"
    : pathname === "/api/ontology/catalog"
      ? "ontology-catalog"
    : pathname === "/api/pipeline/workspace"
      ? "pipeline-workspace"
      : pathname.startsWith("/api/pipeline/")
        ? "pipeline"
        : stableApiSurface(pathname);
  const operation = method === "GET" ? "read" : "mutation";
  return `${surface}:${operation}`;
}

const STABLE_API_SURFACES = new Set([
  "actions",
  "agents",
  "applications",
  "auth",
  "code",
  "data-connection",
  "logic",
  "marketplace",
  "mcp",
  "memory",
  "notepad",
  "notepad-ai",
  "objects",
  "ontology",
  "persistence",
  "resource-management",
  "runtime",
  "search",
  "simulation",
  "sql-studio",
  "support",
  "workflow-lineage",
  "workshop"
]);

function stableApiSurface(pathname: string): string {
  const root = pathname.match(/^\/api\/([^/]+)/u)?.[1] ?? "default";
  return STABLE_API_SURFACES.has(root) ? root : "default";
}

function sessionRateLimitSubject(request: FastifyRequest): string | undefined {
  const rawCookie = request.headers.cookie;
  const cookieHeader = Array.isArray(rawCookie) ? rawCookie.join(";") : rawCookie;
  const prefix = `${PLATFORM_IDENTITY_SESSION_COOKIE}=`;
  const cookieToken = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length)
    .trim();
  const authorization = Array.isArray(request.headers.authorization)
    ? request.headers.authorization[0]
    : request.headers.authorization;
  const bearerToken = authorization?.trim().match(/^Bearer\s+(ph1\.[^\s]+)$/iu)?.[1];
  const token = cookieToken || bearerToken;
  if (!token) return undefined;
  return createHash("sha256").update(token).digest("hex").slice(0, 24);
}

function isRemovedWorkspaceBasePath(pathname: string): boolean {
  return pathname.split("/").filter(Boolean)[0] === "speed";
}

function attachParsedBody(request: FastifyRequest): void {
  if (request.body === undefined) {
    return;
  }
  const raw = request.raw as ParsedBodyRequest;
  if (isPlatformMultipartFile(request.body)) {
    (raw as ParsedMultipartRequest).platformMultipartFile = request.body;
    return;
  }
  if (typeof request.body === "string") {
    raw.platformParsedBody = request.body;
    return;
  }
  if (Buffer.isBuffer(request.body)) {
    raw.platformParsedBytes = request.body;
    raw.platformParsedBody = request.body.toString("utf8");
    return;
  }
  raw.platformParsedBody = JSON.stringify(request.body);
}

function isPlatformMultipartFile(value: unknown): value is PlatformMultipartFile {
  return Boolean(value && typeof value === "object" && "cleanup" in value && "stream" in value && "sizeBytes" in value);
}

function requestUrl(request: FastifyRequest): URL {
  return new URL(request.raw.url || "/", `http://${request.headers.host || "127.0.0.1"}`);
}

function applyRawCorsHeaders(request: FastifyRequest, response: ServerResponse): void {
  const originHeader = request.headers.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  const allowed = allowedCorsOriginValue(origin);
  if (!allowed) {
    return;
  }
  response.setHeader("Access-Control-Allow-Origin", allowed);
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    API_ALLOWED_HEADERS.join(", ")
  );
  response.setHeader(
    "Access-Control-Expose-Headers",
    "X-Request-Id, Traceparent, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Scope, ETag, WWW-Authenticate, MCP-Protocol-Version"
  );
}

function applySecurityHeaders(response: ServerResponse): void {
  // These are defaults. Routes can set an explicit response policy, and an
  // error must not overwrite that policy when defaults are applied again.
  const setDefault=(name:string,value:string)=>{if(!response.hasHeader(name))response.setHeader(name,value);};
  setDefault("X-Frame-Options", "DENY");
  setDefault("X-Content-Type-Options", "nosniff");
  setDefault("X-XSS-Protection", "0");
  // Enforced by browsers on HTTPS deployments only; ignored over plain HTTP.
  setDefault("Strict-Transport-Security", "max-age=31536000");
  setDefault("Referrer-Policy", "strict-origin-when-cross-origin");
  setDefault("Permissions-Policy", "camera=(), microphone=(self), geolocation=(self), payment=(), usb=()");
  setDefault(
    "Content-Security-Policy",
    // The CAD material kernel compiles bundled WebAssembly in the browser.
    // style-src keeps 'unsafe-inline' because UI libraries inject styles at runtime.
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:;"
  );
}

export async function createApp({
  handleApi,
  signedCallbacks,
  readiness,
  rateLimit,
  serveStatic
}: CreateAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: MAX_MULTIPART_REQUEST_BODY_BYTES,
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: platformHttpRequestId,
    logger: platformHttpLogger()
  });
  const requestStartedAt = new WeakMap<FastifyRequest, bigint>();
  const requestStartedAtUnixNano = new WeakMap<FastifyRequest, string>();
  const requestSpanIds = new WeakMap<FastifyRequest, string>();
  const requestTraceIds = new WeakMap<FastifyRequest, string>();
  const cleanedMultipartBodies = new WeakSet<object>();
  const cleanupMultipartBody = async (request: FastifyRequest): Promise<void> => {
    if (!isPlatformMultipartFile(request.body) || cleanedMultipartBodies.has(request.body)) return;
    cleanedMultipartBodies.add(request.body);
    await request.body.cleanup();
  };
  app.addHook("onRequest", async (request, reply) => {
    const traceId = platformHttpTraceId(request.raw);
    const spanId = platformHttpSpanId();
    requestStartedAt.set(request, process.hrtime.bigint());
    requestStartedAtUnixNano.set(request, (BigInt(Date.now()) * 1_000_000n).toString());
    requestSpanIds.set(request, spanId);
    requestTraceIds.set(request, traceId);
    reply.raw.setHeader("X-Request-Id", request.id);
    reply.raw.setHeader("Traceparent", platformHttpTraceparent(traceId, spanId));
    applySecurityHeaders(reply.raw);
    if (isPlatformMcpCredentialPath(request.raw.url?.split("?")[0] ?? "")) {
      reply.header("Cache-Control", "no-store");
      reply.raw.setHeader("Cache-Control", "no-store");
    }
    if (request.raw.url?.split("?")[0] === PLATFORM_MCP_HTTP_PATH) {
      const boundary = platformMcpHttpBoundaryError(request.raw);
      if (boundary) { reply.status(boundary.status).send({ error: boundary.error }); return; }
      if (request.method === "POST" && !/^application\/json(?:\s*;.*)?$/iu.test(headerText(request.headers["content-type"]) ?? "")) {
        reply.status(415).send({ error: "MCP requests require application/json" });
      }
    }
  });
  app.addHook("onResponse", async (request, reply) => {
    await cleanupMultipartBody(request);
    const startedAt = requestStartedAt.get(request);
    const durationMs = startedAt === undefined
      ? undefined
      : Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    request.log.info({
      event: "http_request_completed",
      durationMs,
      method: request.method,
      pathname: requestUrl(request).pathname,
      remoteAddress: request.ip,
      requestId: request.id,
      statusCode: reply.statusCode,
      traceId: requestTraceIds.get(request)
    }, "HTTP request completed");
    const traceId = requestTraceIds.get(request);
    const spanId = requestSpanIds.get(request);
    const startedAtUnixNano = requestStartedAtUnixNano.get(request);
    if (durationMs !== undefined && traceId && spanId && startedAtUnixNano) {
      void exportPlatformHttpTrace({
        durationMs,
        method: request.method,
        pathname: requestUrl(request).pathname,
        requestId: request.id,
        spanId,
        startedAtUnixNano,
        statusCode: reply.statusCode,
        traceId
      }).catch((error) => request.log.warn({ err: error }, "HTTP OTLP trace export failed"));
    }
  });
  app.addHook("onError", async (request) => {
    await cleanupMultipartBody(request);
  });
  const rateLimitConfig = {
    maxRequests: normalizePositiveInteger(rateLimit?.maxRequests, DEFAULT_RATE_LIMIT_MAX_REQUESTS),
    networkGuardMultiplier: normalizePositiveInteger(rateLimit?.networkGuardMultiplier, 8),
    windowSeconds: Math.ceil(normalizePositiveInteger(rateLimit?.windowMs, DEFAULT_RATE_LIMIT_WINDOW_MS) / 1_000)
  };
  const localRateLimits = createInMemoryPlatformRateLimitService();
  const consumeRateLimitKey = async (
    key: string, limit: number, windowSeconds = rateLimitConfig.windowSeconds
  ): Promise<PlatformRateLimitDecision> => {
    if (rateLimit?.service) {
      try {
        return await rateLimit.service.consume(key, {
          limit,
          windowSeconds
        });
      } catch {
        // Keep the API available during a rate-limit backend outage, while retaining per-process protection.
      }
    }
    return localRateLimits.consume(key, {
      limit,
      windowSeconds
    });
  };
  const consumeRateLimit = async (request: FastifyRequest, method: string, pathname: string) => {
    const scope = rateLimitPartition(method, pathname);
    const isUsageWrite = scope === ACCOUNT_USAGE_WRITE_SCOPE;
    const limit = isUsageWrite ? Math.min(ACCOUNT_USAGE_WRITE_LIMIT, rateLimitConfig.maxRequests) : rateLimitConfig.maxRequests;
    const windowSeconds = isUsageWrite ? ACCOUNT_USAGE_WRITE_WINDOW_SECONDS : rateLimitConfig.windowSeconds;
    const sessionSubject = sessionRateLimitSubject(request);
    // Rate-limit buckets must key on the client behind trusted proxies, not on
    // the proxy socket address, or every client shares one bucket.
    const networkSubject = requestIp(request.raw) ?? request.ip;
    if (!sessionSubject) {
      return {
        decision: await consumeRateLimitKey(`http-api:${scope}:network:${networkSubject}`, limit, windowSeconds),
        scope,
        subjectKind: "network" as const
      };
    }
    const sessionDecision = await consumeRateLimitKey(
      `http-api:${scope}:session:${sessionSubject}`,
      limit,
      windowSeconds
    );
    if (!sessionDecision.allowed) {
      return { decision: sessionDecision, scope, subjectKind: "session" as const };
    }
    const networkDecision = await consumeRateLimitKey(
      `http-api:${scope}:network-guard:${networkSubject}`,
      rateLimitConfig.maxRequests * rateLimitConfig.networkGuardMultiplier,
      windowSeconds
    );
    return networkDecision.allowed
      ? { decision: sessionDecision, scope, subjectKind: "session" as const }
      : { decision: networkDecision, scope, subjectKind: "network" as const };
  };

  const boundedBodyParser: FastifyContentTypeParser = async (request: FastifyRequest, payload: IncomingMessage) => {
    const path = request.raw.url?.split("?")[0] ?? "";
    const callback = signedHttpCallbackForRequest(signedCallbacks, request.method, path);
    if (callback?.rawBodyLimit !== undefined) return readBuffer(payload, callback.rawBodyLimit);
    if (path === "/api/cad/modeling/step-preview") return readBuffer(payload);
    if (path === PLATFORM_MCP_HTTP_PATH) return readBody(payload, PLATFORM_MCP_HTTP_BODY_LIMIT);
    return readBody(payload, MAX_REQUEST_BODY_BYTES);
  };
  const multipartBodyParser: FastifyContentTypeParser = async (request: FastifyRequest, payload: IncomingMessage) => {
    const callback = signedHttpCallbackForRequest(signedCallbacks, request.method, request.raw.url?.split("?")[0] ?? "");
    if (callback?.rawBodyLimit !== undefined) throw new HttpBodyError("unsupported callback content type", 415);
    return parseSingleFileMultipart(request.headers, payload);
  };
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(/^multipart\/form-data(?:;.*)?$/, multipartBodyParser);
  app.addContentTypeParser(/^application\/json(?:;.*)?$/, boundedBodyParser);
  app.addContentTypeParser("*", boundedBodyParser);

  await app.register(fastifyCors, {
    origin(origin, callback) {
      const allowed = allowedCorsOriginValue(origin);
      callback(null, allowed || false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: API_ALLOWED_HEADERS,
    exposedHeaders: [
      "X-Request-Id",
      "Traceparent",
      "Retry-After",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Scope",
      "ETag",
      "WWW-Authenticate",
      "MCP-Protocol-Version"
    ],
    maxAge: 600
  });

  app.get(CAD_STEP_WORKBENCH_FRAME_PATH,async (_request,reply)=>{
    reply.raw.setHeader("X-Frame-Options","SAMEORIGIN");
    reply.raw.setHeader("Content-Security-Policy",cadStepWorkbenchShell.policy);
    reply.raw.setHeader("Referrer-Policy","no-referrer");
    return reply.header("Cache-Control","no-store").type("text/html; charset=utf-8").send(cadStepWorkbenchShell.html);
  });

  const handlePlatformApi = async (request: FastifyRequest, reply: FastifyReply) => runWithPlatformHttpRequestContext({
    logger: request.log,
    method: request.method,
    pathname: requestUrl(request).pathname,
    requestId: request.id,
    traceId: requestTraceIds.get(request) ?? platformHttpTraceId(request.raw)
  }, async () => {
    if (request.method === "OPTIONS") {
      reply.status(204).send();
      return;
    }
    const url = requestUrl(request);
    if (request.method === "GET" && url.pathname === "/api/ready") {
      const generatedAt = new Date().toISOString();
      const status = readiness?.() ?? {
        kind: "platform_runtime_readiness" as const,
        ok: false,
        state: "starting" as const,
        generatedAt,
        startedAt: generatedAt,
        shutdownTimeoutMs: 0
      };
      reply.hijack();
      applySecurityHeaders(reply.raw);
      applyRawCorsHeaders(request, reply.raw);
      sendJson(reply.raw, status, status.ok ? 200 : 503);
      return;
    }
    if (shouldApplyRateLimit(request.method, url.pathname)) {
      const { decision, scope, subjectKind } = await consumeRateLimit(request, request.method, url.pathname);
      if (!decision.allowed) {
        try {
          await rateLimit?.onRejected?.({
            count: decision.count,
            limit: decision.limit,
            method: request.method,
            pathname: url.pathname,
            retryAfterSeconds: decision.retryAfterSeconds,
            scope,
            subjectKind
          });
        } catch {
          // Observability must never turn a controlled rejection into an API outage.
        }
        reply.header("Retry-After", String(decision.retryAfterSeconds));
        reply.header("X-RateLimit-Limit", String(decision.limit));
        reply.header("X-RateLimit-Remaining", "0");
        reply.header("X-RateLimit-Scope", scope);
        reply.status(429).send({ error: "too many requests, please try again later" });
        return;
      }
    }

    const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
    const callback = signedHttpCallbackForRequest(signedCallbacks, request.method, url.pathname);
    const csrfError = isMutation ? csrfMutationError(request.headers, url.pathname, request.method, callback) : null;
    if (csrfError) {
      reply.status(403).send({ error: csrfError });
      return;
    }

    reply.hijack();
    try {
      attachParsedBody(request);
      applySecurityHeaders(reply.raw);
      applyRawCorsHeaders(request, reply.raw);
      await handleApi(request.raw, reply.raw, url);
    } catch (error) {
      applySecurityHeaders(reply.raw);
      applyRawCorsHeaders(request, reply.raw);
      sendRouteError(reply.raw, error);
    } finally {
      await cleanupMultipartBody(request);
    }
  });
  app.all("/api/*", handlePlatformApi);
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-authorization-server"]) {
    app.all(path, handlePlatformApi);
  }


  app.setNotFoundHandler(async (request: FastifyRequest, reply: FastifyReply) => runWithPlatformHttpRequestContext({
    logger: request.log,
    method: request.method,
    pathname: requestUrl(request).pathname,
    requestId: request.id,
    traceId: requestTraceIds.get(request) ?? platformHttpTraceId(request.raw)
  }, async () => {
    reply.hijack();
    try {
      const url = requestUrl(request);
      if (isRemovedWorkspaceBasePath(url.pathname)) {
        sendJson(reply.raw, { error: "not found" }, 404);
        return;
      }
      await serveStatic(url.pathname, reply.raw);
    } catch (error) {
      sendRouteError(reply.raw, error);
    }
  }));

  return app;
}

function platformHttpLogger(): false | Record<string, unknown> {
  if (process.env.PLATFORM_HTTP_LOG_ENABLED === "0") return false;
  if (process.env.PLATFORM_HTTP_LOG_ENABLED === undefined && process.env.NODE_TEST_CONTEXT) return false;
  const requestedLevel = process.env.PLATFORM_HTTP_LOG_LEVEL?.trim().toLowerCase();
  const level = requestedLevel && ["fatal", "error", "warn", "info", "debug", "trace", "silent"].includes(requestedLevel)
    ? requestedLevel
    : "info";
  return {
    level,
    redact: {
      censor: "[REDACTED]",
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers.x-api-key",
        "req.headers.x-platform-api-key",
        "res.headers.set-cookie"
      ]
    }
  };
}

function hasExternalApiCredential(headers: FastifyRequest["headers"]): boolean {
  const authorization = headerText(headers.authorization);
  if (/^Bearer\s+\S+/i.test(authorization ?? "")) return true;
  return Boolean(headerText(headers["x-platform-api-key"]) || headerText(headers["x-api-key"]));
}

function csrfMutationError(
  headers: FastifyRequest["headers"],
  pathname: string,
  method: string,
  signedCallback: PlatformSignedHttpCallback | undefined
): string | null {
  const sessionToken = cookieHeaderValue(headers, PLATFORM_IDENTITY_SESSION_COOKIE);
  // This exact transport always authenticates in the router and needs to issue
  // a 401 challenge to credential-free clients. Cookie requests retain CSRF.
  if (!sessionToken && pathname === PLATFORM_MCP_HTTP_PATH) return null;
  // This exact read-only capability endpoint authenticates its signed token and
  // optional password in the body. It never resolves an ambient login session.
  // Cookie-bearing requests and every other method/path retain normal CSRF.
  if (!sessionToken && method === "POST"
    && /^\/api\/public\/result-shares\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/(?:open|image)$/u.test(pathname)) return null;
  // Application capability routes never use an ambient login session.
  if (!sessionToken && method === "POST"
    && /^\/api\/public\/application-shares\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/(?:open|request)$/u.test(pathname)) return null;
  // Public Agent sessions use explicit signed-link + visitor capabilities, not
  // ambient cookies. The route validates both; this is not an authorization grant.
  if (!sessionToken && /^\/api\/public\/agent-lite\/[^/]+\/sessions(?:\/[^/]+(?:\/(?:files|heartbeat|runs\/stream))?)?$/u.test(pathname)
    && /^falt_v1_[A-Za-z0-9_-]+$/u.test(headerText(headers["x-agent-lite-access-token"]) ?? "")
    && /^[A-Za-z0-9_-]{32,256}$/u.test(headerText(headers["x-agent-lite-visitor-token"]) ?? "")) return null;
  // This dedicated route authenticates its own non-cookie control token and
  // requires a loopback socket. Browser sessions must still satisfy CSRF.
  if (!sessionToken && pathname === PLATFORM_RUNTIME_SHUTDOWN_PATH
    && headerText(headers[PLATFORM_RUNTIME_CONTROL_HEADER])) return null;
  // Native login and refresh return device-bound Bearer credentials and do not
  // authenticate with browser cookies. They must be callable by installed
  // clients that cannot already possess an API credential. If a cookie is
  // attached, keep the normal CSRF rule so browser session precedence cannot
  // be abused by a cross-site native-auth request.
  if (!sessionToken && isNativeAuthBootstrapMutation(pathname)) return null;
  if (!sessionToken && method === "POST" && ["/api/mcp/oauth/token", "/api/mcp/oauth/revoke", "/api/mcp/oauth/register"].includes(pathname)) return null;
  // Registered callbacks authenticate the provider in their handlers. Browser sessions retain CSRF.
  if (!sessionToken && signedCallback
    && (!signedCallback.signatureHeader || headerText(headers[signedCallback.signatureHeader]))) return null;
  // Doubao uses explicit host login codes and bound MCP credentials. Its router
  // validates the origin and every private operation independently of cookies.
  if (!sessionToken && method === "POST" && headerText(headers["content-type"])?.split(";")[0] === "application/json"
    && /^\/api\/mcp\/doubao(?:\/(?:login|token|refresh|delete-userinfo))?$/u.test(pathname)) return null;
  // Session cookies take precedence during request resolution, so external API
  // credentials are only allowed to bypass CSRF checks when no session cookie
  // is attached; otherwise a forged cross-site request could pair the victim's
  // cookie with a junk Authorization header.
  if (hasExternalApiCredential(headers) && !sessionToken) return null;
  const requestedWith = headerText(headers["x-requested-with"]);
  if (isAuthRecoveryMutation(pathname)
    && requestedWith === "XMLHttpRequest"
    && isTrustedBrowserMutation(headers)) return null;
  if (!sessionToken) {
    return "CSRF protection: state-changing requests require an external API credential, a valid session CSRF token, or an approved authentication recovery route";
  }
  const csrfCookie = cookieHeaderValue(headers, PLATFORM_AUTH_CSRF_COOKIE);
  const csrfHeader = headerText(headers[PLATFORM_AUTH_CSRF_HEADER]);
  if (!csrfCookie || !csrfHeader || !constantTimeStringEqual(csrfCookie, csrfHeader)) {
    return "CSRF protection: valid X-Platform-CSRF-Token header is required for cookie-authenticated state-changing requests";
  }
  return null;
}

function isNativeAuthBootstrapMutation(pathname: string): boolean {
  return pathname === "/api/auth/native/login"
    || pathname === "/api/auth/native/refresh"
    || pathname.startsWith("/api/auth/native/sso/");
}

function isTrustedBrowserMutation(headers: FastifyRequest["headers"]): boolean {
  if (headerText(headers["sec-fetch-site"]) === "same-origin") return true;
  const origin = headerText(headers.origin);
  const host = headerText(headers.host);
  if (!origin) return false;
  if (allowedCorsOriginValue(origin) === origin) return true;
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

function isAuthRecoveryMutation(pathname: string): boolean {
  return pathname === "/api/auth/login"
    || pathname === "/api/auth/native/login"
    || pathname === "/api/auth/native/refresh"
    || pathname.startsWith("/api/auth/native/sso/")
    || pathname === "/api/auth/login-options"
    || pathname === "/api/auth/password-recovery/question"
    || pathname === "/api/auth/password-recovery/reset"
    || pathname === "/api/auth/bootstrap"
    || pathname === "/api/auth/register"
    || pathname === "/api/support/admin-contact"
    || pathname === "/api/auth/webauthn/authenticate"
    || pathname === "/api/auth/webauthn/authenticate/options"
    || /^\/api\/auth\/sso\/[^/]+\/callback$/.test(pathname)
    || /^\/api\/auth\/saml\/[^/]+\/callback$/.test(pathname);
}

function headerText(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]?.trim() || undefined;
  return value?.trim() || undefined;
}

function cookieHeaderValue(headers: FastifyRequest["headers"], name: string): string | undefined {
  const header = headerText(headers.cookie);
  if (!header) return undefined;
  for (const cookie of header.split(";")) {
    const [rawName, ...rawValue] = cookie.split("=");
    if (rawName.trim() !== name) continue;
    try {
      return decodeURIComponent(rawValue.join("=").trim());
    } catch {
      return rawValue.join("=").trim();
    }
  }
  return undefined;
}
