import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicFunctionDeploymentResponse,
  LogicFunctionDeploymentSaveRequest,
  LogicFunctionId
} from "#shared/logic";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, routeErrorBody } from "../../http/route_helpers.js";
import { requestFiniteNumberSchema, requestIdSchema, requestNonNegativeIntegerSchema, requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_LOGIC_MANAGE } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireLogicFunctionInRequestedProject } from "./logic_function_project_access.js";

interface LogicFunctionDeploymentRouteContext {
  logic: PlatformLogicService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const logicFunctionDeploymentSaveRequestSchema: z.ZodType<LogicFunctionDeploymentSaveRequest> = requestStrictObject({
  version: requestRequiredTextSchema,
  start: z.boolean(),
  configuration: requestStrictObject({
    cpuCores: requestFiniteNumberSchema.positive(),
    gpuCount: requestNonNegativeIntegerSchema,
    memoryMb: requestPositiveIntegerSchema,
    minReplicas: requestNonNegativeIntegerSchema,
    maxReplicas: requestPositiveIntegerSchema,
    environment: z.array(requestStrictObject({
      name: requestIdSchema,
      value: z.string().max(65_536).optional(),
      secretRef: requestIdSchema.optional()
    })).max(10_000)
  }).refine((value) => value.maxReplicas >= value.minReplicas, "maxReplicas must be at least minReplicas"),
  actor: requestIdSchema.optional()
});

export async function handleLogicFunctionDeploymentRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicFunctionDeploymentRouteContext
): Promise<boolean> {
  const deploymentRoute = matchRoutePath(
    url,
    "/api/logic/functions/:functionId/deployment"
  );
  const stopRoute = matchRoutePath(
    url,
    "/api/logic/functions/:functionId/deployment/stop"
  );
  const route = deploymentRoute ?? stopRoute;
  if (!route || !["GET", "PUT", "POST"].includes(request.method ?? "")) return false;
  if (stopRoute && request.method !== "POST") return false;
  if (deploymentRoute && !["GET", "PUT"].includes(request.method ?? "")) return false;
  try {
    const user = await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_LOGIC_MANAGE,
      "logic Function deployment requires logic management permission"
    );
    const filters = projectContextFiltersFromUrl(url);
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: request.method === "GET" ? "read" : "write",
      area: "logic"
    });
    const functionId = route.functionId as LogicFunctionId;
    const scopedFilters = { ...filters, ...access.accessOptions };
    const definition = await requireLogicFunctionInRequestedProject(
      context.logic,
      functionId,
      url,
      access,
      undefined,
      context.projects,
      request.method === "GET" ? "read" : "update"
    );
    if (!definition) {
      throw new LogicServiceError("logic function not found in requested project scope", 404);
    }
    const deployment = request.method === "GET"
      ? await context.logic.getFunctionDeployment?.(functionId, scopedFilters)
      : stopRoute
        ? await context.logic.stopFunctionDeployment?.(
            functionId,
            user.userId,
            scopedFilters
          )
        : await context.logic.saveFunctionDeployment?.(
            functionId,
            await readJsonBodyWithSchema(request, logicFunctionDeploymentSaveRequestSchema),
            user.userId,
            scopedFilters
          );
    if (deployment === undefined) {
      throw new LogicServiceError("logic Function deployment control is not attached", 503);
    }
    const body: LogicFunctionDeploymentResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      deployment: deployment ?? (() => {
        throw new LogicServiceError("Function deployment not found", 404);
      })()
    };
    sendJson(response, body);
  } catch (error) {
    sendJson(response, routeErrorBody(error), routeErrorStatus(error));
  }
  return true;
}

function routeErrorStatus(error: unknown): number {
  if (error instanceof LogicServiceError) return error.status;
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}
