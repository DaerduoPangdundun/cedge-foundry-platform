import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicEvalRunComparisonResponse,
  LogicEvalRunId,
  LogicEvalRunResponse,
  LogicEvalRunsResponse,
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteRunResponse,
  LogicFunctionDefinition,
  LogicFunctionId,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicRunId,
  LogicRegistryResponse,
  LogicRunsResponse
} from "#shared/logic";
import {
  platformDatasetKernelReadModelFromLogicEvalRuns,
  platformDatasetKernelReadModelFromLogicRunAndEvalHistory,
  platformDatasetKernelReadModelFromLogicRuns
} from "#shared/platform-dataset-kernel";
import type { PlatformSecretActor } from "#shared/secrets";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  requireApplicationRestriction
} from "../applications/application_restrictions.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, routeErrorBody } from "../../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject, requestStringListSchema, requestTextSchema } from "../../http/request_schema.js";
import { LogicServiceError } from "../../platform/logic/platform_logic.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";

const logicRequestSecretActorSchema = requestStrictObject({
  userId: requestIdSchema.optional(),
  username: requestIdSchema.optional(),
  displayName: requestTextSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  teamId: requestIdSchema.optional(),
  teamIds: requestStringListSchema.optional()
});

const logicEvalSuiteRunRequestSchema: z.ZodType<LogicEvalSuiteRunRequest> = requestStrictObject({
  suiteId: requestIdSchema,
  functionId: requestIdSchema.optional(),
  caseIds: requestStringListSchema.optional(),
  iterations: requestPositiveIntegerSchema.max(10).optional(),
  experiment: requestStrictObject({
    name: requestTextSchema,
    parameters: z.record(z.string(), z.array(z.json()).min(1).max(25))
  }).optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  mode: z.enum(["read_only", "proposal", "auto_execute"]).optional(),
  actor: requestIdSchema.optional(),
  credentialActor: logicRequestSecretActorSchema.optional(),
  dryRun: z.boolean().optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
});

const logicFunctionRunRequestSchema = requestStrictObject({
  functionId: requestIdSchema,
  version: requestTextSchema.optional(),
  versionRange: requestTextSchema.optional(),
  branchName: requestIdSchema.optional(),
  versionTarget: requestTextSchema.optional(),
  input: z.record(z.string(), z.json()),
  inputBindings: z.record(z.string(), requestStrictObject({
    kind: z.literal("object_query"),
    objectTypeId: requestIdSchema,
    filterExpression: z.record(z.string(), z.json()).optional(),
    limit: requestPositiveIntegerSchema.max(100_000)
  })).optional(),
  mode: z.enum(["read_only", "proposal", "auto_execute"]).optional(),
  actor: requestIdSchema.optional(),
  credentialActor: logicRequestSecretActorSchema.optional(),
  dryRun: z.boolean().optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
});
import {
  PLATFORM_PERMISSION_LOGIC_RUN,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  requireRoutePermission,
  requireRouteUser
} from "../route_auth.js";
import {
  type RouteProjectAccessResult,
  type RouteProjectAccessMode
} from "../access/route_project_access.js";
import {
  type RouteLogicBranchContext
} from "./logic_function_route_model.js";
import { resolveLogicRunInputBindings } from "./logic_run_input_bindings.js";
import { routeObjectReadAccessRequest } from "../access/route_object_set_principal.js";

export interface LogicRunHistoryRouteContext {
  logic: PlatformLogicService;
  code?: PlatformCodeService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
}

type LogicActorRoutedBody = {
  actor?: string;
  credentialActor?: PlatformSecretActor;
  organizationId?: string;
  spaceId?: string;
};

export interface LogicRunHistoryRouteDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    context: LogicRunHistoryRouteContext,
    filters: PlatformProjectContextFilters,
    mode: RouteProjectAccessMode
  ) => Promise<RouteProjectAccessResult>;
  withCurrentActor: <T extends LogicActorRoutedBody>(
    request: IncomingMessage,
    auth: PlatformAuthService | undefined,
    body: T
  ) => Promise<T>;
  requireFunction: (
    logic: PlatformLogicService,
    functionId: LogicFunctionId,
    url: URL,
    access: RouteProjectAccessResult,
    branchContext?: RouteLogicBranchContext
  ) => Promise<LogicFunctionDefinition | null>;
  functionRunOptions: (
    request: IncomingMessage,
    context: LogicRunHistoryRouteContext,
    definition: LogicFunctionDefinition,
    url: URL
  ) => Promise<Parameters<PlatformLogicService["runFunction"]>[1]>;
  functionVisibleInScope: (
    definition: LogicFunctionDefinition,
    filters: PlatformProjectContextFilters
  ) => boolean;
  notFoundMessage: (url: URL) => string;
  routeErrorStatus: (error: unknown) => number;
}

function logicHistoryScope(
  filters: PlatformProjectContextFilters,
  access: RouteProjectAccessResult
): { projectId?: string; resourceId?: string; organizationId: string; spaceId: string } {
  return {
    projectId: filters.projectId,
    resourceId: filters.resourceId,
    organizationId: access.organizationId,
    spaceId: access.spaceId
  };
}

async function bestEffortLogicRunHistoryKernelRead(
  logic: PlatformLogicService,
  scope: ReturnType<typeof logicHistoryScope> & { actorId?: string }
): Promise<Awaited<ReturnType<NonNullable<PlatformLogicService["runHistoryKernelRead"]>>>> {
  // The active view is a project aggregate. Actor-filtered history must be
  // derived only from visible rows so it cannot disclose hidden run metadata.
  if (scope.actorId) return undefined;
  try {
    return await logic.runHistoryKernelRead?.(scope);
  } catch {
    // Run rows are authoritative for this endpoint. DatasetKernel evidence is
    // supplemental and must not make otherwise readable execution history fail.
    return undefined;
  }
}

export async function handleLogicRunHistoryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicRunHistoryRouteContext,
  dependencies: LogicRunHistoryRouteDependencies
): Promise<boolean> {
  const { logic } = context;

  if (request.method === "GET" && url.pathname === "/api/logic/runs") {
    const user = await requireRouteUser(request, context.auth);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const historyScope = { ...logicHistoryScope(filters, access), actorId: user.userId };
    const generatedAt = new Date().toISOString();
    const runs = await logic.listRuns(limit, historyScope);
    const runHistoryRead = await bestEffortLogicRunHistoryKernelRead(logic, historyScope);
    const body: LogicRunsResponse = {
      ok: true,
      generatedAt,
      runs,
      kernel: platformDatasetKernelReadModelFromLogicRuns({
        generatedAt,
        runs,
        projectId: filters.projectId,
        resourceId: filters.resourceId,
        activeView: runHistoryRead?.activeView
      }),
      ...(runHistoryRead?.kernelRead ? { kernelRead: runHistoryRead.kernelRead } : {})
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/logic/eval-runs") {
    const user = await requireRouteUser(request, context.auth);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const experimentId = url.searchParams.get("experimentId")?.trim();
    const historyScope = {
      ...logicHistoryScope(filters, access),
      actorId: user.userId,
      ...(experimentId ? { experimentId } : {})
    };
    const generatedAt = new Date().toISOString();
    const evalRuns = await logic.listEvalRuns(limit, historyScope);
    const runHistoryRead = await bestEffortLogicRunHistoryKernelRead(logic, historyScope);
    const body: LogicEvalRunsResponse = {
      ok: true,
      generatedAt,
      evalRuns,
      kernel: platformDatasetKernelReadModelFromLogicEvalRuns({
        generatedAt,
        evalRuns,
        projectId: filters.projectId,
        resourceId: filters.resourceId,
        activeView: runHistoryRead?.activeView
      }),
      ...(runHistoryRead?.kernelRead ? { kernelRead: runHistoryRead.kernelRead } : {})
    };
    sendJson(response, body);
    return true;
  }

  const evalRunCompareRoute = matchRoutePath(url, "/api/logic/eval-runs/:candidateEvalRunId/compare");
  if (request.method === "GET" && evalRunCompareRoute) {
    const user = await requireRouteUser(request, context.auth);
    const candidateEvalRunId = evalRunCompareRoute.candidateEvalRunId as LogicEvalRunId;
    const baselineEvalRunId = url.searchParams.get("baselineEvalRunId") as LogicEvalRunId | null;
    if (!validRunId(candidateEvalRunId)) {
      sendJson(response, { error: "invalid logic candidate eval run id" }, 400);
      return true;
    }
    if (!baselineEvalRunId || !validRunId(baselineEvalRunId)) {
      sendJson(response, { error: "invalid logic baseline eval run id" }, 400);
      return true;
    }
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const result: LogicEvalRunComparisonResponse = await logic.compareEvalRuns(
        { baselineEvalRunId, candidateEvalRunId },
        { ...logicHistoryScope(filters, access), actorId: user.userId }
      );
      sendJson(response, {
        ...result,
        kernel: platformDatasetKernelReadModelFromLogicEvalRuns({
          generatedAt: result.generatedAt,
          evalRuns: [result.baseline, result.candidate],
          projectId: filters.projectId,
          resourceId: filters.resourceId
        })
      } satisfies LogicEvalRunComparisonResponse);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  const evalRunRoute = matchRoutePath(url, "/api/logic/eval-runs/:evalRunId");
  if (request.method === "GET" && evalRunRoute) {
    const user = await requireRouteUser(request, context.auth);
    const evalRunId = evalRunRoute.evalRunId as LogicEvalRunId;
    if (!validRunId(evalRunId)) {
      sendJson(response, { error: "invalid logic eval run id" }, 400);
      return true;
    }
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const evalRun = await logic.getEvalRun(evalRunId, {
      ...logicHistoryScope(filters, access),
      actorId: user.userId
    });
    if (!evalRun) {
      sendJson(response, { error: "logic eval run not found" }, 404);
      return true;
    }
    const body: LogicEvalRunResponse = {
      ok: true,
      evalRun,
      kernel: platformDatasetKernelReadModelFromLogicEvalRuns({
        generatedAt: new Date().toISOString(),
        evalRuns: [evalRun],
        projectId: filters.projectId,
        resourceId: filters.resourceId
      })
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/logic/eval-runs") {
    try {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_LOGIC_RUN,
        "logic eval runs require logic run permission"
      );
      const body = await readJsonBodyWithSchema(request, logicEvalSuiteRunRequestSchema);
      const routedBody = await dependencies.withCurrentActor(request, context.auth, body);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "write");
      const registry: LogicRegistryResponse = await logic.registry({
        ...filters,
        ...access.accessOptions
      });
      const suite = registry.evalSuites.find((candidate) => candidate.id === routedBody.suiteId);
      const definition = suite
        ? registry.functions.find((candidate) => candidate.id === (routedBody.functionId ?? suite.functionId))
        : null;
      if (!suite || !definition || !dependencies.functionVisibleInScope(definition, filters)) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const functionOptions = await dependencies.functionRunOptions(request, context, definition, url);
      const result: LogicEvalSuiteRunResponse = await logic.runEvalSuite(
        {
          ...routedBody,
          ...filters,
          ...access.accessOptions
        },
        {
          principal: functionOptions?.principal,
          objectAccess: functionOptions?.objectAccess,
          executionAuthority: functionOptions?.executionAuthority
        }
      );
      const activeView = await logic.runHistoryActiveView?.({
        projectId: result.evalRun.projectId ?? filters.projectId,
        resourceId: result.evalRun.resourceId ?? filters.resourceId,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      });
      sendJson(response, {
        ...result,
        kernel: platformDatasetKernelReadModelFromLogicRunAndEvalHistory({
          generatedAt: new Date().toISOString(),
          runs: result.functionRuns,
          evalRuns: [result.evalRun],
          projectId: result.evalRun.projectId ?? filters.projectId,
          resourceId: result.evalRun.resourceId ?? filters.resourceId,
          activeView
        })
      } satisfies LogicEvalSuiteRunResponse);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  const runRoute = matchRoutePath(url, "/api/logic/runs/:runId");
  if (request.method === "GET" && runRoute) {
    const user = await requireRouteUser(request, context.auth);
    const runId = runRoute.runId as LogicRunId;
    if (!validRunId(runId)) {
      sendJson(response, { error: "invalid logic run id" }, 400);
      return true;
    }
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const run = await logic.getRun(runId, {
      ...logicHistoryScope(filters, access),
      actorId: user.userId
    });
    if (!run) {
      sendJson(response, { error: "logic run not found" }, 404);
      return true;
    }
    const body: LogicFunctionRunResponse = {
      ok: true,
      run,
      kernel: platformDatasetKernelReadModelFromLogicRuns({
        generatedAt: new Date().toISOString(),
        runs: [run],
        projectId: filters.projectId,
        resourceId: filters.resourceId
      })
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/logic/runs") {
    try {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_LOGIC_RUN,
        "logic runs require logic run permission"
      );
      const body = await readJsonBodyWithSchema(request, logicFunctionRunRequestSchema) as unknown as LogicFunctionRunRequest;
      const routedBody = await dependencies.withCurrentActor(request, context.auth, body);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      await requireApplicationRestriction(request, {
        operation: "logic.run",
        projectId: filters.projectId,
        resources: [{ kind: "logic_function", id: routedBody.functionId }]
      }, context);
      const definition = await dependencies.requireFunction(logic, routedBody.functionId, url, access, routedBody);
      if (!definition) {
        sendJson(response, { error: dependencies.notFoundMessage(url) }, 404);
        return true;
      }
      const resolvedBody = routedBody.inputBindings
        ? await resolveLogicRunInputBindings(
            routedBody,
            definition,
            context.objects,
            await routeObjectReadAccessRequest(request, url, context)
          )
        : routedBody;
      const result: LogicFunctionRunResponse = await logic.runFunction(
        resolvedBody,
        await dependencies.functionRunOptions(request, context, definition, url)
      );
      const activeView = await logic.runHistoryActiveView?.({
        projectId: result.run.projectId ?? filters.projectId,
        resourceId: result.run.resourceId ?? filters.resourceId,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      });
      sendJson(response, {
        ...result,
        kernel: platformDatasetKernelReadModelFromLogicRuns({
          generatedAt: new Date().toISOString(),
          runs: [result.run],
          projectId: result.run.projectId ?? filters.projectId,
          resourceId: result.run.resourceId ?? filters.resourceId,
          activeView
        })
      } satisfies LogicFunctionRunResponse);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  return false;
}

function validRunId(value: string): boolean {
  return /^[a-f0-9-]{36}$/i.test(value);
}
