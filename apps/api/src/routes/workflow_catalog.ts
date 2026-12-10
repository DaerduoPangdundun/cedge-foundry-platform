import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorBody, routeErrorStatus, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import { requestStrictObject } from "../http/request_schema.js";
import type { WorkflowCatalogService, WorkflowProjectScope } from "../workflow_orchestration/workflow_catalog_service.js";
import type { WorkflowCatalogCursor } from "../workflow_orchestration/workflow_catalog_persistence.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import type { NativeWorkflowOperationProvider } from "../platform/operations/platform_operation_native_workflow_provider.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { authorizeWorkflowDependencies } from "./workflow/workflow_catalog_dependency_access.js";
import { nativeRouteAccess } from "./workflow_execution.js";

const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const saveSchema = requestStrictObject({ expectedRevision: revision.nullable(), definition: z.record(z.string(), z.json()) });
const publishSchema = requestStrictObject({ expectedRevision: revision });

export interface WorkflowCatalogRouteContext {
  catalog?: WorkflowCatalogService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  logic?: PlatformLogicService;
  agents?: PlatformAgentStudioService;
  nativeOperations?: NativeWorkflowOperationProvider;
}

export async function handleWorkflowCatalogRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: WorkflowCatalogRouteContext): Promise<boolean> {
  const list = url.pathname === "/api/workflows";
  const draft = matchRoutePath(url, "/api/workflows/:workflowId/draft");
  const publish = matchRoutePath(url, "/api/workflows/:workflowId/publish");
  const version = matchRoutePath(url, "/api/workflows/:workflowId/versions/:version");
  if (!list && !draft && !publish && !version) return false;
  try {
    const read = request.method === "GET" && (list || draft || version);
    const write = request.method === "POST" && (draft || publish);
    if (!read && !write) throw new HttpRouteError("method not allowed", 405);
    const access = await requireRouteProjectAccess(request, { auth: context.auth, projects: context.projects, scope: { projectId: url.searchParams.get("projectId") ?? undefined }, mode: read ? "read" : "write", area: "workflow" });
    if (!context.catalog) throw new HttpRouteError("workflow catalog is unavailable", 503);
    const scope: WorkflowProjectScope = { projectId: access.project!.projectId, organizationId: access.organizationId, spaceId: access.spaceId };
    const id = draft?.workflowId ?? publish?.workflowId ?? version?.workflowId;
    if (id && !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(id)) throw new HttpRouteError("invalid workflow ID", 400);
    if (list) {
      const page = await context.catalog.list(scope, readPositiveIntegerQueryParam(url, "limit", 50), readCursor(url));
      sendJson(response, { ok: true, ...page, nextCursor: page.nextCursor ? Buffer.from(JSON.stringify(page.nextCursor)).toString("base64url") : null });
    } else if (draft && read) {
      const result = await context.catalog.getDraft(scope, id!);
      if (!result) throw new HttpRouteError("workflow not found", 404);
      sendJson(response, { ok: true, draft: result });
    } else if (draft) {
      const body = await readJsonBodyWithSchema(request, saveSchema);
      sendJson(response, { ok: true, draft: await context.catalog.save(scope, id!, access.authUser.userId, body.expectedRevision, body.definition) });
    } else if (publish) {
      const body = await readJsonBodyWithSchema(request, publishSchema);
      sendJson(response, { ok: true, version: await context.catalog.publish(scope, id!, access.authUser.userId, body.expectedRevision, async definition => {
        const nativeAccess = definition.nodes.some(node => node.kind === "operation")
          ? (await nativeRouteAccess(request, url, context, "write", "native-catalog", new AbortController().signal)).options.access : undefined;
        return authorizeWorkflowDependencies(definition, { ...access, nativeAccess }, context);
      }) });
    } else if (version) {
      if (!/^[1-9][0-9]*$/.test(version.version) || !Number.isSafeInteger(Number(version.version))) throw new HttpRouteError("invalid workflow version", 400);
      const result = await context.catalog.getVersion(scope, id!, Number(version.version));
      if (!result) throw new HttpRouteError("workflow version not found", 404);
      sendJson(response, { ok: true, version: result });
    }
  } catch (error) { sendJson(response, routeErrorBody(error), routeErrorStatus(error)); }
  return true;
}

function readCursor(url: URL): WorkflowCatalogCursor | undefined {
  const encoded = url.searchParams.get("cursor");
  if (!encoded) return undefined;
  try {
    if (encoded.length > 2048) throw new Error();
    const value: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    const cursor = value as WorkflowCatalogCursor;
    if (typeof cursor.updatedAt !== "string" || !Number.isFinite(Date.parse(cursor.updatedAt)) || typeof cursor.workflowId !== "string" || cursor.workflowId.length > 128 || !cursor.workflowId.trim()) throw new Error();
    return { updatedAt: cursor.updatedAt, workflowId: cursor.workflowId };
  } catch { throw new HttpRouteError("invalid workflow cursor", 400); }
}
