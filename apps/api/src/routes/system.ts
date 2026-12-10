import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformRuntimeLifecycleEventsResponse,
  PlatformRuntimeDiagnosticsResponse,
  PlatformRuntimeDiagnosticAlertEventsResponse,
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyMonitorStatusResponse,
  PlatformRuntimeDependencyAlertEventsResponse,
  PlatformSearchDiagnosticsResponse,
  PlatformSearchKind,
  PlatformSearchResponse,
  PlatformSystemSessionsResponse,
  PlatformSystemSummaryResponse
} from "#shared/runtime";
import { sendJson } from "../http/http.js";
import { readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import type { PlatformSystemService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";

interface SystemRouteContext {
  system: PlatformSystemService;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

export async function handleSystemRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SystemRouteContext
): Promise<boolean> {
  const { system } = context;

  if (request.method === "GET" && url.pathname === "/api/health") {
    sendJson(response, await system.health());
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/summary") {
    await requireRouteUser(request, context.auth);
    const body: PlatformSystemSummaryResponse = await system.summary();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/lifecycle-events") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime lifecycle history requires platform admin permission"
    );
    const limit = Math.min(200, readPositiveIntegerQueryParam(url, "limit", 50));
    const body: PlatformRuntimeLifecycleEventsResponse = context.system.runtimeLifecycleEvents
      ? await context.system.runtimeLifecycleEvents(limit)
      : {
          ok: true,
          kind: "platform_runtime_lifecycle_events",
          generatedAt: new Date().toISOString(),
          currentRuntimeInstanceId: "unavailable",
          events: []
        };
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/diagnostics") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime diagnostics requires platform admin permission"
    );
    const limit = Math.min(200, readPositiveIntegerQueryParam(url, "limit", 30));
    if (!context.system.runtimeDiagnostics) {
      sendJson(response, { error: "runtime diagnostics unavailable" }, 503);
      return true;
    }
    const body: PlatformRuntimeDiagnosticsResponse = await context.system.runtimeDiagnostics(limit);
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/diagnostic-alerts") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime diagnostic alert history requires platform admin permission"
    );
    const limit = Math.min(200, readPositiveIntegerQueryParam(url, "limit", 50));
    if (!context.system.runtimeDiagnosticAlerts) {
      sendJson(response, { error: "runtime diagnostic alert history unavailable" }, 503);
      return true;
    }
    const body: PlatformRuntimeDiagnosticAlertEventsResponse = await context.system.runtimeDiagnosticAlerts(limit);
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/dependencies") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime dependency health requires platform admin permission"
    );
    if (!context.system.runtimeDependencyHealth) {
      sendJson(response, { error: "runtime dependency health unavailable" }, 503);
      return true;
    }
    const body: PlatformRuntimeDependencyHealthResponse = await context.system.runtimeDependencyHealth();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/dependency-monitor") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime dependency monitor status requires platform admin permission"
    );
    if (!context.system.runtimeDependencyMonitorStatus) {
      sendJson(response, { error: "runtime dependency monitor status unavailable" }, 503);
      return true;
    }
    const body: PlatformRuntimeDependencyMonitorStatusResponse = context.system.runtimeDependencyMonitorStatus();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/dependency-alerts") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime dependency alert history requires platform admin permission"
    );
    const limit = Math.min(200, readPositiveIntegerQueryParam(url, "limit", 50));
    if (!context.system.runtimeDependencyAlerts) {
      sendJson(response, { error: "runtime dependency alert history unavailable" }, 503);
      return true;
    }
    const body: PlatformRuntimeDependencyAlertEventsResponse = await context.system.runtimeDependencyAlerts(limit);
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/search") {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: projectContextFiltersFromUrl(url),
      mode: "read",
      area: "system search"
    });
    const query = url.searchParams.get("q") || "";
    const limit = readPositiveIntegerQueryParam(url, "limit", 8);
    const kind = url.searchParams.get("kind") as PlatformSearchKind | null;
    const body: PlatformSearchResponse = await system.search(query, limit, kind ?? undefined, {
      ...projectContextFiltersFromUrl(url),
      ...access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {}),
      ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
    });
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/search/diagnostics") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "search diagnostics requires platform admin permission"
    );
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: projectContextFiltersFromUrl(url),
      mode: "read",
      area: "system search diagnostics"
    });
    const query = url.searchParams.get("q") || "";
    const limit = readPositiveIntegerQueryParam(url, "limit", 8);
    const kind = url.searchParams.get("kind") as PlatformSearchKind | null;
    const body: PlatformSearchDiagnosticsResponse = await system.searchDiagnostics(query, limit, kind ?? undefined, {
      ...projectContextFiltersFromUrl(url),
      ...access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {}),
      ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
    });
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/sessions") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "session listing requires platform admin permission"
    );
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: PlatformSystemSessionsResponse = { sessions: await system.listSessions(limit) };
    sendJson(response, body);
    return true;
  }

  return false;
}
