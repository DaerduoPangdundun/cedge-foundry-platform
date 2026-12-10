import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  CodeBuildCreateRequest,
  CodeBuildExecuteRequest,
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
import { CodeServiceError } from "../../code/core/domain.js";
import { codeBuildArtifactContainerRuntime } from "../../code/runtime/code_build_container_runtime.js";
import type { PlatformCodeService } from "../../core/runtime/platform_runtime_services.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { requireRoutePermission, requireRouteSessionUser } from "../route_auth.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import { requireCodeRouteProjectAccess, routeCodeActor } from "../access/route_code_project_access.js";
import {codeBuildRouteSourceAuthority,codeBuildRouteReadAuthority} from "../capabilities/code_build_source_access.js";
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
  const readBuild=async(id:string)=>{if(!builds.readBuild)throw new CodeServiceError("Native Code sensitive artifact read owner is unavailable",{status:503});return builds.readBuild(id,await codeBuildRouteReadAuthority(request,url,context.auth));};
  const readBuilds=async(repoId:string|undefined,limit:number)=>{const records=await builds.listBuilds(repoId,limit);if(!records.length)return records;if(!builds.readBuilds)throw new CodeServiceError("Native Code sensitive artifact read owner is unavailable",{status:503});return builds.readBuilds(repoId,limit,await codeBuildRouteReadAuthority(request,url,context.auth));};

  if (request.method === "GET" && url.pathname === "/api/code/builds") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "code global build access requires platform admin permission"
    );
    const repoId = url.searchParams.get("repoId") || undefined;
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: CodeBuildsResponse = { builds: await readBuilds(repoId, limit) };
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
    const build = await readBuild(buildActionRoute.buildId);
    if (!build.artifact) throw new CodeServiceError(
      "code artifact execution requires a published build artifact",
      { status: 409 }
    );
    const session = await requireRouteSessionUser(request, context.auth);
    const modelAccess = session.principal?.id === user.userId && context.auth?.resolveObjectSecurityPrincipal
      ? createRouteAipModelAccess(request, context.auth, session) : undefined;
    const result = await builds.executeBuild(buildActionRoute.buildId, body, user.userId, {
      expectedArtifactSha256: build.artifact.sha256,
      ...(modelAccess ? {modelAccess} : {}),
      functionRuntime: codeBuildArtifactContainerRuntime(build.artifact, body.entrypoint)
    });
    await readBuild(buildActionRoute.buildId);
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
    const body: CodeBuildResponse = { build: await readBuild(buildRoute.buildId) };
    sendJson(response, body);
    return true;
  }

  const debugSessionRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId");
  const debugSessionActionRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId/:action");
  const debugCommandRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId/commands");
  const debugEvaluateRoute = matchRoutePath(url, "/api/code/debug-sessions/:sessionId/evaluate");
  if (debugSessionRoute && request.method === "GET") {
    const access = await requireCodeRouteProjectAccess(request, context, projectContext, "read");
    const result: CodeDebugSession = builds.getDebugSession(
      debugSessionRoute.sessionId!,
      requiredCodeActor(access)
    );
    await readBuild(result.buildId);
    sendJson(response, result);
    return true;
  }
  if (debugSessionActionRoute) {
    if (request.method !== "POST") return false;
    const access = await requireCodeRouteProjectAccess(request, context, projectContext, "write");
    const actor = requiredCodeActor(access);
    await readBuild(builds.getDebugSession(debugSessionActionRoute.sessionId!,actor).buildId);
    if (debugCommandRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, codeDebugCommandRequestBodySchema) as CodeDebugCommandRequest;
      const result: CodeDebugSession = await builds.commandDebugSession(
        debugSessionActionRoute.sessionId!,
        actor,
        body.command
      );
      await readBuild(result.buildId);
      sendJson(response, result);
      return true;
    }
    if (debugEvaluateRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, codeDebugEvaluateRequestBodySchema) as CodeDebugEvaluateRequest;
      const result: CodeDebugEvaluateResponse = await builds.evaluateDebugSession(
        debugSessionActionRoute.sessionId!,
        actor,
        body.expression,
        body.frameId
      );
      await readBuild(builds.getDebugSession(debugSessionActionRoute.sessionId!,actor).buildId);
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
      if(!builds.readChecks)throw new CodeServiceError("Native Code sensitive check read owner is unavailable",{status:503});
      const body: CodeChecksResponse = { repoId, checks: await builds.readChecks(repoId,await codeBuildRouteReadAuthority(request,url,context.auth)) };
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, codeChecksRunRequestBodySchema) as CodeChecksRunRequest;
      const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
      const result: CodeRunChecksResponse = await builds.runChecks(repoId, requiredCodeActor(access), {
        testPath: body.testPath,
        testName: body.testName
      }, await codeBuildRouteSourceAuthority(request, url, context.auth, await context.code.repositories.getRepository(repoId, projectContext)));
      sendJson(response, result, 201);
      return true;
    }
  }
  if (action === "builds") {
    if (request.method === "GET") {
      await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
      const limit = readPositiveIntegerQueryParam(url, "limit", 20);
      const body: CodeBuildsResponse = { builds: await readBuilds(repoId, limit) };
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST") {
      await readJsonBodyWithSchema(request, codeBuildCreateRequestBodySchema) as CodeBuildCreateRequest;
      const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
      const result: CodeBuildResponse = await builds.createBuild(repoId, requiredCodeActor(access),
        await codeBuildRouteSourceAuthority(request, url, context.auth, await context.code.repositories.getRepository(repoId, projectContext)));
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
      body,
      await codeBuildRouteSourceAuthority(request, url, context.auth, await context.code.repositories.getRepository(repoId, projectContext))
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
