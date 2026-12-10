import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicFunctionBranchOperationRequest,
  LogicFunctionBranchOperationResponse,
  LogicFunctionId
} from "#shared/logic";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, routeErrorBody } from "../../http/route_helpers.js";
import { requestIdSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_LOGIC_MANAGE } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import {
  type PlatformLogicFunctionBranchOperations
} from "../../platform/logic/functions/platform_logic_function_branch_operations.js";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireLogicFunctionInRequestedProject } from "./logic_function_project_access.js";

interface LogicFunctionBranchRouteContext {
  logic: PlatformLogicService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const logicFunctionBranchOperationRequestSchema: z.ZodType<LogicFunctionBranchOperationRequest> = requestStrictObject({
  branchName: requestIdSchema,
  versionTarget: requestRequiredTextSchema
});

export async function handleLogicFunctionBranchRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicFunctionBranchRouteContext
): Promise<boolean> {
  const rebaseRoute = matchRoutePath(url, "/api/logic/functions/:functionId/branches/rebase");
  const mergeRoute = matchRoutePath(url, "/api/logic/functions/:functionId/branches/merge");
  const route = rebaseRoute ?? mergeRoute;
  if (request.method !== "POST" || !route) return false;
  try {
    const user = await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_LOGIC_MANAGE,
      "logic Function branch changes require logic management permission"
    );
    const body = branchOperationRequest(
      await readJsonBodyWithSchema(request, logicFunctionBranchOperationRequestSchema)
    );
    const filters = projectContextFiltersFromUrl(url);
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: "write",
      area: "logic"
    });
    const functionId = route.functionId as LogicFunctionId;
    const branchContext = {
      branchName: body.branchName,
      versionTarget: body.versionTarget
    };
    const definition = await requireLogicFunctionInRequestedProject(
      context.logic,
      functionId,
      url,
      access,
      branchContext,
      context.projects,
      "update"
    );
    if (!definition) {
      throw new LogicServiceError("logic function not found in requested project scope", 404);
    }
    const branchLogic = context.logic as PlatformLogicService
      & Partial<PlatformLogicFunctionBranchOperations>;
    const operation = rebaseRoute ? "rebase" : "merge";
    const result = operation === "rebase"
      ? await branchLogic.rebaseFunctionBranch?.(functionId, body, user.userId, {
          ...filters,
          ...access.accessOptions
        })
      : await branchLogic.mergeFunctionBranch?.(functionId, body, user.userId, {
          ...filters,
          ...access.accessOptions
        });
    if (!result) {
      throw new LogicServiceError("logic Function branch operations are not attached", 503);
    }
    const responseBody: LogicFunctionBranchOperationResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      operation,
      functionId,
      branchName: body.branchName,
      versionTarget: body.versionTarget,
      draft: result.draft
    };
    sendJson(response, responseBody);
  } catch (error) {
    sendJson(response, routeErrorBody(error), routeErrorStatus(error));
  }
  return true;
}

function branchOperationRequest(
  body: LogicFunctionBranchOperationRequest
): LogicFunctionBranchOperationRequest {
  const branchName = body.branchName?.trim();
  const versionTarget = body.versionTarget?.trim();
  if (!branchName || !versionTarget) {
    throw new LogicServiceError("Function branchName and versionTarget are required", 400);
  }
  return { branchName, versionTarget };
}

function routeErrorStatus(error: unknown): number {
  if (error instanceof LogicServiceError) return error.status;
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}
