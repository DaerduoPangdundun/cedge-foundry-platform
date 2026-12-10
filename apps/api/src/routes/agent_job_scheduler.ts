import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  readPositiveIntegerQueryParam
} from "../http/route_helpers.js";
import type { PlatformAgentJobScheduler } from "../platform/agents/jobs/platform_agent_job_scheduler.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import { summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence } from "../platform/agents/runtime/platform_agent_runtime_dynamic_subplan.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRouteSessionPermission, routeSessionTenantScope } from "./route_auth.js";

interface AgentJobSchedulerRouteContext {
  scheduler?: PlatformAgentJobScheduler;
  agents?: PlatformAgentStudioService;
  auth?: PlatformAuthService;
}

export async function handleAgentJobSchedulerRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentJobSchedulerRouteContext
): Promise<boolean> {
  if (
    !url.pathname.startsWith("/api/runtime/agents/jobs/scheduler") &&
    url.pathname !== "/api/runtime/agents/jobs/dynamic-node-queue"
  ) {
    return false;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/agents/jobs/dynamic-node-queue") {
    const session = await requireAgentJobSchedulerAdmin(
      request,
      context.auth,
      "agent runtime dynamic node queue requires platform admin permission"
    );
    const agents = requireAgentRuntimeDynamicNodeQueue(context);
    const body = await agents.listRuntimeDynamicNodeQueueItems(
      readPositiveIntegerQueryParam(url, "limit", 100),
      {
        ...projectContextFiltersFromUrl(url),
        ...routeSessionTenantScope(session)
      }
    );
    sendJson(response, {
      ...body,
      ...(body.terminalEvidence?.length && !body.terminalEvidenceSummary ? {
        terminalEvidenceSummary: summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence(body.terminalEvidence)
      } : {})
    });
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/agents/jobs/scheduler") {
    await requireAgentJobSchedulerAdmin(request, context.auth, "agent job scheduler status requires platform admin permission");
    const scheduler = requireAgentJobScheduler(context);
    sendJson(response, {
      ok: true,
      kind: "platform_agent_job_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/jobs/scheduler/start") {
    await requireAgentJobSchedulerAdmin(request, context.auth, "agent job scheduler start requires platform admin permission");
    const scheduler = requireAgentJobScheduler(context);
    scheduler.start();
    sendJson(response, {
      ok: true,
      kind: "platform_agent_job_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/jobs/scheduler/stop") {
    await requireAgentJobSchedulerAdmin(request, context.auth, "agent job scheduler stop requires platform admin permission");
    const scheduler = requireAgentJobScheduler(context);
    scheduler.stop();
    sendJson(response, {
      ok: true,
      kind: "platform_agent_job_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/agents/jobs/scheduler/run") {
    await requireAgentJobSchedulerAdmin(request, context.auth, "agent job scheduler run requires platform admin permission");
    const scheduler = requireAgentJobScheduler(context);
    sendJson(response, {
      ok: true,
      kind: "platform_agent_job_scheduler_run",
      generatedAt: new Date().toISOString(),
      result: await scheduler.runOnce(),
      scheduler: scheduler.status()
    });
    return true;
  }

  return false;
}

function requireAgentJobScheduler(context: AgentJobSchedulerRouteContext): PlatformAgentJobScheduler {
  if (!context.scheduler) {
    throw new HttpRouteError("agent job scheduler is not available", 404);
  }
  return context.scheduler;
}

function requireAgentRuntimeDynamicNodeQueue(context: AgentJobSchedulerRouteContext): Required<Pick<PlatformAgentStudioService, "listRuntimeDynamicNodeQueueItems">> {
  if (!context.agents?.listRuntimeDynamicNodeQueueItems) {
    throw new HttpRouteError("agent runtime dynamic node queue is not available", 404);
  }
  return {
    listRuntimeDynamicNodeQueueItems: context.agents.listRuntimeDynamicNodeQueueItems
  };
}

async function requireAgentJobSchedulerAdmin(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  message: string
) {
  return requireRouteSessionPermission(request, auth, PLATFORM_PERMISSION_PLATFORM_ADMIN, message);
}
