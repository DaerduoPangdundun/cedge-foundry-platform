import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  GovernedExternalTaskCancelRequest,
  GovernedExternalTaskClaimRequest,
  GovernedExternalTaskCompleteRequest,
  GovernedExternalTaskEnqueueRequest,
  GovernedExternalTaskHeartbeatRequest,
  GovernedExternalTaskRetryRequest,
  GovernedExternalTaskWorkerHeartbeatRequest,
  GovernedExternalTaskWorkerLifecycleRequest
} from "#shared";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../platform/identity/platform_auth.js";
import type { PlatformControlPanelService } from "../core/runtime/platform_runtime_services.js";
import {
  GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER,
  type GovernedExternalTaskService
} from "../platform/governed-tasks/governed_external_task_service.js";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import {
  requireRoutePermission,
  requireRouteSessionPermission,
  routeSessionTenantScope
} from "./route_auth.js";
import {
  governedTaskClaimRequestBodySchema,
  governedTaskCompleteRequestBodySchema,
  governedTaskEnqueueRequestBodySchema,
  governedTaskHeartbeatRequestBodySchema,
  governedTaskReasonRequestBodySchema,
  governedTaskWorkerHeartbeatRequestBodySchema,
  governedTaskWorkerLifecycleRequestBodySchema
} from "./governed-tasks/governed_task_request_schemas.js";

interface GovernedTaskRouteContext {
  tasks: GovernedExternalTaskService;
  controlPanel?: PlatformControlPanelService;
  auth?: PlatformAuthService;
}

export async function handleGovernedTaskRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: GovernedTaskRouteContext
): Promise<boolean> {
  if (url.pathname === "/api/runtime/backups/postgres" && request.method === "GET") {
    try {
      await requireTaskAdministrator(request, context);
      sendJson(response, await context.tasks.postgresBackupInventory());
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks" && request.method === "GET") {
    try {
      await requireTaskAdministrator(request, context);
      sendJson(response, await context.tasks.list(readLimit(url)));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks/alerts" && request.method === "GET") {
    try {
      await requireTaskAdministrator(request, context);
      sendJson(response, await context.tasks.listAlerts(readLimit(url)));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks" && request.method === "POST") {
    try {
      const session = await requireRouteSessionPermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "governed external tasks require platform admin permission"
      );
      const actor = session.user;
      const body = await readJsonBodyWithSchema(request, governedTaskEnqueueRequestBodySchema) as GovernedExternalTaskEnqueueRequest;
      if (!context.controlPanel?.getApproval || !context.controlPanel.consumeApproval) {
        throw new HttpRouteError("Control Panel approval lookup and consumption are required", 503);
      }
      const controlPanel = context.controlPanel.forTenant(routeSessionTenantScope(session));
      const prepared = context.tasks.prepareEnqueue(body);
      const approval = await controlPanel.getApproval!(body.approvalId);
      const actorId = actor.userId;
      const consumed = await controlPanel.consumeApproval!(body.approvalId, {
        consumer: GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER,
        idempotencyKey: prepared.consumptionKey,
        actor: actorId,
        expectedUpdatedAt: approval.updatedAt,
        evidence: { governedTaskId: body.taskId, requestDigest: prepared.requestDigest }
      });
      sendJson(response, await context.tasks.enqueue(body, {
        actor: actorId,
        approval: consumed.approval
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks/claim" && request.method === "POST") {
    try {
      const actor = await requireTaskWorker(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskClaimRequestBodySchema) as GovernedExternalTaskClaimRequest;
      await context.tasks.authorizeWorker(body.workerId, actor.userId, { requireActive: true });
      sendJson(response, await context.tasks.claim(body));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks/workers/lifecycle-events" && request.method === "GET") {
    try {
      await requireTaskAdministrator(request, context);
      sendJson(response, await context.tasks.listWorkerLifecycleAudit(
        readLimit(url),
        url.searchParams.get("workerId") ?? undefined
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const workerLifecycle = matchRoutePath(url, "/api/runtime/governed-tasks/workers/:workerId/lifecycle");
  if (workerLifecycle && request.method === "POST") {
    try {
      const actor = await requireTaskAdministrator(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskWorkerLifecycleRequestBodySchema) as GovernedExternalTaskWorkerLifecycleRequest;
      sendJson(response, await context.tasks.setWorkerLifecycle(
        workerLifecycle.workerId,
        body,
        actor.username || actor.displayName || actor.userId
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks/workers/heartbeat" && request.method === "POST") {
    try {
      const actor = await requireTaskWorker(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskWorkerHeartbeatRequestBodySchema) as GovernedExternalTaskWorkerHeartbeatRequest;
      sendJson(response, await context.tasks.heartbeatWorker(body, actor.userId));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/runtime/governed-tasks/workers/self" && request.method === "GET") {
    try {
      const actor = await requireTaskWorker(request, context);
      sendJson(response, await context.tasks.getWorker(url.searchParams.get("workerId") ?? "", actor.userId));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const heartbeat = matchRoutePath(url, "/api/runtime/governed-tasks/:runId/heartbeat");
  if (heartbeat && request.method === "POST") {
    try {
      const actor = await requireTaskWorker(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskHeartbeatRequestBodySchema) as GovernedExternalTaskHeartbeatRequest;
      await context.tasks.authorizeWorker(body.workerId, actor.userId);
      sendJson(response, await context.tasks.heartbeat(heartbeat.runId, body));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const complete = matchRoutePath(url, "/api/runtime/governed-tasks/:runId/complete");
  if (complete && request.method === "POST") {
    try {
      const actor = await requireTaskWorker(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskCompleteRequestBodySchema) as GovernedExternalTaskCompleteRequest;
      await context.tasks.authorizeWorker(body.workerId, actor.userId);
      sendJson(response, await context.tasks.complete(complete.runId, body));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const cancel = matchRoutePath(url, "/api/runtime/governed-tasks/:runId/cancel");
  if (cancel && request.method === "POST") {
    try {
      const actor = await requireTaskAdministrator(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskReasonRequestBodySchema) as GovernedExternalTaskCancelRequest;
      sendJson(response, await context.tasks.cancel(
        cancel.runId,
        body,
        actor.username || actor.displayName || actor.userId
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const retry = matchRoutePath(url, "/api/runtime/governed-tasks/:runId/retry");
  if (retry && request.method === "POST") {
    try {
      const actor = await requireTaskAdministrator(request, context);
      const body = await readJsonBodyWithSchema(request, governedTaskReasonRequestBodySchema) as GovernedExternalTaskRetryRequest;
      sendJson(response, await context.tasks.retry(
        retry.runId,
        body,
        actor.username || actor.displayName || actor.userId
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

async function requireTaskWorker(request: IncomingMessage, context: GovernedTaskRouteContext) {
  return requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
    "governed external task worker permission is required"
  );
}

async function requireTaskAdministrator(request: IncomingMessage, context: GovernedTaskRouteContext) {
  return requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "governed external tasks require platform admin permission"
  );
}

function readLimit(url: URL): number {
  const raw = url.searchParams.get("limit");
  if (!raw) return 100;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new HttpRouteError("governed external task limit must be an integer between 1 and 500", 400);
  }
  return limit;
}
