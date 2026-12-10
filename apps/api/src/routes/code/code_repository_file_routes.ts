import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  CodeBuildSourceFileResponse,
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
import { openCodeRepositoryRead } from "../../code/build/code_build_artifact_read_authority.js";
import { CodeServiceError } from "../../code/core/domain.js";
import { readCodeBuildSourceSnapshot } from "../../code/providers/postgres_code_branch_snapshot.js";
import { assertTextFilePath, normalizeRepoPath } from "../../code/providers/postgres_code_model.js";
import type { PlatformCodeService } from "../../core/runtime/platform_runtime_services.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";
import { routeCodeActor } from "../access/route_code_project_access.js";
import { codeBuildRouteReadAuthority } from "../capabilities/code_build_source_access.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  codeFileDeleteRequestBodySchema,
  codeFileDiscardRequestBodySchema,
  codeFileRenameRequestBodySchema,
  codeFileSaveRequestBodySchema,
  codeDirectoryDeleteRequestBodySchema,
  codeDirectoryRenameRequestBodySchema,
  codeResourceImportsUpdateRequestBodySchema
} from "./code_request_schemas.js";

export interface CodeRepositoryFileRouteContext {
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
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

  if (request.method === "POST" && action === "directory" && (subAction === "rename" || subAction === "delete")) {
    const access = await context.requireRepositoryProjectAccess(request, repoId, context.projectContext, "write");
    if (subAction === "rename") {
      const body = await readJsonBodyWithSchema(request, codeDirectoryRenameRequestBodySchema);
      if (!context.provider.renameDirectory) throw new CodeServiceError("directory rename is unavailable", { status: 503 });
      sendJson(response, await context.provider.renameDirectory(repoId, { ...body, actor: routeCodeActor(access) }));
    } else {
      const body = await readJsonBodyWithSchema(request, codeDirectoryDeleteRequestBodySchema);
      if (!context.provider.deleteDirectory) throw new CodeServiceError("directory deletion is unavailable", { status: 503 });
      sendJson(response, await context.provider.deleteDirectory(repoId, { ...body, actor: routeCodeActor(access) }));
    }
    return true;
  }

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
    const buildId = url.searchParams.get("buildId");
    if (buildId !== null) {
      const body = await readBuildSourceFile(request, url, context, repoId, path, buildId);
      sendJson(response, body);
      return true;
    }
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

async function readBuildSourceFile(
  request: IncomingMessage, url: URL, context: CodeRepositoryFileRouteContext, repoId: string, path: string, buildId: string
): Promise<CodeBuildSourceFileResponse> {
  const relativePath = normalizeRepoPath(path);
  const entrypoint = url.searchParams.get("entrypoint");
  if (!buildId.trim() || (!relativePath && !entrypoint)) throw new CodeServiceError("Build and source file are required", { status: 400 });
  if (relativePath) assertTextFilePath(relativePath);
  const repository = await context.provider.getRepository(repoId, context.projectContext);
  const authority = await codeBuildRouteReadAuthority(request, url, context.auth);
  const revalidate = await openCodeRepositoryRead(repository, context.projects, authority ?? {});
  const build = await context.builds.getBuild(buildId);
  const expectedArtifactSha256 = url.searchParams.get("artifactSha256");
  if (build.repoId !== repoId || (expectedArtifactSha256 !== null && build.artifact?.sha256 !== expectedArtifactSha256)) {
    throw new CodeServiceError("Build source is unavailable for this repository", { status: 404 });
  }
  const snapshot = await readCodeBuildSourceSnapshot(context.provider, build);
  const matchingEntrypoint = entrypoint && build.artifact?.entrypoints.includes(entrypoint) ? entrypoint : null;
  const matches = snapshot.files.filter(({ path: candidate }) => relativePath ? candidate === relativePath
    : candidate === matchingEntrypoint || candidate.replace(/\.[tj]sx?$/i, ".js") === matchingEntrypoint);
  if (matches.length !== 1) throw new CodeServiceError("File is unavailable in the committed snapshot", { status: 404 });
  await revalidate();
  return { file: matches[0]!, source: { branch: snapshot.branch, commitHash: snapshot.commitHash } };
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
