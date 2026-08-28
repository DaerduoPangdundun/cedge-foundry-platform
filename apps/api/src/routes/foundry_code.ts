import type { IncomingMessage, ServerResponse } from "node:http";
import {
  FoundryCodeError,
} from "../code/core/foundry_code.js";
import type {
  CodeBuildResponse,
  CodeBuildsResponse,
  CodeBuildCreateRequest,
  CodeChangeSummaryResponse,
  CodeChecksResponse,
  CodeChecksRunRequest,
  CodeFileSaveRequest,
  CodeFileResponse,
  CodeFileSaveResult,
  CodeLineage,
  CodeProjectContext,
  CodePreview,
  CodeProposalCreateRequest,
  CodeProposalResponse,
  CodeRepositoriesResponse,
  CodeRepositoryResponse,
  CodeRunChecksResponse,
  CodeTreeResponse,
  CodeWorkspace,
  CodeBranchesResponse
} from "#shared/code";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  codeBuildCreateRequestBodySchema,
  codeChecksRunRequestBodySchema,
  codeFileSaveRequestBodySchema,
  codeProposalCreateRequestBodySchema
} from "./code_request_schemas.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  requireRouteUser,
  routeSessionTenantScope
} from "./route_auth.js";
import { requireCodeRouteProjectAccess, routeCodeActor } from "./route_code_project_access.js";

interface FoundryCodeRouteContext {
  code: PlatformCodeService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

function boolQuery(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return !["false", "0", "no"].includes(value.toLowerCase());
}

function projectContextFromQuery(url: URL): CodeProjectContext | undefined {
  const projectId = url.searchParams.get("projectId") || "";
  const name = url.searchParams.get("projectName") || "";
  if (!projectId) return undefined;
  const portfolio = url.searchParams.get("portfolio") || "Runtime Workspace";
  const displayName = name || projectId;
  return {
    projectId,
    name: displayName,
    portfolio,
    location: `/${portfolio}/${displayName}`,
    pathSegments: [portfolio, displayName]
  };
}

function projectContextFromBody(value: unknown): CodeProjectContext | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const projectId = typeof record.projectId === "string" ? record.projectId : "";
  const name = typeof record.name === "string" ? record.name : "";
  if (!projectId) return undefined;
  const portfolio = typeof record.portfolio === "string" && record.portfolio ? record.portfolio : "Runtime Workspace";
  const displayName = name || projectId;
  const pathSegments = Array.isArray(record.pathSegments)
    ? record.pathSegments.filter((segment): segment is string => typeof segment === "string" && segment.length > 0)
    : [portfolio, displayName];
  return {
    projectId,
    name: displayName,
    portfolio,
    location: typeof record.location === "string" && record.location ? record.location : `/${portfolio}/${displayName}`,
    pathSegments
  };
}

async function requireFoundryCodeRepositoryProjectAccess(
  request: IncomingMessage,
  context: FoundryCodeRouteContext,
  repoId: string,
  projectContext: CodeProjectContext | undefined,
  mode: "read" | "write"
) {
  const access = await requireCodeRouteProjectAccess(request, context, projectContext, mode, "foundry code");
  await context.code.foundry.getRepository(repoId, projectContext);
  return access;
}

export async function handleFoundryCodeRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: FoundryCodeRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/foundry-code")) {
    return false;
  }

  try {
    const session = await requireRouteSessionUser(request, context.auth);
    context = {
      ...context,
      code: context.code.forTenant?.(routeSessionTenantScope(session)) ?? context.code
    };
    const { foundry } = context.code;
    const projectContext = projectContextFromQuery(url);
    if (request.method === "GET" && url.pathname === "/api/foundry-code/workspaces") {
      await requireRouteUser(request, context.auth);
      const body: CodeWorkspace = await foundry.workspace();
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/foundry-code/repos") {
      await requireCodeRouteProjectAccess(request, context, projectContext, "read", "foundry code");
      const body: CodeRepositoriesResponse = { repos: await foundry.listRepositories(projectContext) };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/foundry-code/builds") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "foundry code global build access requires platform admin permission"
      );
      const repoId = url.searchParams.get("repoId") || undefined;
      const limit = readPositiveIntegerQueryParam(url, "limit", 20);
      const body: CodeBuildsResponse = { builds: await foundry.listBuilds({ repoId, limit }) };
      sendJson(response, body);
      return true;
    }

    const buildRoute = matchRoutePath(url, "/api/foundry-code/builds/:buildId");
    if (request.method === "GET" && buildRoute) {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "foundry code global build access requires platform admin permission"
      );
      const body: CodeBuildResponse = { build: await foundry.getBuild(buildRoute.buildId) };
      sendJson(response, body);
      return true;
    }

    const repoRootRoute = matchRoutePath(url, "/api/foundry-code/repos/:repoId");
    const repoActionRoute = matchRoutePath(url, "/api/foundry-code/repos/:repoId/:action");
    const repoRoute = repoRootRoute ?? repoActionRoute;
    if (repoRoute) {
      const repoId = repoRoute.repoId;
      const action = "action" in repoRoute ? repoRoute.action : undefined;

      if (request.method === "GET" && !action) {
        await requireCodeRouteProjectAccess(request, context, projectContext, "read", "foundry code");
        const body: CodeRepositoryResponse = { repo: await foundry.getRepository(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "branches") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeBranchesResponse = { repoId, branches: await foundry.listBranches(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "checks") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeChecksResponse = { repoId, checks: await foundry.listChecks(repoId) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "checks") {
        const body = await readJsonBodyWithSchema(request, codeChecksRunRequestBodySchema) as CodeChecksRunRequest;
        const access = await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeRunChecksResponse = await foundry.runChecks(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result, 201);
        return true;
      }

      if (request.method === "GET" && action === "changes") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeChangeSummaryResponse = { changes: await foundry.getChanges(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "tree") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const path = url.searchParams.get("path") || "";
        const recursive = boolQuery(url.searchParams.get("recursive"), true);
        const body: CodeTreeResponse = await foundry.getTree(repoId, path, recursive);
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "file") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const path = url.searchParams.get("path") || "";
        const body: CodeFileResponse = { file: await foundry.readFile(repoId, path) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "PUT" && action === "file") {
        const body = await readJsonBodyWithSchema(request, codeFileSaveRequestBodySchema) as CodeFileSaveRequest;
        const access = await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeFileSaveResult = await foundry.saveFile(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result);
        return true;
      }

      if (request.method === "GET" && action === "builds") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const limit = readPositiveIntegerQueryParam(url, "limit", 20);
        const body: CodeBuildsResponse = { builds: await foundry.listBuilds({ repoId, limit }) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "builds") {
        const body = await readJsonBodyWithSchema(request, codeBuildCreateRequestBodySchema) as CodeBuildCreateRequest;
        const access = await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeBuildResponse = await foundry.createBuild(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result, 201);
        return true;
      }

      if (request.method === "GET" && action === "lineage") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeLineage = await foundry.getLineage(repoId);
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "preview") {
        await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const dataset = url.searchParams.get("dataset") || undefined;
        const body: CodePreview = await foundry.preview(repoId, dataset);
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "proposals") {
        const body = await readJsonBodyWithSchema(request, codeProposalCreateRequestBodySchema) as CodeProposalCreateRequest;
        const proposalProjectContext = projectContext ?? projectContextFromBody(body.projectContext);
        const access = await requireFoundryCodeRepositoryProjectAccess(request, context, repoId, proposalProjectContext, "write");
        const result: CodeProposalResponse = await foundry.createProposal(repoId, {
          ...body,
          actor: routeCodeActor(access),
          projectContext: proposalProjectContext
        });
        sendJson(response, result, 201);
        return true;
      }
    }

    sendJson(response, { error: "foundry code endpoint not found" }, 404);
    return true;
  } catch (error) {
    const status = error instanceof FoundryCodeError ? error.status : routeErrorStatus(error);
    sendJson(response, routeErrorBody(error), status);
    return true;
  }
}
