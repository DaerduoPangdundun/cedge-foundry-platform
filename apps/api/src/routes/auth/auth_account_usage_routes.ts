import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import { currentPlatformHttpRequestContext } from "../../http/platform_http_observability.js";
import { HttpRouteError, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import {
  refreshRouteSession, requireRouteSessionUser, routeSessionHasVerifiedIdentity, routeSessionTenantScope
} from "../../http/route_session_auth.js";
import {
  PLATFORM_ACCOUNT_USAGE_REPORT_DEFAULT_LIMIT, PLATFORM_ACCOUNT_USAGE_REPORT_MAX_LIMIT,
  platformAccountUsageMonth, type PlatformAccountUsagePersistence
} from "../../platform/identity/activity/platform_account_usage.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN, PLATFORM_PERMISSION_BILLING_READ,
  type PlatformAuthRouteSession, type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { sessionCredentialFromRequest, tokenHash } from "../../platform/identity/sessions/platform_auth_session_model.js";

const heartbeatSchema = z.strictObject({ streamId: z.uuid(), sequence: z.number().int().min(1).max(2_147_483_647) });
const reportQuerySchema = z.strictObject({
  month: z.string().optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/u).transform(Number)
    .pipe(z.number().max(PLATFORM_ACCOUNT_USAGE_REPORT_MAX_LIMIT)).optional(),
  afterUserId: z.string().min(1).max(256).refine((value) => !value.includes("\u0000")).optional()
});

type BillingUsageOperation = "account_detail" | "workspace_report" | "workspace_export";

interface BillingUsageAccess {
  stage: "authorization" | "parameters" | "read" | "delivery";
  actorUserId?: string;
  organizationId?: string;
  spaceId?: string;
  month?: string;
  result?: { subjectUserIdSha256?: string; snapshotUtc?: string; accountCount?: number; csvSha256?: string };
}

export async function handleAuthAccountUsageRoutes(
  request: IncomingMessage, response: ServerResponse, url: URL, auth: PlatformAuthService,
  persistence: PlatformAccountUsagePersistence | undefined,
  additionalReadPermissions: readonly string[] = []
): Promise<boolean> {
  const isHeartbeat = request.method === "POST" && url.pathname === "/api/auth/me/usage/heartbeat";
  const isSelfRead = request.method === "GET" && url.pathname === "/api/auth/me/usage";
  const isAdminRead = request.method === "GET" && url.pathname === "/api/auth/admin/account-usage";
  const isReport = request.method === "GET" && url.pathname === "/api/auth/admin/account-usage/report";
  const isExport = request.method === "GET" && url.pathname === "/api/auth/admin/account-usage/export";
  if (!isHeartbeat && !isSelfRead && !isAdminRead && !isReport && !isExport) return false;

  response.setHeader("Cache-Control", "private, no-store");
  const billingOperation = isAdminRead ? "account_detail" : isReport ? "workspace_report" : isExport ? "workspace_export" : undefined;
  const access = billingOperation && trackBillingUsageAccess(response, billingOperation);
  const requireUsagePermission = (session: PlatformAuthRouteSession) => requireUsageBillingPermission(session, additionalReadPermissions);
  try {
    const session = await requireRouteSessionUser(request, auth);
    const sessionId = session.session?.sessionId;
    if (session.principal?.source !== "verified_session" || !sessionId) {
      throw new HttpRouteError("a human login session is required", 403);
    }
    const tenant = routeSessionTenantScope(session);
    let userId = session.user.userId;
    if (access) Object.assign(access, { actorUserId: userId, ...tenant });
    if (billingOperation) requireUsagePermission(session);
    if (access) access.stage = "parameters";
    if (isAdminRead) {
      userId = url.searchParams.get("userId")?.trim() ?? "";
      if (!userId || userId.length > 256) throw new HttpRouteError("a valid userId is required", 400);
    }
    if (!persistence) throw new HttpRouteError("account usage persistence is unavailable", 503);
    if (isHeartbeat) {
      const credential = sessionCredentialFromRequest(request);
      if (!credential || credential.source !== session.session?.credentialSource) {
        throw new HttpRouteError("a browser or desktop session is required to record activity", 403);
      }
      const { streamId, sequence } = await readJsonBodyWithSchema(request, heartbeatSchema);
      const source = credential.source === "cookie" ? "web" : "desktop";
      const result = await persistence.observeActivity({ tenant, userId, sessionId, streamId, sequence,
        tokenHash: tokenHash(credential.token), source });
      if (result !== "accepted") {
        const context = currentPlatformHttpRequestContext();
        context?.logger.info({
          event: "account_usage_heartbeat_skipped", requestId: context.requestId, traceId: context.traceId,
          pathname: context.pathname, statusCode: result === "inactive_session" ? 401 : 200,
          outcome: result, source
        }, "Account usage heartbeat did not append an observation");
      }
      if (result === "inactive_session") throw new HttpRouteError("authentication required", 401);
      sendJson(response, { ok: true, accepted: result === "accepted" });
    } else if (isExport) {
      if (url.searchParams.size > 1 || [...url.searchParams.keys()].some((key) => key !== "month")) {
        throw new HttpRouteError("invalid account usage export parameters", 400);
      }
      const month = platformAccountUsageMonth(url.searchParams.get("month"));
      if (!month) throw new HttpRouteError("month must be a UTC calendar month in YYYY-MM format", 400);
      if (access) {
        access.month = month.month;
        access.stage = "read";
      }
      const abort = new AbortController();
      const disconnect = () => { if (!response.writableEnded) abort.abort(); };
      response.once("close", disconnect);
      try {
        if (response.destroyed) abort.abort();
        const exported = await persistence.exportWorkspaceActivityMonth(tenant, month, abort.signal);
        if (access) access.stage = "delivery";
        await confirmUsageDelivery(request, auth, session, tenant, requireUsagePermission);
        abort.signal.throwIfAborted();
        const stamp = exported.generatedAt.replace(/[^0-9]/gu, "");
        const csvSha256 = createHash("sha256").update(exported.body).digest("hex");
        if (access) access.result = { snapshotUtc: exported.generatedAt, accountCount: exported.accountCount, csvSha256 };
        response.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="foundry-usage-${month.month}-${stamp}.csv"`,
          "Content-Length": exported.body.byteLength,
          "X-Foundry-Usage-Snapshot-UTC": exported.generatedAt,
          "X-Foundry-Usage-Account-Count": String(exported.accountCount),
          "X-Foundry-Usage-Organization": encodeURIComponent(tenant.organizationId),
          "X-Foundry-Usage-Workspace": encodeURIComponent(tenant.spaceId),
          "X-Foundry-Usage-SHA256": csvSha256
        });
        response.end(exported.body);
      } finally {
        response.off("close", disconnect);
      }
    } else {
      const month = platformAccountUsageMonth(url.searchParams.get("month"));
      if (!month) throw new HttpRouteError("month must be a UTC calendar month in YYYY-MM format", 400);
      const page = isReport ? readReportPage(url.searchParams) : undefined;
      if (access) {
        access.month = month.month;
        access.stage = "read";
      }
      const summary = page
        ? await persistence.readWorkspaceActivityMonth(tenant, month, page)
        : await persistence.readActivityMonth({ tenant, userId }, month);
      if (access) access.stage = "delivery";
      await confirmUsageDelivery(request, auth, session, tenant, isAdminRead || isReport ? requireUsagePermission : undefined);
      if (access) {
        access.result = summary.kind === "platform_account_usage_month_report"
          ? { snapshotUtc: summary.generatedAt, accountCount: summary.accounts.length }
          : { subjectUserIdSha256: createHash("sha256").update(userId).digest("hex") };
      }
      sendJson(response, summary);
    }
  } catch (error) {
    if (!response.destroyed) sendRouteError(response, error);
  }
  return true;
}

function trackBillingUsageAccess(response: ServerResponse, operation: BillingUsageOperation): BillingUsageAccess | undefined {
  const context = currentPlatformHttpRequestContext();
  if (!context) return;
  const { logger, requestId, traceId, pathname } = context;
  const access: BillingUsageAccess = { stage: "authorization" };
  function record(outcome: "served" | "denied" | "failed" | "disconnected", statusCode?: number) {
    const { result, ...scope } = access;
    logger.info({
      event: "account_usage_billing_access", requestId, traceId, pathname, operation, outcome, statusCode, ...scope,
      ...(outcome === "served" ? result : undefined)
    }, "Account usage billing request completed");
  }
  function finish() {
    response.off("close", close);
    const status = response.statusCode;
    record(status === 200 ? "served" : status === 401 || status === 403 ? "denied" : "failed", status);
  }
  function close() {
    response.off("finish", finish);
    record("disconnected", response.headersSent ? response.statusCode : undefined);
  }
  response.once("finish", finish);
  response.once("close", close);
  return access;
}

async function confirmUsageDelivery(
  request: IncomingMessage, auth: PlatformAuthService, session: Awaited<ReturnType<typeof requireRouteSessionUser>>,
  tenant: ReturnType<typeof routeSessionTenantScope>, requirePermission?: (session: PlatformAuthRouteSession) => void
): Promise<void> {
  const current = await refreshRouteSession(request, auth);
  if (!routeSessionHasVerifiedIdentity(current) || current.principal?.source !== "verified_session"
    || current.user.userId !== session.user.userId || current.session?.sessionId !== session.session?.sessionId) {
    throw new HttpRouteError("authentication required", 401);
  }
  const currentTenant = routeSessionTenantScope(current);
  if (currentTenant.organizationId !== tenant.organizationId || currentTenant.spaceId !== tenant.spaceId) {
    throw new HttpRouteError("authenticated tenant context changed", 403);
  }
  requirePermission?.(current);
}

function readReportPage(query: URLSearchParams) {
  const parsed = reportQuerySchema.safeParse(Object.fromEntries(query));
  if (!parsed.success || new Set(query.keys()).size !== query.size) {
    throw new HttpRouteError("invalid account usage report parameters", 400);
  }
  return { limit: parsed.data.limit ?? PLATFORM_ACCOUNT_USAGE_REPORT_DEFAULT_LIMIT, afterUserId: parsed.data.afterUserId };
}

function requireUsageBillingPermission(session: PlatformAuthRouteSession, additionalReadPermissions: readonly string[]): void {
  const grants = new Set(session.principal?.permissions?.map((permission) => permission.toLowerCase()));
  if (!grants.has(PLATFORM_PERMISSION_BILLING_READ) && !grants.has(PLATFORM_PERMISSION_PLATFORM_ADMIN)
    && !additionalReadPermissions.some((permission) => grants.has(permission))) {
    throw new HttpRouteError("billing.read permission is required", 403);
  }
}
