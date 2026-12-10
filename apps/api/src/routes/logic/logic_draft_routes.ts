import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  LogicDraftDeleteRequest,
  LogicDraftDeleteResponse,
  LogicDraftResponse,
  LogicDraftsResponse,
  LogicDraftUpsertRequest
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
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, routeErrorBody } from "../../http/route_helpers.js";
import { requestIdSchema, requestStrictObject } from "../../http/request_schema.js";
import { routeLogicBranchContext } from "./logic_function_route_model.js";
import { requireRoutePermission, requireRouteUser } from "../route_auth.js";
import type { RouteProjectAccessMode, RouteProjectAccessResult } from "../access/route_project_access.js";

export interface LogicDraftRouteContext {
  logic: PlatformLogicService;
  code?: PlatformCodeService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
}

const logicDraftUpsertRequestSchema = requestStrictObject({
  draftId: requestIdSchema.optional(),
  expectedAbsent: z.boolean().optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  expectedDraftSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  branch: z.record(z.string(), z.json()).optional(),
  status: requestIdSchema.optional(),
  title: z.union([z.string().max(4_096), z.record(z.string(), z.string().max(4_096))]).optional(),
  definition: z.record(z.string(), z.json()),
  config: z.record(z.string(), z.json()).optional(),
  inputDrafts: z.record(z.string(), z.string().max(1_048_576)).optional(),
  validationProblems: z.array(z.record(z.string(), z.json())).max(10_000).optional(),
  actor: requestIdSchema.optional(),
  lastPreviewRunId: requestIdSchema.optional()
});

const logicDraftDeleteRequestSchema: z.ZodType<LogicDraftDeleteRequest> = requestStrictObject({
  actor: requestIdSchema.optional()
});

export interface LogicDraftRouteDependencies {
  requireProjectAccess: (
    request: IncomingMessage,
    context: LogicDraftRouteContext,
    filters: PlatformProjectContextFilters,
    mode: RouteProjectAccessMode
  ) => Promise<RouteProjectAccessResult>;
  withCurrentActor: (
    request: IncomingMessage,
    auth: PlatformAuthService | undefined,
    body: LogicDraftUpsertRequest
  ) => Promise<LogicDraftUpsertRequest>;
  routeErrorStatus: (error: unknown) => number;
}

function validDraftId(value: string): boolean {
  return /^[a-zA-Z0-9_.-]+$/.test(value);
}

function hasCompleteProjectBinding(body: LogicDraftUpsertRequest): boolean {
  const projectId = body.projectId ?? body.definition?.projectBinding?.projectId;
  const resourceId = body.resourceId ?? body.definition?.projectBinding?.resourceId;
  return Boolean(projectId && resourceId);
}

function logicDraftScopeFromBody(body: LogicDraftUpsertRequest): PlatformProjectContextFilters {
  const binding = body.definition?.projectBinding;
  return {
    projectId: body.projectId ?? binding?.projectId,
    resourceId: body.resourceId ?? binding?.resourceId,
    resourceType: binding?.resourceType
  };
}

export async function handleLogicDraftRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicDraftRouteContext,
  dependencies: LogicDraftRouteDependencies
): Promise<boolean> {
  const { logic } = context;

  if (request.method === "GET" && url.pathname === "/api/logic/drafts") {
    await requireRouteUser(request, context.auth);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const filters = projectContextFiltersFromUrl(url);
    const access = await dependencies.requireProjectAccess(request, context, filters, "read");
    const functionId = requestIdSchema.optional().safeParse(url.searchParams.get("functionId") ?? undefined);
    if (!functionId.success || (functionId.data && (!filters.resourceId || access.resource?.resourceType !== "runtime-logic"))) {
      sendJson(response, { error: "published Function drafts require a valid functionId and an exact Logic resource" }, 400);
      return true;
    }
    const body: LogicDraftsResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      drafts: await logic.listDrafts(limit, {
        projectId: filters.projectId,
        resourceId: filters.resourceId,
        functionId: functionId.data,
        ...routeLogicBranchContext(url),
        ...access.accessOptions
      })
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/logic/drafts") {
    try {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic draft changes require logic management permission"
      );
      const body = await readJsonBodyWithSchema(request, logicDraftUpsertRequestSchema) as unknown as LogicDraftUpsertRequest;
      const routedBody = await dependencies.withCurrentActor(request, context.auth, body);
      if (!hasCompleteProjectBinding(routedBody)) {
        sendJson(response, { error: "logic drafts must be saved through /api/projects/:projectId/logic with project binding" }, 400);
        return true;
      }
      const access = await dependencies.requireProjectAccess(request, context, logicDraftScopeFromBody(routedBody), "write");
      const result: LogicDraftResponse = await logic.upsertDraft({
        ...routedBody,
        ...access.accessOptions
      });
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  const draftRoute = matchRoutePath(url, "/api/logic/drafts/:draftId");
  if ((request.method === "GET" || request.method === "PATCH" || request.method === "DELETE") && draftRoute) {
    const { draftId } = draftRoute;
    if (!validDraftId(draftId)) {
      sendJson(response, { error: "invalid logic draft id" }, 400);
      return true;
    }
    if (request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      const access = await dependencies.requireProjectAccess(request, context, filters, "read");
      const draft = await logic.getDraft(draftId, {
        ...filters,
        ...routeLogicBranchContext(url),
        ...access.accessOptions
      });
      if (!draft) {
        sendJson(response, { error: "logic draft not found" }, 404);
        return true;
      }
      const body: LogicDraftResponse = {
        ok: true,
        generatedAt: new Date().toISOString(),
        draft
      };
      sendJson(response, body);
      return true;
    }
    if (request.method === "DELETE") {
      try {
        const user = await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_LOGIC_MANAGE,
          "logic draft changes require logic management permission"
        );
        await readJsonBodyWithSchema(request, logicDraftDeleteRequestSchema);
        const filters = projectContextFiltersFromUrl(url);
        const access = await dependencies.requireProjectAccess(request, context, filters, "write");
        const result: LogicDraftDeleteResponse = await logic.deleteDraft(draftId, user.userId, {
          ...filters,
          ...routeLogicBranchContext(url),
          ...access.accessOptions
        });
        sendJson(response, result);
      } catch (error) {
        sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
      }
      return true;
    }
    try {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic draft changes require logic management permission"
      );
      const body = await readJsonBodyWithSchema(request, logicDraftUpsertRequestSchema) as unknown as LogicDraftUpsertRequest;
      const routedBody = await dependencies.withCurrentActor(request, context.auth, body);
      if (!hasCompleteProjectBinding(routedBody)) {
        sendJson(response, { error: "logic drafts must be saved through /api/projects/:projectId/logic with project binding" }, 400);
        return true;
      }
      const access = await dependencies.requireProjectAccess(request, context, logicDraftScopeFromBody(routedBody), "write");
      const result: LogicDraftResponse = await logic.upsertDraft({
        ...routedBody,
        draftId,
        ...access.accessOptions
      });
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), dependencies.routeErrorStatus(error));
    }
    return true;
  }

  return false;
}
