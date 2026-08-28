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
  currentOntologyRegistry,
  ontologyControlPlaneNamespace,
  type OntologyRouteContext
} from "./ontology_route_context.js";
import { requireRouteProjectAccess } from "../route_project_access.js";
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
      const registry = currentOntologyRegistry(context.ontology);
      if (request.method === "GET") {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { projectId },
          mode: "read",
          area: "ontology branches"
        });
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
        const run = () => createOntologyBranch({
          persistence: context.persistence!,
          namespace: ontologyControlPlaneNamespace(context),
          tenant,
          actor: user.userId,
          request: body,
          currentVersion: registry.version
        });
        const branch = context.persistence.withAdvisoryLock
          ? await context.persistence.withAdvisoryLock(`ontology-branches:${projectId}`, run)
          : await run();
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
      const branch = await getOntologyBranch({
        persistence: context.persistence,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        projectId,
        branchId: restoreRoute.branchId,
        currentVersion: currentOntologyRegistry(context.ontology).version,
        includeArchived: true
      });
      if (branch.status !== "archived") {
        throw new HttpRouteError("only archived Ontology branches can be restored", 409);
      }
      const run = () => restoreOntologyBranch({
        persistence: context.persistence!,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        actor: user.userId,
        request: body,
        branchId: branch.branchId
      });
      const restored = context.persistence.withAdvisoryLock
        ? await context.persistence.withAdvisoryLock(`ontology-branches:${projectId}`, run)
        : await run();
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
    const branch = await getOntologyBranch({
      persistence: context.persistence,
      namespace: ontologyControlPlaneNamespace(context),
      tenant,
      projectId,
      branchId: branchRoute.branchId,
      currentVersion: currentOntologyRegistry(context.ontology).version
    });
    if (request.method === "GET") {
      sendJson(response, { ok: true, kind: "ontology_branch", branch });
      return true;
    }
    if (request.method === "DELETE") {
      if (branch.branchId === "main") throw new HttpRouteError("main branch cannot be archived", 409);
      const foundryConfig = context.foundryConfig?.forTenant(tenant);
      if (foundryConfig) {
        const drafts = await foundryConfig.listDrafts({ limit: 500, projectId, branchId: branch.branchId });
        const activeDrafts = drafts.filter((draft) => draft.status !== "published" && draft.status !== "rejected");
        if (activeDrafts.length) {
          throw new HttpRouteError("Ontology branch has active working states and cannot be archived", 409);
        }
      }
      const body = await readJsonBodyWithSchema(request, ontologyBranchStateMutationRequestSchema);
      if (body.projectId !== projectId) {
        throw new HttpRouteError("request projectId must match route projectId", 400);
      }
      const run = () => archiveOntologyBranch({
        persistence: context.persistence!,
        namespace: ontologyControlPlaneNamespace(context),
        tenant,
        actor: user.userId,
        request: body,
        branchId: branch.branchId
      });
      const archived = context.persistence.withAdvisoryLock
        ? await context.persistence.withAdvisoryLock(`ontology-branches:${projectId}`, run)
        : await run();
      sendJson(response, { ok: true, kind: "ontology_branch_archived", branch: archived });
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}
