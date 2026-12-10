import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError
} from "../http/route_helpers.js";
import type {
  PlatformAgentSessionCleanupScheduler
} from "../platform/agents/sessions/platform_agent_session_cleanup_scheduler.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { requireRoutePermission } from "./route_auth.js";

interface AgentSessionCleanupSchedulerRouteContext {
  scheduler?: PlatformAgentSessionCleanupScheduler;
  auth?: PlatformAuthService;
}

export async function handleAgentSessionCleanupSchedulerRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentSessionCleanupSchedulerRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/runtime/agents/sessions/cleanup-scheduler")) {
    return false;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/agents/sessions/cleanup-scheduler") {
    await requireAgentSessionCleanupSchedulerAdmin(
      request,
      context.auth,
      "agent session cleanup scheduler status requires platform admin permission"
    );
    const scheduler = requireAgentSessionCleanupScheduler(context);
    sendJson(response, {
      ok: true,
      kind: "platform_agent_session_cleanup_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/sessions/cleanup-scheduler/start") {
    await requireAgentSessionCleanupSchedulerAdmin(
      request,
      context.auth,
      "agent session cleanup scheduler start requires platform admin permission"
    );
    const scheduler = requireAgentSessionCleanupScheduler(context);
    scheduler.start();
    sendJson(response, {
      ok: true,
      kind: "platform_agent_session_cleanup_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/sessions/cleanup-scheduler/stop") {
    await requireAgentSessionCleanupSchedulerAdmin(
      request,
      context.auth,
      "agent session cleanup scheduler stop requires platform admin permission"
    );
    const scheduler = requireAgentSessionCleanupScheduler(context);
    scheduler.stop();
    sendJson(response, {
      ok: true,
      kind: "platform_agent_session_cleanup_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/sessions/cleanup-scheduler/run") {
    await requireAgentSessionCleanupSchedulerAdmin(
      request,
      context.auth,
      "agent session cleanup scheduler run requires platform admin permission"
    );
    const scheduler = requireAgentSessionCleanupScheduler(context);
    sendJson(response, {
      ok: true,
      kind: "platform_agent_session_cleanup_scheduler_run",
      generatedAt: new Date().toISOString(),
      result: await scheduler.runOnce(),
      scheduler: scheduler.status()
    });
    return true;
  }

  return false;
}

function requireAgentSessionCleanupScheduler(
  context: AgentSessionCleanupSchedulerRouteContext
): PlatformAgentSessionCleanupScheduler {
  if (!context.scheduler) {
    throw new HttpRouteError("agent session cleanup scheduler is not available", 404);
  }
  return context.scheduler;
}

async function requireAgentSessionCleanupSchedulerAdmin(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  message: string
): Promise<void> {
  await requireRoutePermission(request, auth, PLATFORM_PERMISSION_PLATFORM_ADMIN, message);
}
