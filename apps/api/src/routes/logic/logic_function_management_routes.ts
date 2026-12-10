import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  LogicFunctionAlertSubscriptionResponse,
  LogicFunctionAlertSubscriptionUpsertRequest,
  LogicFunctionDefinition,
  LogicFunctionId,
  LogicFunctionMonitoringResponse,
  LogicFunctionMonitorResponse,
  LogicFunctionMonitorsResponse,
  LogicFunctionMonitorUpsertRequest,
  LogicFunctionPublicationSurfacesUpdateRequest,
  LogicFunctionResponse,
  LogicFunctionRuntimeConfigurationUpdateRequest,
  LogicFunctionVersionsResponse,
  LogicEvalSuiteCreateRequest,
  LogicEvalEvaluatorCatalogResponse,
  LogicEvalSuiteResponse,
  LogicEvalSuiteUpdateRequest,
  LogicPublicationSurface
} from "#shared/logic";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import {
  PLATFORM_PERMISSION_LOGIC_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { LogicServiceError } from "../../platform/logic/platform_logic.js";
import type { PlatformLogicEvalSuiteManagement } from "../../platform/logic/evaluation/platform_logic_eval_suites.js";
import { logicEvalEvaluatorCatalog } from "../../platform/logic/evaluation/platform_logic_eval_run_model.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, routeErrorBody } from "../../http/route_helpers.js";
import { handleLogicFunctionBranchRoutes } from "./logic_function_branch_routes.js";
import { handleLogicFunctionDeploymentRoutes } from "./logic_function_deployment_routes.js";
import { handleLogicFunctionReleaseRoutes } from "./logic_function_release_routes.js";
import {
  routeLogicBranchContext,
  routeLogicRuntimeConfiguration,
  type RouteLogicBranchContext
} from "./logic_function_route_model.js";
import { requireRoutePermission, requireRouteUser } from "../route_auth.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";
import {
  logicEvalSuiteCreateRequestBodySchema,
  logicEvalSuiteUpdateRequestBodySchema,
  logicFunctionAlertSubscriptionUpsertRequestBodySchema,
  logicFunctionMonitorUpsertRequestBodySchema,
  logicFunctionPublicationSurfacesUpdateRequestBodySchema,
  logicFunctionRuntimeConfigurationUpdateRequestBodySchema
} from "./logic_function_management_request_schemas.js";

interface LogicFunctionManagementContext {
  logic: PlatformLogicService;
  code?: PlatformCodeService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
}

export interface LogicFunctionManagementDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    context: LogicFunctionManagementContext,
    filters: PlatformProjectContextFilters,
    mode: "read" | "write"
  ) => Promise<RouteProjectAccessResult>;
  requireFunction: (
    logic: PlatformLogicService,
    functionId: LogicFunctionId,
    url: URL,
    access: RouteProjectAccessResult,
    branchContext?: RouteLogicBranchContext,
    repositoryAction?: "read" | "update"
  ) => Promise<LogicFunctionDefinition | null>;
  notFoundMessage: (url: URL) => string;
  publicationSurfaces: (value: unknown) => LogicPublicationSurface[];
  monitoringWindow: (url: URL) => { from: string; to: string };
  routeErrorStatus: (error: unknown) => number;
}

export async function handleLogicFunctionManagementRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicFunctionManagementContext,
  dependencies: LogicFunctionManagementDependencies
): Promise<boolean> {
  const { logic } = context;
  const functionRoute = matchRoutePath(url, "/api/logic/functions/:functionId");
  const versionsRoute = matchRoutePath(url, "/api/logic/functions/:functionId/versions");
  const monitoringRoute = matchRoutePath(url, "/api/logic/functions/:functionId/monitoring");
  const monitorsRoute = matchRoutePath(url, "/api/logic/functions/:functionId/monitoring/monitors");
  const reconcileRoute = matchRoutePath(url, "/api/logic/functions/:functionId/monitoring/reconcile");
  const subscriptionsRoute = matchRoutePath(url, "/api/logic/functions/:functionId/monitoring/subscriptions");
  const publicationRoute = matchRoutePath(url, "/api/logic/functions/:functionId/publication-surfaces");
  const runtimeRoute = matchRoutePath(url, "/api/logic/functions/:functionId/runtime-configuration");
  const versionRuntimeRoute = matchRoutePath(url, "/api/logic/functions/:functionId/versions/:version/runtime-configuration");
  const evalSuiteRoute = matchRoutePath(url, "/api/logic/eval-suites/:suiteId");

  if (request.method === "GET" && url.pathname === "/api/logic/evaluators") {
    try {
      await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      if (!filters.projectId) throw new LogicServiceError("Evaluation evaluator catalog requires projectId", 400);
      const functionId = url.searchParams.get("functionId")?.trim() as LogicFunctionId | undefined;
      if (!functionId) throw new LogicServiceError("Evaluation evaluator catalog requires functionId", 400);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const definition = await dependencies.requireFunction(logic, functionId, url, access);
      if (!definition) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const result: LogicEvalEvaluatorCatalogResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        functionId,
        evaluators: logicEvalEvaluatorCatalog(definition)
      };
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/logic/eval-suites") {
    try {
      const user = await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "Evaluation Suite creation requires logic management permission");
      const filters = projectContextFiltersFromUrl(url);
      if (!filters.projectId) throw new LogicServiceError("Evaluation Suite creation requires projectId", 400);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const body = await readJsonBodyWithSchema(request, logicEvalSuiteCreateRequestBodySchema) as LogicEvalSuiteCreateRequest;
      const management = logic as PlatformLogicService & Partial<PlatformLogicEvalSuiteManagement>;
      if (!management.createEvalSuite) throw new LogicServiceError("Evaluation Suite management is not attached", 503);
      const suite = await management.createEvalSuite(
        { ...body, projectId: filters.projectId },
        user.userId,
        { ...filters, ...access.accessOptions }
      );
      const result: LogicEvalSuiteResponse = { ok: true, generatedAt: new Date().toISOString(), suite };
      sendJson(response, result, 201);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "PUT" && evalSuiteRoute) {
    try {
      const user = await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "Evaluation Suite update requires logic management permission");
      const filters = projectContextFiltersFromUrl(url);
      if (!filters.projectId) throw new LogicServiceError("Evaluation Suite update requires projectId", 400);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const body = await readJsonBodyWithSchema(request, logicEvalSuiteUpdateRequestBodySchema) as LogicEvalSuiteUpdateRequest;
      const management = logic as PlatformLogicService & Partial<PlatformLogicEvalSuiteManagement>;
      if (!management.updateEvalSuite) throw new LogicServiceError("Evaluation Suite management is not attached", 503);
      const suite = await management.updateEvalSuite(evalSuiteRoute.suiteId, body, user.userId, {
        ...filters,
        ...access.accessOptions
      });
      const result: LogicEvalSuiteResponse = { ok: true, generatedAt: new Date().toISOString(), suite };
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (await handleLogicFunctionBranchRoutes(request, response, url, context)) return true;
  if (await handleLogicFunctionReleaseRoutes(request, response, url, context)) return true;
  if (await handleLogicFunctionDeploymentRoutes(request, response, url, context)) return true;

  if (request.method === "GET" && monitorsRoute) {
    try {
      const user = await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const functionId = monitorsRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access)) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      if (!logic.listFunctionMonitors) throw new LogicServiceError("logic Function monitors are not attached", 503);
      const listed = await logic.listFunctionMonitors(functionId, { ...filters, ...access.accessOptions });
      const body: LogicFunctionMonitorsResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        ...listed,
        subscriptions: listed.subscriptions?.filter((item) => item.userId === user.userId),
        notifications: listed.notifications?.filter((item) => item.userId === user.userId)
      };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if ((request.method === "POST" || request.method === "PUT") && monitorsRoute) {
    try {
      const user = await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic Function monitor changes require logic management permission");
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const functionId = monitorsRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access, undefined, "update")) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      if (!logic.upsertFunctionMonitor) throw new LogicServiceError("logic Function monitor management is not attached", 503);
      const requestBody = await readJsonBodyWithSchema(request, logicFunctionMonitorUpsertRequestBodySchema) as LogicFunctionMonitorUpsertRequest;
      const monitor = await logic.upsertFunctionMonitor(
        { ...requestBody, functionId }, user.userId, { ...filters, ...access.accessOptions }
      );
      const body: LogicFunctionMonitorResponse = { ok: true, generatedAt: new Date().toISOString(), monitor };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "POST" && reconcileRoute) {
    try {
      await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic Function monitor reconciliation requires logic management permission");
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const functionId = reconcileRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access, undefined, "update")) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      if (!logic.reconcileFunctionMonitors || !logic.listFunctionMonitors) {
        throw new LogicServiceError("logic Function monitor reconciliation is not attached", 503);
      }
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      await logic.reconcileFunctionMonitors(functionId, { ...filters, ...access.accessOptions });
      const listed = await logic.listFunctionMonitors(functionId, { ...filters, ...access.accessOptions });
      const body: LogicFunctionMonitorsResponse = { ok: true, generatedAt: new Date().toISOString(), ...listed };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "POST" && subscriptionsRoute) {
    try {
      const user = await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const functionId = subscriptionsRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access)) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      if (!logic.upsertFunctionAlertSubscription) {
        throw new LogicServiceError("logic Function alert subscriptions are not attached", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, logicFunctionAlertSubscriptionUpsertRequestBodySchema) as LogicFunctionAlertSubscriptionUpsertRequest;
      const subscription = await logic.upsertFunctionAlertSubscription(
        { ...requestBody, functionId }, user.userId, { ...filters, ...access.accessOptions }
      );
      const body: LogicFunctionAlertSubscriptionResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        subscription
      };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "GET" && monitoringRoute) {
    try {
      await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const functionId = monitoringRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access)) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      if (!logic.functionMonitoring) throw new LogicServiceError("logic function monitoring is not attached", 503);
      const window = dependencies.monitoringWindow(url);
      const body: LogicFunctionMonitoringResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        monitoring: await logic.functionMonitoring(functionId, window.from, window.to, {
          ...filters,
          ...access.accessOptions
        })
      };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "GET" && versionsRoute) {
    try {
      await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const functionId = versionsRoute.functionId as LogicFunctionId;
      const definition = await dependencies.requireFunction(logic, functionId, url, access);
      if (!definition) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const version = url.searchParams.get("version")?.trim() || undefined;
      const versions = await logic.listFunctionVersions?.(functionId, {
        ...filters,
        ...routeLogicBranchContext(url),
        ...access.accessOptions,
        ...(version ? { version } : {})
      }) ?? [];
      const binding = definition.projectBinding;
      const body: LogicFunctionVersionsResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        functionId,
        versions: version ? versions.filter(record => record.functionId === functionId && record.version === version
          && record.definition.id === functionId && record.definition.version === version
          && record.definition.projectBinding?.projectId === binding?.projectId
          && record.definition.projectBinding?.resourceId === binding?.resourceId) : versions
      };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "PATCH" && publicationRoute) {
    try {
      const user = await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic function publication changes require logic management permission");
      const body = await readJsonBodyWithSchema(request, logicFunctionPublicationSurfacesUpdateRequestBodySchema) as LogicFunctionPublicationSurfacesUpdateRequest;
      const surfaces = dependencies.publicationSurfaces(body.surfaces);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const functionId = publicationRoute.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access, undefined, "update")) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const updated = await logic.updateFunctionPublicationSurfaces(functionId, surfaces, {
        actor: user.userId,
        filters: { ...filters, ...access.accessOptions }
      });
      const result: LogicFunctionResponse = { ok: true, generatedAt: new Date().toISOString(), function: updated };
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "PATCH" && (versionRuntimeRoute || runtimeRoute)) {
    try {
      const user = await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic function runtime configuration changes require logic management permission");
      const body = await readJsonBodyWithSchema(request, logicFunctionRuntimeConfigurationUpdateRequestBodySchema) as LogicFunctionRuntimeConfigurationUpdateRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const route = versionRuntimeRoute ?? runtimeRoute!;
      const functionId = route.functionId as LogicFunctionId;
      if (!await dependencies.requireFunction(logic, functionId, url, access, undefined, "update")) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const updated = await logic.updateFunctionRuntimeConfiguration(
        functionId,
        routeLogicRuntimeConfiguration(body),
        {
          actor: user.userId,
          ...(versionRuntimeRoute ? { version: versionRuntimeRoute.version } : {}),
          filters: { ...filters, ...access.accessOptions }
        }
      );
      const result: LogicFunctionResponse = { ok: true, generatedAt: new Date().toISOString(), function: updated };
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "GET" && functionRoute) {
    await requireRouteUser(request, context.auth);
    const access = await dependencies.requireProjectAccess(
      request, context, projectContextFiltersFromUrl(url), "read"
    );
    const functionId = functionRoute.functionId as LogicFunctionId;
    const definition = await dependencies.requireFunction(logic, functionId, url, access);
    if (!definition) {
      sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
      return true;
    }
    const body: LogicFunctionResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      function: definition
    };
    sendJson(response, body);
    return true;
  }

  return false;
}
