import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipSaveRequest,
  WorkflowLineageSettingsSaveRequest
} from "#shared/workflow-lineage";
import { sendJson } from "../http/http.js";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { HttpRouteError, readJsonBodyWithSchema, routeErrorBody } from "../http/route_helpers.js";
import { requestIdSchema, requestIsoTimestampSchema, requestStrictObject, requestTextSchema } from "../http/request_schema.js";
import type { PlatformWorkflowLineageService, PlatformWorkflowLineageUser } from "../core/runtime/platform_runtime_services.js";
import {
  readWorkflowLineageRelationshipDeleteRequest,
  readWorkflowLineageRelationshipSaveRequest,
  readWorkflowLineageSettingsSaveRequest,
  relationshipHistoryIdFromPath,
  relationshipIdFromPath,
  relationshipMutationFromRequest,
  relationshipQueryFromUrl,
  relationshipQueryLimit,
  workflowLineageRunHistoryQueryFromUrl,
  normalizeWorkflowLineagePathRelationshipId,
  workflowLineageLocale,
  workflowLineageRouteErrorStatus
} from "../workflow_lineage/routes/route_model.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectPrincipalRole } from "../platform/projects/model/platform_project_model.js";
import { requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode, type RouteProjectAccessResult } from "./access/route_project_access.js";
import { resolveRouteOntologyProjectResourceVisibility } from "./ontology/ontology_project_access.js";
import { canWriteWorkflowLineage } from "../workflow_lineage/workflow_lineage_service.js";

interface WorkflowLineageRouteContext {
  workflowLineage: PlatformWorkflowLineageService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const workflowLineageRelationshipMutationSchema = requestStrictObject({
  id: requestIdSchema.optional(),
  edgeId: requestIdSchema.optional(),
  from: requestIdSchema.optional(),
  to: requestIdSchema.optional(),
  label: requestTextSchema.optional(),
  relationType: requestIdSchema.optional(),
  branchState: requestIdSchema.optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional()
});

const workflowLineageSettingsSaveRequestSchema = requestStrictObject({
  graph: z.record(z.string(), z.json()).optional(),
  expectedGraphRevision: z.string().min(1).max(128).optional(),
  expectedNameRevision: z.string().min(1).max(128).optional(),
  workflowName: requestTextSchema.optional(),
  name: requestTextSchema.optional(),
  actor: requestIdSchema.optional()
});

const workflowLineageRelationshipSaveRequestSchema = workflowLineageRelationshipMutationSchema.extend({
  relationship: workflowLineageRelationshipMutationSchema.optional(),
  actor: requestIdSchema.optional()
});

const workflowLineageRelationshipDeleteRequestSchema: z.ZodType<WorkflowLineageRelationshipDeleteRequest> = requestStrictObject({
  id: requestIdSchema.optional(),
  edgeId: requestIdSchema.optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional(),
  actor: requestIdSchema.optional()
});

async function workflowLineageSessionUser(
  request: IncomingMessage,
  context: WorkflowLineageRouteContext
): Promise<PlatformAuthUser> {
  return requireRouteUser(request, context.auth);
}

function workflowLineageProjectUser(access: RouteProjectAccessResult): PlatformWorkflowLineageUser {
  const { userId, username, displayName } = access.authUser;
  return { userId, username, displayName, permissions: access.principal.permissions ?? [] };
}

function sendWorkflowLineageError(response: ServerResponse, error: unknown): void {
  if (workflowLineageRouteErrorStatus(error) >= 500 && process.env.PLATFORM_ROUTE_ERROR_DEBUG === "1") {
    console.error(error);
  }
  sendJson(response, routeErrorBody(error), workflowLineageRouteErrorStatus(error));
}

export async function handleWorkflowLineageRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: WorkflowLineageRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/workflow-lineage")) {
    return false;
  }
  const { workflowLineage } = context;
  const scope = projectContextFiltersFromUrl(url);

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage/security/principals") {
    try {
      await requireWorkflowLineageProjectAccess(request, context, scope, "write");
      if (!context.auth?.listProjectPrincipals) {
        throw new HttpRouteError("workflow lineage security principal directory is unavailable", 503);
      }
      const actor = await workflowLineageSessionUser(request, context);
      sendJson(response, await context.auth.listProjectPrincipals(actor, {
        limit: workflowLineagePrincipalLimit(url.searchParams.get("limit")),
        principalType: "user",
        status: "active",
        ...(url.searchParams.get("cursor")?.trim() ? { cursor: url.searchParams.get("cursor")!.trim() } : {}),
        ...(url.searchParams.get("search")?.trim() ? { search: url.searchParams.get("search")!.trim() } : {})
      }));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage/security/analysis") {
    try {
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "write");
      if (!workflowLineage.securityAnalysis || !context.auth?.resolveProjectPrincipal) {
        throw new HttpRouteError("workflow lineage security analysis is unavailable", 503);
      }
      const principalId = url.searchParams.get("principalId")?.trim() ?? "";
      if (!principalId) throw new HttpRouteError("principalId is required", 400);
      const actor = await workflowLineageSessionUser(request, context);
      const principal = await context.auth.resolveProjectPrincipal(principalId, actor);
      if (principal.principalType !== "user" || principal.status !== "active") {
        throw new HttpRouteError("workflow lineage security analysis requires an active user", 400);
      }
      if (!principal.groups) {
        throw new HttpRouteError("workflow lineage security principal groups are unavailable", 503);
      }
      if (!principal.permissions) {
        throw new HttpRouteError("workflow lineage security principal permissions are unavailable", 503);
      }
      if (!access.project) {
        throw new HttpRouteError("workflow lineage project membership is unavailable", 503);
      }
      const principalGroups = Array.from(new Set(principal.groups.map((group) => group.trim()).filter(Boolean)));
      sendJson(response, await workflowLineage.securityAnalysis(
        workflowLineageLocale(url),
        {
          principalId: principal.principalId,
          displayName: principal.displayName,
          groups: principalGroups,
          permissions: Array.from(new Set(principal.permissions.map((permission) => permission.trim()).filter(Boolean))),
          projectRole: projectPrincipalRole(access.project, {
            actor: principal.principalId,
            groups: principalGroups
          })
        },
        {
          ...scope,
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage") {
    try {
      const visibility = context.auth && scope.projectId
        ? await resolveRouteOntologyProjectResourceVisibility(request, { ...context, scope, area: "workflow lineage" })
        : undefined;
      const access = visibility?.access ?? await requireWorkflowLineageProjectAccess(request, context, scope, "read");
      const artifactResourceId = url.searchParams.get("artifactResourceId")?.trim();
      if (artifactResourceId && (!scope.projectId || !requestIdSchema.safeParse(artifactResourceId).success)) {
        throw new HttpRouteError("Artifact lineage requires a valid resource and Project.", 400);
      }
      const scoped = {
        ...scope,
        ...access.accessOptions,
        ...(visibility ? { canViewActionType: (resourceId: string) => visibility.canView({ resourceKind: "action_type", resourceId }) } : {})
      };
      const locale = workflowLineageLocale(url);
      const lineage = artifactResourceId
        ? await workflowLineage.lineage(locale, scoped, artifactResourceId)
        : await workflowLineage.lineage(locale, scoped);
      const projectRole = access.project && projectPrincipalRole(access.project, {
        actor: access.actor,
        groups: access.actorGroups
      });
      const writeAllowed = !artifactResourceId && Boolean(access.project) && access.project?.status !== "archived"
        && (access.unrestricted || projectRole === "owner" || projectRole === "member")
        && canWriteWorkflowLineage(workflowLineageProjectUser(access));
      sendJson(response, { ...lineage, writeAllowed });
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage/run-history") {
    try {
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "read");
      if (!workflowLineage.runHistory) {
        throw new HttpRouteError("workflow lineage run history is unavailable", 503);
      }
      const query = workflowLineageRunHistoryQueryFromUrl(url);
      sendJson(response, await workflowLineage.runHistory(query, {
        ...scope,
        ...access.accessOptions
      }));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage/workflow") {
    try {
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "read");
      const scopedAccess = {
        ...scope,
        ...access.accessOptions
      };
      if (workflowLineage.settings) {
        sendJson(response, await workflowLineage.settings(workflowLineageLocale(url), scopedAccess));
      } else {
        const lineage = await workflowLineage.lineage(workflowLineageLocale(url), scopedAccess);
        sendJson(response, {
          ok: true,
          generatedAt: lineage.generatedAt,
          runtimeId: lineage.runtimeId,
          settings: lineage.settings
        });
      }
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "GET") {
    const relationshipId = relationshipHistoryIdFromPath(url);
    if (relationshipId) {
      try {
        const access = await requireWorkflowLineageProjectAccess(request, context, scope, "read");
        sendJson(response, await workflowLineage.relationshipHistory(
          relationshipId,
          relationshipQueryLimit(url),
          {
            ...scope,
            ...access.accessOptions
          }
        ));
      } catch (error) {
        sendWorkflowLineageError(response, error);
      }
      return true;
    }
  }

  if (request.method === "GET" && url.pathname === "/api/workflow-lineage/relationships") {
    try {
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "read");
      sendJson(response, await workflowLineage.relationships(relationshipQueryFromUrl(url), {
        ...scope,
        ...access.accessOptions
      }));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "PUT" && url.pathname === "/api/workflow-lineage/workflow") {
    try {
      const body = readWorkflowLineageSettingsSaveRequest(
        await readJsonBodyWithSchema(request, workflowLineageSettingsSaveRequestSchema) as unknown as WorkflowLineageSettingsSaveRequest
      );
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "write");
      const scopedAccess = {
        ...scope,
        ...access.accessOptions
      };
      sendJson(response, await workflowLineage.saveSettings(
        {
          ...body,
          actor: access.actor
        },
        workflowLineageProjectUser(access),
        scopedAccess,
        workflowLineageLocale(url)
      ));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "PUT" && url.pathname === "/api/workflow-lineage/relationships") {
    try {
      const body = readWorkflowLineageRelationshipSaveRequest(
        await readJsonBodyWithSchema(request, workflowLineageRelationshipSaveRequestSchema) as unknown as WorkflowLineageRelationshipSaveRequest
      );
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "write");
      const scopedAccess = {
        ...scope,
        ...access.accessOptions
      };
      sendJson(response, await workflowLineage.upsertRelationship(
        relationshipMutationFromRequest(body),
        {
          locale: workflowLineageLocale(url),
          scope: scopedAccess,
          actor: access.actor,
          user: workflowLineageProjectUser(access)
        }
      ));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  if (request.method === "DELETE" && url.pathname.startsWith("/api/workflow-lineage/relationships")) {
    try {
      const pathId = relationshipIdFromPath(url);
      const body = readWorkflowLineageRelationshipDeleteRequest(
        await readJsonBodyWithSchema(request, workflowLineageRelationshipDeleteRequestSchema)
      );
      const relationshipId = normalizeWorkflowLineagePathRelationshipId(pathId ?? body.id ?? body.edgeId);
      const access = await requireWorkflowLineageProjectAccess(request, context, scope, "write");
      const scopedAccess = {
        ...scope,
        ...access.accessOptions
      };
      sendJson(response, await workflowLineage.deleteRelationship(
        relationshipId,
        {
          ...body,
          actor: access.actor
        },
        {
          locale: workflowLineageLocale(url),
          scope: scopedAccess,
          actor: access.actor,
          user: workflowLineageProjectUser(access)
        }
      ));
    } catch (error) {
      sendWorkflowLineageError(response, error);
    }
    return true;
  }

  sendJson(response, { error: "workflow relationships endpoint not found" }, 404);
  return true;
}

function workflowLineagePrincipalLimit(value: string | null): number {
  if (!value?.trim()) return 50;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new HttpRouteError("limit must be an integer between 1 and 100", 400);
  }
  return parsed;
}

async function requireWorkflowLineageProjectAccess(
  request: IncomingMessage,
  context: WorkflowLineageRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  if (context.auth && !scope.projectId) {
    throw new HttpRouteError(`workflow lineage ${mode} access requires projectId`, 400);
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "workflow lineage"
  });
}
