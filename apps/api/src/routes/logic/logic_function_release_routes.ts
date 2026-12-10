import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicFunctionId,
  LogicFunctionRollbackRequest,
  LogicFunctionRollbackResponse
} from "#shared/logic";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, routeErrorBody } from "../../http/route_helpers.js";
import { requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_LOGIC_MANAGE } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireLogicFunctionInRequestedProject } from "./logic_function_project_access.js";

interface LogicFunctionReleaseRouteContext {
  logic: PlatformLogicService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const logicFunctionRollbackRequestSchema = requestStrictObject({
  sourceVersion: requestRequiredTextSchema.max(128),
  targetVersion: requestRequiredTextSchema.max(128),
  reason: requestRequiredTextSchema,
  actor: requestRequiredTextSchema.max(320).optional()
}) satisfies z.ZodType<LogicFunctionRollbackRequest>;

export async function handleLogicFunctionReleaseRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicFunctionReleaseRouteContext
): Promise<boolean> {
  const route = matchRoutePath(
    url,
    "/api/logic/functions/:functionId/versions/rollback"
  );
  if (request.method !== "POST" || !route) return false;
  try {
    const user = await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_LOGIC_MANAGE,
      "logic Function rollback requires logic management permission"
    );
    const body = rollbackRequest(await readJsonBodyWithSchema(request, logicFunctionRollbackRequestSchema));
    const filters = projectContextFiltersFromUrl(url);
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: "write",
      area: "logic"
    });
    const functionId = route.functionId as LogicFunctionId;
    const definition = await requireLogicFunctionInRequestedProject(
      context.logic,
      functionId,
      url,
      access,
      undefined,
      context.projects,
      "update"
    );
    if (!definition) {
      throw new LogicServiceError("logic function not found in requested project scope", 404);
    }
    const result = await context.logic.rollbackFunctionVersion?.(
      functionId,
      body,
      user.userId,
      {
        ...filters,
        ...access.accessOptions
      }
    );
    if (!result) {
      throw new LogicServiceError("logic Function rollback is not attached", 503);
    }
    const responseBody: LogicFunctionRollbackResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      functionId,
      sourceVersion: body.sourceVersion,
      targetVersion: body.targetVersion,
      draft: result.draft
    };
    sendJson(response, responseBody);
  } catch (error) {
    sendJson(response, routeErrorBody(error), routeErrorStatus(error));
  }
  return true;
}

function rollbackRequest(
  body: LogicFunctionRollbackRequest
): LogicFunctionRollbackRequest {
  const sourceVersion = body.sourceVersion?.trim();
  const targetVersion = body.targetVersion?.trim();
  const reason = body.reason?.trim();
  if (!sourceVersion || !targetVersion || !reason) {
    throw new LogicServiceError(
      "Function rollback requires sourceVersion, targetVersion, and reason",
      400
    );
  }
  return { sourceVersion, targetVersion, reason };
}

function routeErrorStatus(error: unknown): number {
  if (error instanceof LogicServiceError) return error.status;
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}
