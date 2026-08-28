import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  CodeBuildCreateRequest,
  CodeBuildExecuteRequest,
  CodeBuildRecord,
  CodeBuildResponse,
  CodeBuildsResponse,
  CodeDebugCommandRequest,
  CodeDebugEvaluateRequest,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeProjectContext,
  CodeRunChecksResponse,
  CodeChecksResponse,
  CodeChecksRunRequest,
  CodeTypescriptV2MigrationPreview
} from "#shared/code";
import { CodeServiceError } from "../code/core/domain.js";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRoutePermission } from "./route_auth.js";
import { requireCodeRouteProjectAccess, routeCodeActor } from "./route_code_project_access.js";
import {
  codeBuildCreateRequestBodySchema,
  codeBuildExecuteRequestBodySchema,
  codeChecksRunRequestBodySchema,
  codeDebugCommandRequestBodySchema,
  codeDebugEvaluateRequestBodySchema,
  codeDebugStartRequestBodySchema
} from "./code_request_schemas.js";

export interface CodeBuildDebugRouteContext {
  code: PlatformCodeService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

export async function handleCodeBuildDebugRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: CodeBuildDebugRouteContext,
  projectContext: CodeProjectContext | undefined
): Promise<boolean> {
  const { builds } = context.code;

  if (request.method === "GET" && url.pathname === "/api/code/builds") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "code global build access requires platform admin permission"
    );
    const repoId = url.searchParams.get("repoId") || undefined;
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: CodeBuildsResponse = { builds: await builds.listBuilds(repoId, limit) };
    sendJson(response, body);
    return true;
  }

  const buildRoute = matchRoutePath(url, "/api/code/builds/:buildId");
  const buildActionRoute = matchRoutePath(url, "/api/code/builds/:buildId/:action");
  if (request.method === "POST" && buildActionRoute?.action === "execute") {
    const user = await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "code artifact execution requires platform admin permission"
    );
    const body = await readJsonBodyWithSchema(request, codeBuildExecuteRequestBodySchema) as CodeBuildExecuteRequest;
    const build = await builds.getBuild(buildActionRoute.buildId);
    if (!build.artifact) throw new CodeServiceError(
      "code artifact execution requires a published build artifact",
      { status: 409 }
    );
    const result = await builds.executeBuild(buildActionRoute.buildId, body, user.userId, {
      expectedArtifactSha256: build.artifact.sha256,
      functionRuntime: codeArtifactContainerRuntime(build, body)
    });
    sendJson(response, result);
    return true;
  }
  if (request.method === "GET" && buildRoute) {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "code global build access requires platform admin permission"
    );
    const body: CodeBuildResponse = { build: await builds.getBuild(buildRoute.buildId) };
    sendJson(response, body);
    return true;
  }

  const debugSessionRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId");
  const debugSessionActionRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId/:action");
  if (debugSessionRoute && request.method === "GET") {
    const access = await requireCodeRouteProjectAccess(request, context, projectContext, "read");
    const result: CodeDebugSession = builds.getDebugSession(
      debugSessionRoute.sessionId!,
      requiredCodeActor(access)
    );
    sendJson(response, result);
    return true;
  }
  if (debugSessionActionRoute && request.method === "POST") {
    const access = await requireCodeRouteProjectAccess(request, context, projectContext, "write");
    const actor = requiredCodeActor(access);
    if (debugSessionActionRoute.action === "commands") {
      const body = await readJsonBodyWithSchema(request, codeDebugCommandRequestBodySchema) as CodeDebugCommandRequest;
      const result: CodeDebugSession = await builds.commandDebugSession(
        debugSessionActionRoute.sessionId!,
        actor,
        body.command
      );
      sendJson(response, result);
      return true;
    }
    if (debugSessionActionRoute.action === "evaluate") {
      const body = await readJsonBodyWithSchema(request, codeDebugEvaluateRequestBodySchema) as CodeDebugEvaluateRequest;
      const result: CodeDebugEvaluateResponse = await builds.evaluateDebugSession(
        debugSessionActionRoute.sessionId!,
        actor,
        body.expression,
        body.frameId
      );
      sendJson(response, result);
      return true;
    }
  }

  const repoSubActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action/:subAction");
  const repoActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action");
  const repoRoute = repoSubActionRoute ?? repoActionRoute;
  if (!repoRoute) return false;

  const repoId = repoRoute.repoId!;
  const action = "action" in repoRoute ? repoRoute.action : undefined;
  const subAction = "subAction" in repoRoute ? repoRoute.subAction : undefined;
  if (action === "checks") {
    if (request.method === "GET") {
      await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
      const body: CodeChecksResponse = { repoId, checks: await builds.listChecks(repoId) };
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, codeChecksRunRequestBodySchema) as CodeChecksRunRequest;
      const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
      const result: CodeRunChecksResponse = await builds.runChecks(repoId, requiredCodeActor(access), {
        testPath: body.testPath,
        testName: body.testName
      });
      sendJson(response, result, 201);
      return true;
    }
  }
  if (action === "builds") {
    if (request.method === "GET") {
      await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
      const limit = readPositiveIntegerQueryParam(url, "limit", 20);
      const body: CodeBuildsResponse = { builds: await builds.listBuilds(repoId, limit) };
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST") {
      await readJsonBodyWithSchema(request, codeBuildCreateRequestBodySchema) as CodeBuildCreateRequest;
      const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
      const result: CodeBuildResponse = await builds.createBuild(repoId, requiredCodeActor(access));
      sendJson(response, result, 201);
      return true;
    }
  }
  if (request.method === "POST" && action === "debug-sessions") {
    const body = await readJsonBodyWithSchema(request, codeDebugStartRequestBodySchema) as CodeDebugStartRequest;
    const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
    const result: CodeDebugSession = await builds.startDebugSession(
      repoId,
      requiredCodeActor(access),
      body
    );
    sendJson(response, result, 201);
    return true;
  }
  if (request.method === "GET" && action === "migrations" && subAction === "typescript-v2") {
    await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
    const result: CodeTypescriptV2MigrationPreview = await builds.previewTypescriptV2Migration(repoId);
    sendJson(response, result);
    return true;
  }

  return false;
}

function codeArtifactContainerRuntime(
  build: CodeBuildRecord,
  request: CodeBuildExecuteRequest
) {
  const entrypoint = request.entrypoint?.trim().toLowerCase();
  const languages = build.artifact?.languages ?? [];
  const python = entrypoint?.endsWith(".py") === true
    || (languages.length === 1 && languages[0] === "python");
  return {
    isolation: "container" as const,
    runtimeKind: python ? "python" as const : "typescript_v2" as const,
    deployment: "serverless" as const,
    memoryMb: 512,
    snapshotMode: "default" as const
  };
}

async function requireCodeRepositoryProjectAccess(
  request: IncomingMessage,
  context: CodeBuildDebugRouteContext,
  repoId: string,
  projectContext: CodeProjectContext | undefined,
  mode: "read" | "write"
) {
  const access = await requireCodeRouteProjectAccess(request, context, projectContext, mode);
  await context.code.repositories.getRepository(repoId, projectContext);
  return access;
}

function requiredCodeActor(
  access: Awaited<ReturnType<typeof requireCodeRouteProjectAccess>>
): string {
  const actor = routeCodeActor(access)?.trim();
  if (!actor) throw new CodeServiceError("verified actor is required for Function debugging", { status: 401 });
  return actor;
}
