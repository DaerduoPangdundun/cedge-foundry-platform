import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  CodeFileDeleteRequest,
  CodeFileDiscardRequest,
  CodeFileRenameRequest,
  CodeFileResponse,
  CodeFileSaveRequest,
  CodeFileSearchResult,
  CodeProjectContext,
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest,
  CodeTreeResponse
} from "#shared/code";
import { CodeServiceError } from "../code/core/domain.js";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import type { RouteProjectAccessResult } from "./route_project_access.js";
import { routeCodeActor } from "./route_code_project_access.js";
import {
  codeFileDeleteRequestBodySchema,
  codeFileDiscardRequestBodySchema,
  codeFileRenameRequestBodySchema,
  codeFileSaveRequestBodySchema,
  codeResourceImportsUpdateRequestBodySchema
} from "./code_request_schemas.js";

export interface CodeRepositoryFileRouteContext {
  provider: PlatformCodeService["repositories"];
  builds: PlatformCodeService["builds"];
  projectContext: CodeProjectContext | undefined;
  requireRepositoryProjectAccess: (
    request: IncomingMessage,
    repoId: string,
    projectContext: CodeProjectContext | undefined,
    mode: "read" | "write"
  ) => Promise<RouteProjectAccessResult>;
}

export async function handleCodeRepositoryFileRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: CodeRepositoryFileRouteContext
): Promise<boolean> {
  const repoSubActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action/:subAction");
  const repoActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action");
  const repoRoute = repoSubActionRoute ?? repoActionRoute;
  if (!repoRoute) return false;

  const repoId = repoRoute.repoId!;
  const action = "action" in repoRoute ? repoRoute.action : undefined;
  const subAction = "subAction" in repoRoute ? repoRoute.subAction : undefined;

  if (request.method === "GET" && action === "tree") {
    await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "read");
    const path = url.searchParams.get("path") || "";
    const recursive = boolQuery(url.searchParams.get("recursive"), true);
    const body: CodeTreeResponse = await context.provider.getTree(repoId, path, recursive);
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && action === "resource-imports") {
    await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "read");
    const body: CodeResourceImportsResponse = await context.builds.resourceImports(repoId);
    sendJson(response, body);
    return true;
  }

  if (request.method === "PUT" && action === "resource-imports") {
    const body = await readJsonBodyWithSchema(request, codeResourceImportsUpdateRequestBodySchema) as CodeResourceImportsUpdateRequest;
    const access = await context.requireRepositoryProjectAccess(
      request,
      repoId,
      context.projectContext,
      "write"
    );
    const result: CodeResourceImportsResponse = await context.builds.updateResourceImports(
      repoId,
      {
        ontologyId: body.ontologyId,
        changes: body.changes,
        expectedModifiedAt: body.expectedModifiedAt
      },
      requiredRepositoryActor(access)
    );
    sendJson(response, result);
    return true;
  }

  if (request.method === "GET" && action === "search") {
    await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "read");
    const query = url.searchParams.get("q") || "";
    const limit = readPositiveIntegerQueryParam(url, "limit", 50);
    const body: CodeFileSearchResult = await context.provider.searchFiles(repoId, query, limit);
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && action === "file") {
    await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "read");
    const path = url.searchParams.get("path") || "";
    const body: CodeFileResponse = { file: await context.provider.readFile(repoId, path) };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && action === "file" && subAction === "discard") {
    const body = await readJsonBodyWithSchema(request, codeFileDiscardRequestBodySchema) as CodeFileDiscardRequest;
    const access = await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "write");
    sendJson(response, await context.provider.discardFile(repoId, {
      ...body,
      actor: routeCodeActor(access)
    }));
    return true;
  }

  if (request.method === "POST" && action === "file" && subAction === "rename") {
    const body = await readJsonBodyWithSchema(request, codeFileRenameRequestBodySchema) as CodeFileRenameRequest;
    const access = await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "write");
    sendJson(response, await context.provider.renameFile(repoId, {
      ...body,
      actor: routeCodeActor(access)
    }));
    return true;
  }

  if (request.method === "POST" && action === "file" && subAction === "delete") {
    const body = await readJsonBodyWithSchema(request, codeFileDeleteRequestBodySchema) as CodeFileDeleteRequest;
    const access = await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "write");
    sendJson(response, await context.provider.deleteFile(repoId, {
      ...body,
      actor: routeCodeActor(access)
    }));
    return true;
  }

  if (request.method === "PUT" && action === "file") {
    const body = await readJsonBodyWithSchema(request, codeFileSaveRequestBodySchema) as CodeFileSaveRequest;
    const access = await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "write");
    sendJson(response, await context.provider.saveFile(repoId, {
      ...body,
      actor: routeCodeActor(access)
    }));
    return true;
  }

  return false;
}

function boolQuery(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return !["false", "0", "no"].includes(value.toLowerCase());
}

function requiredRepositoryActor(access: RouteProjectAccessResult): string {
  const actor = routeCodeActor(access)?.trim();
  if (!actor) throw new CodeServiceError("verified actor is required for Function debugging", { status: 401 });
  return actor;
}
