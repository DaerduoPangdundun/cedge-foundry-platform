import {prepareLogicDraftResource} from "../../platform/logic/drafts/platform_logic_draft_resource_preparation.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { ProjectLogicDraftRouteRequest } from "#shared/logic";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, routeErrorStatus } from "../../http/route_helpers.js";
import { requestIdSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  PROJECT_LOGIC_RESOURCE_TYPE,
  projectLogicBinding,
  projectLogicDraftUpsertRequest,
  projectLogicListRouteResponse,
  projectLogicMutationRouteResponse,
  projectLogicResourceCreateRequest
} from "../../platform/projects/model/platform_project_logic_route_model.js";
import {
  projectAccessOptions,
  projectReadOptions,
  projectRouteActorContext,
  textValue
} from "./project_route_common.js";

interface ProjectLogicRouteContext {
  projects: PlatformProjectService;
  logic?: PlatformLogicService;
  auth?: PlatformAuthService;
}

const projectLogicDraftRouteRequestSchema = requestStrictObject({
  draftId: requestIdSchema.optional(),
  expectedAbsent: z.boolean().optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  expectedDraftSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  advanceAipLogicVersion: z.boolean().optional(),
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
  lastPreviewRunId: requestIdSchema.optional(),
  resourceName: requestTextSchema.optional()
});

async function authorizeProjectLogicResourceUpdate(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.authorizeResource) {
    throw new HttpRouteError("project logic resource update authorization is unavailable", 503);
  }
  try {
    return (await projects.authorizeResource(
      projectId,
      resourceId,
      "update",
      accessOptions
    )).resource;
  } catch (error) {
    if (routeErrorStatus(error) === 404) return null;
    throw error;
  }
}

function projectLogicDraftIdFromResource(resource: PlatformProjectResourceRecord): string | null {
  return textValue(resource.metadata?.draftId) ?? null;
}

export async function handleProjectLogicRoutes(
  request: IncomingMessage,
  response: ServerResponse,
url: URL,
context: ProjectLogicRouteContext
): Promise<boolean> {
    const projectLogicRoute = matchRoutePath(url, "/api/projects/:projectId/logic");
    if (projectLogicRoute && request.method === "GET") {
      const { projectId } = projectLogicRoute;
      if (!context.logic) {
        sendJson(response, { error: "logic service is unavailable" }, 404);
        return true;
      }
      const limit = readPositiveIntegerQueryParam(url, "limit", 100);
      const accessOptions = await projectReadOptions(request, url, context.auth);
      if (!context.projects.searchResources) {
        throw Object.assign(
          new HttpRouteError("project logic resource projection search is required", 503),
          { publicMessage: "project logic resource projection search is required" }
        );
      }
      const [resourceResult, drafts] = await Promise.all([
        context.projects.searchResources({
          projectId,
          limit,
          resourceType: PROJECT_LOGIC_RESOURCE_TYPE,
          status: url.searchParams.get("status"),
          ...accessOptions
        }),
        context.logic.listDrafts(limit, {
          projectId,
          ...accessOptions
        })
      ]);
      sendJson(response, projectLogicListRouteResponse(projectId, resourceResult.items, drafts));
      return true;
    }

    if (projectLogicRoute && request.method === "POST") {
      const { projectId } = projectLogicRoute;
      if (!context.logic) {
        sendJson(response, { error: "logic service is unavailable" }, 404);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, projectLogicDraftRouteRequestSchema) as unknown as ProjectLogicDraftRouteRequest;
      if (!body.definition || typeof body.definition !== "object") {
        sendJson(response, { error: "logic project draft requires definition" }, 400);
        return true;
      }
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      const actor = actorContext.actor;
      const accessOptions = projectAccessOptions(actorContext);
      const project = (await context.projects.getProject(projectId, accessOptions)).project;
      if (!project) {
        sendJson(response, { error: "project not found" }, 404);
        return true;
      }
      const resourceActor = actor;
      const existingResource = body.resourceId
        ? await authorizeProjectLogicResourceUpdate(
            context.projects,
            projectId,
            body.resourceId,
            accessOptions
          )
        : null;
      if (body.resourceId && !existingResource) {
        sendJson(response, { error: "project logic resource not found" }, 404);
        return true;
      }
      if (!existingResource && !context.logic.upsertPreparedProjectDraft) throw new HttpRouteError("atomic Logic project draft creation is unavailable", 503);
      const prepared = existingResource ? undefined : await prepareLogicDraftResource(context.projects, projectId,
        {...projectLogicResourceCreateRequest(body, resourceActor), ...accessOptions});
      const resource = existingResource ?? prepared!.resource;
      if (resource.resourceType !== "runtime-logic") {
        sendJson(response, { error: "project resource must have resourceType runtime-logic" }, 409);
        return true;
      }
      if (resource.status === "archived" || resource.status === "deleted") {
        sendJson(
          response,
          { error: resource.status === "archived" ? "project logic resource is archived" : "project logic resource not found" },
          resource.status === "archived" ? 410 : 404
        );
        return true;
      }
      const binding = projectLogicBinding(projectId, resource.resourceId);
      const existingDraftId = !body.draftId && body.resourceId
        ? projectLogicDraftIdFromResource(resource)
        : null;
      const upsertBody = existingDraftId ? { ...body, draftId: existingDraftId } : body;
      const nativeRequest = {
        ...projectLogicDraftUpsertRequest(upsertBody, actor, binding),
        ...accessOptions
      };
      const draftResult = prepared ? await context.logic.upsertPreparedProjectDraft!(nativeRequest, prepared.preparation) : await context.logic.upsertDraft(nativeRequest);
      if (!context.projects.getResource) throw new HttpRouteError("project logic resource readback is unavailable", 503);
      const updatedResource = await context.projects.getResource(projectId, resource.resourceId, accessOptions);
      sendJson(
        response,
        projectLogicMutationRouteResponse(projectId, updatedResource.resource, draftResult.draft),
        existingResource ? 200 : 201
      );
      return true;
    }
  return false;
}
