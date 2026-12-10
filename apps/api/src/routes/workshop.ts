import {requireRouteSessionUser} from "./route_auth.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";

import { sendJson } from "../http/http.js";
import {
  type WorkshopDraftSaveRequest,
  type WorkshopWidgetRunRequest
} from "../workshop/workshop.js";
import {
  buildWorkshopPublishedAppResponse,
  buildWorkshopPublishedAppsResponse
} from "../workshop/workshop_apps.js";
import { buildWorkshopBindings } from "../workshop/workshop_bindings.js";
import { routeObjectSetAccessRequest } from "./access/route_object_set_principal.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import {
  type PlatformProjectContextFilters,
  projectContextFiltersFromUrl,
  projectContextMatches
} from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import { runWorkshopWidget } from "../workshop/workshop_run_service.js";
import { projectScopedWorkshopActions } from "../workshop/workshop_project_actions.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./access/route_project_access.js";
import { handleWorkshopPublishRoutes, workshopDraftInScope } from "./workshop/workshop_publish_routes.js";
import type {
  PlatformActionService,
  PlatformControlPanelService,
  PlatformFoundryConfigService,
  PlatformIdentityService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformWriteProposalService,
  PlatformToolService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import type {
  WorkshopDraftListResponse,
  WorkshopDraftDeleteResponse,
  WorkshopDraftLoadResponse,
  WorkshopDraftPublishedResponse,
  WorkshopDraftSaveResponse,
  WorkshopDocumentSearchRequest,
  WorkshopDocumentSearchResponse,
  WorkshopPublishedAppListResponse,
  WorkshopPublishedAppRollbackRequest,
  WorkshopPublishedAppRollbackResponse,
  WorkshopPublishedAppRecord,
  WorkshopSharePolicyUpdateRequest,
  WorkshopSharePolicyUpdateResponse
} from "#shared/workshop";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import {
  workshopDocumentSearchRequestBodySchema,
  workshopDraftSaveRequestBodySchema,
  workshopPublishedAppRollbackRequestBodySchema,
  workshopSharePolicyUpdateRequestBodySchema,
  workshopWidgetRunRequestBodySchema
} from "./workshop/workshop_request_schemas.js";

interface WorkshopRouteContext {
  workshop: PlatformWorkshopService;
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  logic?: PlatformLogicService;
  identity?: PlatformIdentityService;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
  controlPanel?: PlatformControlPanelService;
  foundryConfig?: PlatformFoundryConfigService;
  proposals?: PlatformWriteProposalService;
  persistence?: PlatformPersistenceService;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  publishApprovalRequired?: boolean;
}

function requireWorkshopResourceScope(url: URL): PlatformProjectContextFilters {
  const filters = projectContextFiltersFromUrl(url);
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== "runtime-workshop") {
    const error = new Error("workshop resource read requires projectId, resourceId, and resourceType runtime-workshop") as Error & { status?: number };
    error.status = 400;
    throw error;
  }
  return filters;
}

function requireWorkshopSaveScope(url: URL): PlatformProjectContextFilters {
  const filters = projectContextFiltersFromUrl(url);
  if (!filters.projectId || filters.resourceType !== "runtime-workshop") {
    const error = new Error("workshop draft save requires projectId and resourceType runtime-workshop") as Error & { status?: number };
    error.status = 400;
    throw error;
  }
  return filters;
}

function applyWorkshopSaveScope(
  url: URL,
  body: WorkshopDraftSaveRequest,
  accessOptions: PlatformProjectAccessOptions & PlatformTenantScope = {}
): WorkshopDraftSaveRequest & {
  projectId: string;
  resourceType: "runtime-workshop";
  actor?: string;
  actorGroups?: string[];
  resourceId?: string;
  projectBinding?: { projectId: string; resourceId: string; resourceType: "runtime-workshop" };
  organizationId?: string;
  spaceId?: string;
  unrestricted?: boolean;
  elevation?: PlatformProjectAccessOptions["elevation"];
} {
  const filters = requireWorkshopSaveScope(url);
  const projectId = filters.projectId;
  if (!projectId) {
    const error = new Error("workshop draft save requires projectId") as Error & { status?: number };
    error.status = 400;
    throw error;
  }
  const {
    projectId: _bodyProjectId,
    resourceId: _bodyResourceId,
    resourceType: _bodyResourceType,
    projectBinding: _bodyProjectBinding,
    actor: _bodyActor,
    actorGroups: _bodyActorGroups,
    organizationId: _bodyOrganizationId,
    spaceId: _bodySpaceId,
    unrestricted: _bodyUnrestricted,
    elevation: _bodyElevation,
    savedBy: _bodySavedBy,
    ...scopedBody
  } = body as WorkshopDraftSaveRequest & Record<string, unknown>;
  return {
    ...scopedBody,
    projectId,
    resourceType: "runtime-workshop",
    ...(accessOptions.actor ? { savedBy: accessOptions.actor } : {}),
    ...(accessOptions.unrestricted === true && accessOptions.actor ? { actor: accessOptions.actor } : {}),
    ...(accessOptions.actorGroups?.length ? { actorGroups: accessOptions.actorGroups } : {}),
    ...(accessOptions.organizationId ? { organizationId: accessOptions.organizationId } : {}),
    ...(accessOptions.spaceId ? { spaceId: accessOptions.spaceId } : {}),
    ...propagatedProjectAccessElevation(accessOptions),
    ...(filters.resourceId ? {
      resourceId: filters.resourceId,
      projectBinding: {
        projectId,
        resourceId: filters.resourceId,
        resourceType: "runtime-workshop" as const
      }
    } : {})
  };
}

function workshopPublishedInScope(record: WorkshopPublishedAppRecord | null, filters: PlatformProjectContextFilters): WorkshopPublishedAppRecord | null {
  return record && projectContextMatches(record, filters) ? record : null;
}
export async function handleWorkshopRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: WorkshopRouteContext,
): Promise<boolean> {
  const { workshop } = context;

  if (!url.pathname.startsWith("/api/workshop")) {
    return false;
  }

  try {
    if (request.method === "GET" && url.pathname === "/api/workshop/bindings") {
      const filters = projectContextFiltersFromUrl(url);
      if (!filters.projectId) {
        sendJson(response, { error: "workshop bindings access requires projectId" }, 400);
        return true;
      }
      await requireRouteUser(request, context.auth);
      await requireWorkshopProjectAccess(request, context, filters, "read");
      const actionAccess = await routeObjectSetAccessRequest(request, url, "read", context);
      sendJson(response, buildWorkshopBindings({
        ontology: context.ontology,
        actions: await projectScopedWorkshopActions({
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          projectId: filters.projectId,
          access: actionAccess
        }),
        tools: context.tools,
        objectTypeId: url.searchParams.get("objectTypeId") ?? undefined,
        projectId: filters.projectId,
        locale: url.searchParams.get("locale") ?? "en-US"
      }));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/workshop/drafts") {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requireWorkshopProjectAccess(request, context, filters, "read");
      const body: WorkshopDraftListResponse = {
        ok: true,
        drafts: await workshop.listDrafts({ ...filters, ...access.accessOptions })
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/workshop/published") {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requireWorkshopProjectAccess(request, context, filters, "read");
      const body: WorkshopPublishedAppListResponse = {
        ok: true,
        apps: await workshop.listPublishedApps({ ...filters, ...access.accessOptions })
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/workshop/apps") {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requireWorkshopProjectAccess(request, context, filters, "read");
      sendJson(response, buildWorkshopPublishedAppsResponse(await workshop.listPublishedApps({ ...filters, ...access.accessOptions })));
      return true;
    }

    if (url.pathname === "/api/workshop/document-search") {
      if (request.method === "POST") {
        if (!workshop.searchDocuments) {
          sendJson(response, { error: "workshop document search is unavailable" }, 503);
          return true;
        }
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "read");
        const scopedFilters = { ...filters, ...access.accessOptions, objectAccess:await routeObjectSetAccessRequest(request,url,"read",context), modelAccess:createRouteAipModelAccess(request,context.auth!,await requireRouteSessionUser(request,context.auth)) };
        const body = await readJsonBodyWithSchema(request, workshopDocumentSearchRequestBodySchema) as WorkshopDocumentSearchRequest;
        if (body.ensureIndex !== true) {
          throw new HttpRouteError("workshop document search requires ensureIndex true", 400);
        }
        const responseBody: WorkshopDocumentSearchResponse = await workshop.searchDocuments(
          { ...body, actor: access.actor },
          scopedFilters
        );
        sendJson(response, responseBody);
        return true;
      }
    }

    const appSharePolicyRoute = matchRoutePath(url, "/api/workshop/apps/:draftId/share-policy");
    if (appSharePolicyRoute) {
      const { draftId } = appSharePolicyRoute;

      if (request.method === "PUT" || request.method === "POST") {
        if (!workshop.updateSharePolicy) {
          sendJson(response, { error: "workshop share policy updates are unavailable" }, 503);
          return true;
        }
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const body = await readJsonBodyWithSchema(request, workshopSharePolicyUpdateRequestBodySchema) as WorkshopSharePolicyUpdateRequest;
        const responseBody: WorkshopSharePolicyUpdateResponse = {
          ok: true,
          published: await workshop.updateSharePolicy(draftId, { ...body, actor: access.actor }, scopedFilters)
        };
        sendJson(response, responseBody);
        return true;
      }
    }

    const appRollbackRoute = matchRoutePath(url, "/api/workshop/apps/:draftId/rollback");
    if (appRollbackRoute) {
      const { draftId } = appRollbackRoute;

      if (request.method === "POST") {
        if (!workshop.rollbackPublishedApp) {
          sendJson(response, { error: "workshop rollback is unavailable" }, 503);
          return true;
        }
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const body = await readJsonBodyWithSchema(request, workshopPublishedAppRollbackRequestBodySchema) as WorkshopPublishedAppRollbackRequest;
        const responseBody: WorkshopPublishedAppRollbackResponse = {
          ok: true,
          published: await workshop.rollbackPublishedApp(draftId, { ...body, actor: access.actor }, scopedFilters)
        };
        sendJson(response, responseBody);
        return true;
      }
    }

    const appRoute = matchRoutePath(url, "/api/workshop/apps/:draftId");
    if (appRoute) {
      const { draftId } = appRoute;

      if (request.method === "GET") {
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "read");
        const scopedFilters = { ...filters, ...access.accessOptions };
        sendJson(response, buildWorkshopPublishedAppResponse(workshopPublishedInScope(await workshop.getPublishedApp(draftId, scopedFilters), filters)));
        return true;
      }
    }

    if (url.pathname === "/api/workshop/draft") {
      const draftId = url.searchParams.get("id") || "default";

      if (request.method === "GET") {
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "read");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const draft = workshopDraftInScope(await workshop.getDraft(draftId, scopedFilters), filters);
        if (!draft) {
          sendJson(response, { error: "workshop draft not found in requested project scope" }, 404);
          return true;
        }
        const body: WorkshopDraftLoadResponse = {
          ok: true,
          draftId,
          draft
        };
        sendJson(response, body);
        return true;
      }

      if (request.method === "PUT" || request.method === "POST") {
        const body = await readJsonBodyWithSchema(request, workshopDraftSaveRequestBodySchema) as WorkshopDraftSaveRequest;
        const filters = requireWorkshopSaveScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const responseBody: WorkshopDraftSaveResponse = {
          ok: true,
          draft: await workshop.saveDraft(draftId, applyWorkshopSaveScope(url, body, access.accessOptions))
        };
        sendJson(response, responseBody);
        return true;
      }
    }

    if (await handleWorkshopPublishRoutes(request, response, url, context, {
      requireWorkshopResourceScope,
      requireWorkshopProjectAccess
    })) return true;

    const draftRunRoute = matchRoutePath(url, "/api/workshop/drafts/:draftId/run-widget");
    if (draftRunRoute) {
      const { draftId } = draftRunRoute;

      if (request.method === "POST") {
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const body = await readJsonBodyWithSchema(request, workshopWidgetRunRequestBodySchema) as WorkshopWidgetRunRequest;
        const actionAccess = await routeObjectSetAccessRequest(request, url, "use", context);
        sendJson(response, await runWorkshopWidget(
          draftId,
          { ...body, actor: access.actor },
          scopedFilters,
          {
            workshop,
            actions: await projectScopedWorkshopActions({
              actions: context.actions,
              foundryConfig: context.foundryConfig,
              projectId: filters.projectId ?? "",
              access: actionAccess
            }),
            logic: context.logic,
            principal: actionAccess.principal,
            organizationId: actionAccess.organizationId,
            spaceId: actionAccess.spaceId,
            objects: context.objects,
            ontology: context.ontology,
            objectAccess: actionAccess,
            proposals: context.proposals,
            persistence: context.persistence,
            attachments: context.attachments,
            media: context.media
          }
        ));
        return true;
      }
    }

    const draftPublishedRoute = matchRoutePath(url, "/api/workshop/drafts/:draftId/published");
    if (draftPublishedRoute) {
      const { draftId } = draftPublishedRoute;

      if (request.method === "GET") {
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "read");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const published = workshopPublishedInScope(await workshop.getPublishedApp(draftId, scopedFilters), filters);
        if (!published) {
          sendJson(response, { error: "workshop app not found in requested project scope" }, 404);
          return true;
        }
        const body: WorkshopDraftPublishedResponse = {
          ok: true,
          draftId,
          published
        };
        sendJson(response, body);
        return true;
      }
    }

    const draftRoute = matchRoutePath(url, "/api/workshop/drafts/:draftId");
    if (draftRoute) {
      const { draftId } = draftRoute;

      if (request.method === "GET") {
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "read");
        const scopedFilters = { ...filters, ...access.accessOptions };
        const draft = workshopDraftInScope(await workshop.getDraft(draftId, scopedFilters), filters);
        if (!draft) {
          sendJson(response, { error: "workshop draft not found in requested project scope" }, 404);
          return true;
        }
        const body: WorkshopDraftLoadResponse = {
          ok: true,
          draftId,
          draft
        };
        sendJson(response, body);
        return true;
      }

      if (request.method === "PUT" || request.method === "POST") {
        const body = await readJsonBodyWithSchema(request, workshopDraftSaveRequestBodySchema) as WorkshopDraftSaveRequest;
        const filters = requireWorkshopSaveScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const responseBody: WorkshopDraftSaveResponse = {
          ok: true,
          draft: await workshop.saveDraft(draftId, applyWorkshopSaveScope(url, body, access.accessOptions))
        };
        sendJson(response, responseBody);
        return true;
      }

      if (request.method === "DELETE") {
        if (!workshop.deleteDraft) {
          sendJson(response, { error: "workshop draft deletion is unavailable" }, 503);
          return true;
        }
        const filters = requireWorkshopResourceScope(url);
        const access = await requireWorkshopProjectAccess(request, context, filters, "write");
        const responseBody: WorkshopDraftDeleteResponse = await workshop.deleteDraft(draftId, {
          ...filters,
          ...access.accessOptions,
          deletedBy: access.actor,
        });
        sendJson(response, responseBody);
        return true;
      }
    }

    sendJson(response, { error: "workshop endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

async function requireWorkshopProjectAccess(
  request: IncomingMessage,
  context: WorkshopRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "workshop"
  });
}
