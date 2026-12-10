import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  OntologyBranchArchiveRequest,
  OntologyBranchCreateRequest,
  OntologyBranchRestoreRequest
} from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { requestIdSchema, requestIsoTimestampSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  archiveOntologyBranch,
  createOntologyBranch,
  getOntologyBranch,
  listOntologyBranches,
  restoreOntologyBranch
} from "../../ontology/branching/ontology_branch_model.js";
import {
  ontologyControlPlaneNamespace,
  readOntologyAuthoringRegistry,
  type OntologyRouteContext
} from "./ontology_route_context.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireRouteOntologyProjectAccess } from "./ontology_project_access.js";

const ontologyBranchCreateRequestSchema = requestStrictObject({
  projectId: requestIdSchema,
  name: requestIdSchema.optional(),
  title: requestRequiredTextSchema.max(512),
  description: requestRequiredTextSchema.optional(),
  fromBranchId: requestIdSchema.optional()
}) satisfies z.ZodType<OntologyBranchCreateRequest>;
const ontologyBranchStateMutationRequestSchema = requestStrictObject({
  projectId: requestIdSchema,
  expectedUpdatedAt: requestIsoTimestampSchema.optional()
}) satisfies z.ZodType<OntologyBranchArchiveRequest | OntologyBranchRestoreRequest>;

export async function handleOntologyBranchRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: OntologyRouteContext,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope
): Promise<boolean> {
  if (url.pathname === "/api/ontology/branches") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology branch persistence is unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim() ?? "";
      if (!projectId) throw new HttpRouteError("projectId is required", 400);
      if (request.method === "GET") {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { projectId },
          mode: "read",
          area: "ontology branches"
        });
        const registry = await readOntologyAuthoringRegistry(context.ontology, tenant, projectId);
        sendJson(response, await listOntologyBranches({
          persistence: context.persistence,
          namespace: ontologyControlPlaneNamespace(context),
          tenant,
          projectId,
          currentVersion: registry.version,
          includeArchived: url.searchParams.get("includeArchived") === "true"
        }));
        return true;
      }
      if (request.method === "POST") {
        const body = await readJsonBodyWithSchema(request, ontologyBranchCreateRequestSchema);
        if (body.projectId !== projectId) {
          throw new HttpRouteError("request projectId must match route projectId", 400);
        }
        await requireRouteOntologyProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { projectId },
          capability: "edit",
          area: "ontology branches"
        });
        const registry = await readOntologyAuthoringRegistry(context.ontology, tenant, projectId);
        const branch = await createOntologyBranch({
          persistence: context.persistence,
          namespace: ontologyControlPlaneNamespace(context),
          tenant,
          actor: user.userId,
          request: body,
          currentVersion: registry.version
        });
        sendJson(response, { ok: true, kind: "ontology_branch_created", branch }, 201);
        return true;
      }
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const restoreRoute = matchRoutePath(url, "/api/ontology/branches/:branchId/restore");
  if (request.method === "POST" && restoreRoute) {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology branch persistence is unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim() ?? "";
      if (!projectId) throw new HttpRouteError("projectId is required", 400);
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: { projectId },
        capability: "edit",
        area: "ontology branches"
      });
      const body = await readJsonBodyWithSchema(request, ontologyBranchStateMutationRequestSchema);
      if (body.projectId !== projectId) {
        throw new HttpRouteError("request projectId must match route projectId", 400);
      }
      const restored = await restoreOntologyBranch({
        persistence: context.persistence,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        actor: user.userId,
        request: body,
        branchId: restoreRoute.branchId
      });
      sendJson(response, { ok: true, kind: "ontology_branch_restored", branch: restored });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const branchRoute = matchRoutePath(url, "/api/ontology/branches/:branchId");
  if (!branchRoute) return false;
  try {
    if (!context.persistence) throw new HttpRouteError("ontology branch persistence is unavailable", 503);
    const projectId = url.searchParams.get("projectId")?.trim() ?? "";
    if (!projectId) throw new HttpRouteError("projectId is required", 400);
    if (request.method === "GET") {
      await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: { projectId },
        mode: "read",
        area: "ontology branches"
      });
    } else {
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: { projectId },
        capability: "edit",
        area: "ontology branches"
      });
    }
    if (request.method === "GET") {
      const registry = await readOntologyAuthoringRegistry(context.ontology, tenant, projectId);
      const branch = await getOntologyBranch({
        persistence: context.persistence,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        projectId,
        branchId: branchRoute.branchId,
        currentVersion: registry.version
      });
      sendJson(response, { ok: true, kind: "ontology_branch", branch });
      return true;
    }
    if (request.method === "DELETE") {
      const body = await readJsonBodyWithSchema(request, ontologyBranchStateMutationRequestSchema);
      if (body.projectId !== projectId) {
        throw new HttpRouteError("request projectId must match route projectId", 400);
      }
      const archived = await archiveOntologyBranch({
        persistence: context.persistence,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        actor: user.userId,
        request: body,
        branchId: branchRoute.branchId
      });
      sendJson(response, { ok: true, kind: "ontology_branch_archived", branch: archived });
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}
