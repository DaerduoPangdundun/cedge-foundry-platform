import type { IncomingMessage, ServerResponse } from "node:http";
import JSZip from "jszip";
import type {
  CodeBranchComparisonResponse,
  CodeBranchCheckoutRequest,
  CodeBranchCreateRequest,
  CodeBranchDeleteRequest,
  CodeBranchDeleteResult,
  CodeBranchMergeRequest,
  CodeBranchMergeResult,
  CodeBranchesResponse,
  CodeBranchResponse,
  CodeChangeSummaryResponse,
  CodeCommitRequest,
  CodeCommitResponse,
  CodeCommitsResponse,
  CodeDiffResponse,
  CodeLineage,
  CodeNpmDependenciesResponse,
  CodeNpmDependencyInstallRequest,
  CodeNpmDependencyInstallResponse,
  CodeProjectContext,
  CodePreview,
  CodePreviewRequest,
  CodeProposalsResponse,
  CodeRepositoriesResponse,
  CodeRepositoryCreateRequest,
  CodeRepositoryCreateResult,
  CodeRepositoryDeleteRequest,
  CodeRepositoryDeleteResult,
  CodeRepositoryResponse,
  CodeRepositorySettings,
  CodeRepositoryTemplatesResponse,
  CodeRepositoryUpdateRequest,
  CodeRepositoryUpdateResult,
  CodeTagCreateRequest,
  CodeTagDeleteRequest,
  CodeTagResponse,
  CodeTagsResponse,
  CodeWorkspace
} from "#shared/code";
import { CodeServiceError } from "../code/core/domain.js";
import { sendJson } from "../http/http.js";
import { logPlatformHttpError } from "../http/platform_http_observability.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  requireRouteSessionUser,
  requireRouteUser,
  routeSessionTenantScope
} from "./route_auth.js";
import { requireCodeRouteProjectAccess, routeCodeActor } from "./access/route_code_project_access.js";
import { handleCodeBuildDebugRoutes } from "./code/code_build_debug_routes.js";
import { handleCodeProposalRoutes } from "./code/code_proposal_routes.js";
import { handleCodeRepositoryFileRoutes } from "./code/code_repository_file_routes.js";
import type {
  AuthorizedCodeRepositoryCreateRequest,
  AuthorizedCodeRepositoryDeleteRequest,
  AuthorizedCodeRepositoryUpdateRequest
} from "../code/repositories/repository_provider.js";
import {
  codeBranchCheckoutRequestBodySchema,
  codeBranchCreateRequestBodySchema,
  codeBranchDeleteRequestBodySchema,
  codeBranchMergeRequestBodySchema,
  codeCommitRequestBodySchema,
  codeNpmDependencyInstallRequestBodySchema,
  codePreviewRequestBodySchema,
  codeRepositoryCreateRequestBodySchema,
  codeRepositoryDeleteRequestBodySchema,
  codeRepositoryUpdateRequestBodySchema,
  codeTagCreateRequestBodySchema,
  codeTagDeleteRequestBodySchema
} from "./code/code_request_schemas.js";
import { runWithCodeBranch } from "../code/repositories/code_branch_context.js";
import {codeBuildRouteSourceAuthority,codeBuildRouteReadAuthority} from "./capabilities/code_build_source_access.js";

interface CodeRouteContext {
  code: PlatformCodeService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

type CodeRepositoryCreateRouteRequest = Omit<CodeRepositoryCreateRequest, "projectContext"> & { projectContext?: unknown };
type CodeRepositoryUpdateRouteRequest = Omit<CodeRepositoryUpdateRequest, "projectContext"> & { projectContext?: unknown };
type CodeRepositoryDeleteRouteRequest = Omit<CodeRepositoryDeleteRequest, "projectContext"> & { projectContext?: unknown };

type CodeRepositoryClientScopeFields = {
  projectId?: unknown;
  projectBinding?: unknown;
  resourceId?: unknown;
  resourceType?: unknown;
  projectAccess?: unknown;
};

function boolQuery(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return !["false", "0", "no"].includes(value.toLowerCase());
}

function projectContextFromQuery(url: URL): CodeProjectContext | undefined {
  const projectId = url.searchParams.get("projectId") || "";
  const name = url.searchParams.get("projectName") || "";
  if (!projectId) return undefined;
  const displayName = name || projectId;
  return {
    projectId,
    name: displayName,
    location: `/${displayName}`,
    pathSegments: [displayName]
  };
}

function projectContextFromBody(value: unknown): CodeProjectContext | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const projectId = typeof record.projectId === "string" ? record.projectId : "";
  const name = typeof record.name === "string" ? record.name : "";
  if (!projectId) return undefined;
  const displayName = name || projectId;
  const pathSegments = Array.isArray(record.pathSegments)
    ? record.pathSegments.filter((segment): segment is string => typeof segment === "string" && segment.length > 0)
    : [displayName];
  return {
    projectId,
    name: displayName,
    location: typeof record.location === "string" && record.location ? record.location : `/${displayName}`,
    pathSegments
  };
}

async function requireCodeRepositoryProjectAccess(
  request: IncomingMessage,
  context: CodeRouteContext,
  repoId: string,
  projectContext: CodeProjectContext | undefined,
  mode: "read" | "write"
) {
  const access = await requireCodeRouteProjectAccess(request, context, projectContext, mode);
  await context.code.repositories.getRepository(repoId, projectContext);
  return access;
}

export async function handleCodeRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: CodeRouteContext
): Promise<boolean> {
  return runWithCodeBranch(url.searchParams.get("branch") || undefined, () =>
    handleCodeRoutesInBranchContext(request, response, url, context)
  );
}

async function handleCodeRoutesInBranchContext(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: CodeRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/code")) {
    return false;
  }

  const projectContext = projectContextFromQuery(url);

  try {
    const session = await requireRouteSessionUser(request, context.auth);
    context = {
      ...context,
      code: context.code.forTenant?.(routeSessionTenantScope(session)) ?? context.code
    };
    const provider = context.code.repositories;
    const builds = context.code.builds;
    if (await handleCodeBuildDebugRoutes(request, response, url, context, projectContext)) return true;
    if (await handleCodeProposalRoutes(request, response, url, {
      auth:context.auth,
      provider,
      builds,
      projectContext,
      requireRepositoryProjectAccess: (proposalRequest, repoId, proposalProjectContext, mode) =>
        requireCodeRepositoryProjectAccess(proposalRequest, context, repoId, proposalProjectContext, mode)
    })) return true;
    if (await handleCodeRepositoryFileRoutes(request, response, url, {
      auth: context.auth,
      projects: context.projects,
      provider,
      builds,
      projectContext,
      requireRepositoryProjectAccess: (fileRequest, repoId, fileProjectContext, mode) =>
        requireCodeRepositoryProjectAccess(fileRequest, context, repoId, fileProjectContext, mode)
    })) return true;
    if (request.method === "GET" && url.pathname === "/api/code/workspaces") {
      await requireRouteUser(request, context.auth);
      const body: CodeWorkspace = await provider.getWorkspace();
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/code/repos") {
      await requireCodeRouteProjectAccess(request, context, projectContext, "read");
      const body: CodeRepositoriesResponse = {
        repos: await provider.listRepositories(projectContext, {
          includeArchived: boolQuery(url.searchParams.get("includeArchived"), false)
        })
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/code/proposals") {
      await requireCodeRouteProjectAccess(request, context, projectContext, "read");
      const repositories = await provider.listRepositories(projectContext, { includeArchived: false });
      const limit = readPositiveIntegerQueryParam(url, "limit", 500, 500);
      if(!builds.readProposalsForRepositories)throw new CodeServiceError("Native Code validation read owner is unavailable",{status:503});
      const body: CodeProposalsResponse = {
        proposals: await builds.readProposalsForRepositories(
          repositories.map((repository) => repository.repoId),
          limit,
          await codeBuildRouteReadAuthority(request,url,context.auth)
        )
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/code/repos") {
      const body = await readJsonBodyWithSchema(request, codeRepositoryCreateRequestBodySchema) as CodeRepositoryCreateRouteRequest;
      const createProjectContext = projectContext ?? projectContextFromBody(body.projectContext);
      const access = await requireCodeRouteProjectAccess(request, context, createProjectContext, "write");
      const createBody = stripClientRepositoryScope(body);
      const createRequest: AuthorizedCodeRepositoryCreateRequest = {
        ...createBody,
        actor: routeCodeActor(access),
        projectContext: createProjectContext,
        projectAccess: access.accessOptions
      };
      const result: CodeRepositoryCreateResult = await provider.createRepository(createRequest);
      sendJson(response, result, 201);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/code/repository-templates") {
      await requireRouteUser(request, context.auth);
      const body: CodeRepositoryTemplatesResponse = { templates: await provider.listRepositoryTemplates() };
      sendJson(response, body);
      return true;
    }

    const repoRootRoute = matchRoutePath(url, "/api/code/repos/:repoId");
    const repoActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action");
    const repoSubActionRoute = matchRoutePath(url, "/api/code/repos/:repoId/:action/:subAction");
    const repoRoute = repoRootRoute ?? repoActionRoute ?? repoSubActionRoute;
    if (repoRoute) {
      const repoId = repoRoute.repoId!;
      const action = "action" in repoRoute ? repoRoute.action : undefined;
      const subAction = "subAction" in repoRoute ? repoRoute.subAction : undefined;

      if (request.method === "GET" && !action) {
        await requireCodeRouteProjectAccess(request, context, projectContext, "read");
        const body: CodeRepositoryResponse = { repo: await provider.getRepository(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "archive") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const files = await provider.listFiles(repoId);
        const sourceBytes = files.reduce((total, file) => total + Buffer.byteLength(file.content), 0);
        if (sourceBytes > 20 * 1024 * 1024) {
          throw new CodeServiceError("repository export exceeds the 20 MiB source limit", { status: 413 });
        }
        const zip = new JSZip();
        for (const file of files) zip.file(file.path, file.content, { date: new Date(0) });
        const archive = await zip.generateAsync({
          type: "nodebuffer",
          compression: "DEFLATE",
          compressionOptions: { level: 6 },
          platform: "UNIX"
        });
        const filename = `${repoId.replace(/[^A-Za-z0-9._-]+/g, "-") || "repository"}.zip`;
        response.writeHead(200, {
          "cache-control": "no-store",
          "content-disposition": `attachment; filename="${filename}"`,
          "content-length": archive.byteLength,
          "content-type": "application/zip",
          "x-content-type-options": "nosniff"
        });
        response.end(archive);
        return true;
      }

      if (request.method === "PATCH" && !action) {
        const body = await readJsonBodyWithSchema(request, codeRepositoryUpdateRequestBodySchema) as CodeRepositoryUpdateRouteRequest;
        const updateProjectContext = projectContext ?? projectContextFromBody(body.projectContext);
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, updateProjectContext, "write");
        const updateBody = stripClientRepositoryScope(body);
        const updateRequest: AuthorizedCodeRepositoryUpdateRequest = {
          ...updateBody,
          actor: routeCodeActor(access),
          projectContext: updateProjectContext,
          projectAccess: access.accessOptions
        };
        if (updateRequest.settings) {
          requireCodeRepositorySettingsOwner(access);
          await validateCodeRequiredReviewers(
            updateRequest.settings,
            context.auth,
            session.user,
            access.project?.members
          );
        }
        const result: CodeRepositoryUpdateResult = await provider.updateRepository(repoId, updateRequest);
        sendJson(response, result);
        return true;
      }

      if (request.method === "DELETE" && !action) {
        const body = await readJsonBodyWithSchema(request, codeRepositoryDeleteRequestBodySchema) as CodeRepositoryDeleteRouteRequest;
        const deleteProjectContext = projectContext ?? projectContextFromBody(body.projectContext);
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, deleteProjectContext, "write");
        const deleteRequest: AuthorizedCodeRepositoryDeleteRequest = {
          actor: routeCodeActor(access),
          projectContext: deleteProjectContext,
          projectAccess: access.accessOptions
        };
        const result: CodeRepositoryDeleteResult = await provider.deleteRepository(repoId, deleteRequest);
        sendJson(response, result);
        return true;
      }

      if (request.method === "POST" && action === "branches" && subAction === "checkout") {
        const body = await readJsonBodyWithSchema(request, codeBranchCheckoutRequestBodySchema) as CodeBranchCheckoutRequest;
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const result: CodeBranchResponse = await provider.checkoutBranch(repoId, body);
        sendJson(response, result);
        return true;
      }

      if (request.method === "GET" && action === "branches" && subAction === "compare") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const base = url.searchParams.get("base") || "";
        const head = url.searchParams.get("head") || "";
        const body: CodeBranchComparisonResponse = { comparison: await provider.compareBranches(repoId, base, head) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "branches" && subAction === "merge") {
        const body = await readJsonBodyWithSchema(request, codeBranchMergeRequestBodySchema) as CodeBranchMergeRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeBranchMergeResult = await provider.mergeBranch(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result, body.dryRun ? 200 : 201);
        return true;
      }

      if (request.method === "GET" && action === "tags") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeTagsResponse = { repoId, tags: await provider.listTags(repoId) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "tags") {
        const body = await readJsonBodyWithSchema(request, codeTagCreateRequestBodySchema) as CodeTagCreateRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const created = await provider.createTag(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        const result: CodeTagResponse = created;
        sendJson(response, result, 201);
        return true;
      }

      if (request.method === "DELETE" && action === "tags") {
        const body = await readJsonBodyWithSchema(request, codeTagDeleteRequestBodySchema) as CodeTagDeleteRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        sendJson(response, await provider.deleteTag(repoId, {
          ...body,
          actor: routeCodeActor(access)
        }));
        return true;
      }

      if (request.method === "GET" && action === "branches") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeBranchesResponse = { repoId, branches: await provider.listBranches(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "branches" && !subAction) {
        const body = await readJsonBodyWithSchema(request, codeBranchCreateRequestBodySchema) as CodeBranchCreateRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeBranchResponse = await provider.createBranch(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result, 201);
        return true;
      }

      if (request.method === "DELETE" && action === "branches" && !subAction) {
        const body = await readJsonBodyWithSchema(request, codeBranchDeleteRequestBodySchema) as CodeBranchDeleteRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const result: CodeBranchDeleteResult = await provider.deleteBranch(repoId, {
          ...body,
          actor: routeCodeActor(access)
        });
        sendJson(response, result);
        return true;
      }

      if (request.method === "GET" && action === "changes") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeChangeSummaryResponse = { changes: await provider.getChanges(repoId, projectContext) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "diff") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const path = url.searchParams.get("path") || undefined;
        const body: CodeDiffResponse = { diff: await provider.getDiff(repoId, path) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "commits") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const limit = readPositiveIntegerQueryParam(url, "limit", 20);
        const body: CodeCommitsResponse = { commits: await provider.listCommits(repoId, limit) };
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "commits") {
        const body = await readJsonBodyWithSchema(request, codeCommitRequestBodySchema) as CodeCommitRequest;
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const actor = routeCodeActor(access);
        const commitRequest = {...body, actor};
        if (!provider.prepareCommit) throw new CodeServiceError("Native checked-source commit preparation is unavailable", {status: 503});
        const prepared = await provider.prepareCommit(repoId, commitRequest);
        const authority = await codeBuildRouteSourceAuthority(request, url, context.auth, await provider.getRepository(repoId, projectContext));
        const validation = await builds.runChecks(repoId, actor, {}, authority ? {...authority, sourceSnapshot: prepared} : {sourceSnapshot: prepared});
        const failedChecks = validation.checks.filter((check) => check.status === "failed");
        if (validation.build.status !== "succeeded" || failedChecks.length) {
          const details = failedChecks.map((check) => check.name).join(", ");
          throw new CodeServiceError(
            details
              ? `Commit checks failed: ${details}. Open Checks for diagnostics.`
              : "Commit build failed. Open Checks for diagnostics.",
            { status: 409 }
          );
        }
        if (validation.build.artifact?.sourceDigest !== prepared.sourceDigest)
          throw new CodeServiceError("Commit checks did not attest the selected native source snapshot", {status: 409});
        const result: CodeCommitResponse = await provider.createCommit(repoId, commitRequest, prepared, authority
          ? {authorize: () => builds.authorizeBuildSourceSelection
            ? builds.authorizeBuildSourceSelection(repoId, actor!, prepared, authority)
            : Promise.reject(new CodeServiceError("Native commit dependency authority is unavailable", {status: 503})),
            authorizeAfterCommit: async commit => {
              if (!builds.authorizeBuildSourceSelection) throw new CodeServiceError("Native commit dependency authority is unavailable", {status: 503});
              const completed = await provider.getCommittedBranchSnapshot(repoId, prepared.branch, commit.hash);
              await builds.authorizeBuildSourceSelection(repoId, actor!, completed, authority);
            }}
          : undefined);
        sendJson(response, result, 201);
        return true;
      }

      if (request.method === "GET" && action === "lineage") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeLineage = await builds.getLineage(repoId);
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "preview") {
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const previewRequest = await readJsonBodyWithSchema(request, codePreviewRequestBodySchema) as CodePreviewRequest;
        const actor = routeCodeActor(access);
        if (!actor) throw new CodeServiceError("verified actor is required for code preview", { status: 401 });
        const body: CodePreview = await builds.preview(repoId, actor, previewRequest,
          await codeBuildRouteSourceAuthority(request, url, context.auth, await provider.getRepository(repoId, projectContext)));
        sendJson(response, body);
        return true;
      }

      if (request.method === "GET" && action === "dependencies") {
        await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "read");
        const body: CodeNpmDependenciesResponse = await builds.npmDependencies(repoId);
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST" && action === "dependencies") {
        const access = await requireCodeRepositoryProjectAccess(request, context, repoId, projectContext, "write");
        const installRequest = await readJsonBodyWithSchema(
          request,
          codeNpmDependencyInstallRequestBodySchema
        ) as CodeNpmDependencyInstallRequest;
        const actor = routeCodeActor(access);
        if (!actor) throw new CodeServiceError("verified actor is required for dependency installation", { status: 401 });
        const body: CodeNpmDependencyInstallResponse = await builds.installNpmDependency(repoId, installRequest, actor);
        sendJson(response, body, 201);
        return true;
      }

    }

    sendJson(response, { error: "code endpoint not found" }, 404);
    return true;
  } catch (error) {
    const status = error instanceof CodeServiceError ? error.status : routeErrorStatus(error);
    if (status >= 500) {
      logPlatformHttpError(error, { component: "code_routes" });
    }
    sendJson(response, routeErrorBody(error), status);
    return true;
  }
}

function stripClientRepositoryScope<T extends object>(
  body: T
): Omit<T, keyof CodeRepositoryClientScopeFields | "projectContext" | "actor"> {
  const {
    actor: _actor,
    projectContext: _projectContext,
    projectId: _projectId,
    projectBinding: _projectBinding,
    resourceId: _resourceId,
    resourceType: _resourceType,
    projectAccess: _projectAccess,
    ...scopedBody
  } = body as T & CodeRepositoryClientScopeFields & { actor?: unknown; projectContext?: unknown };
  return scopedBody;
}

function requireCodeRepositorySettingsOwner(
  access: Awaited<ReturnType<typeof requireCodeRepositoryProjectAccess>>
): void {
  const principals = new Set([routeCodeActor(access), ...(access.actorGroups ?? [])]);
  const ownsRepositorySettings = access.project?.members.some(
    (member) => member.role === "owner" && principals.has(member.principalId)
  );
  if (!ownsRepositorySettings) {
    throw new CodeServiceError("only repository owners can change repository settings", { status: 403 });
  }
}

async function validateCodeRequiredReviewers(
  settings: CodeRepositorySettings,
  auth: PlatformAuthService | undefined,
  actor: Parameters<PlatformAuthService["resolveProjectPrincipal"]>[1],
  members: Array<{ principalId: string; role: "owner" | "member" | "viewer" }> | undefined
): Promise<void> {
  const requiredReviewers = settings.protectedBranches.flatMap((rule) => [
    ...(rule.requiredReviewers ?? []),
    ...(rule.advancedApprovalPolicy?.rules.flatMap((approvalRule) => approvalRule.requiredReviewers) ?? [])
  ]);
  if (!requiredReviewers.length) return;
  if (!auth) throw new CodeServiceError("required reviewer identity directory is unavailable", { status: 503 });
  if (!members) throw new CodeServiceError("required reviewer project membership is unavailable", { status: 503 });
  const writableMembers = new Set(
    members.filter((member) => member.role !== "viewer").map((member) => member.principalId)
  );
  for (const requirement of requiredReviewers) {
    const principal = await auth.resolveProjectPrincipal(requirement.principalId, actor);
    if (principal.status !== "active") {
      throw new CodeServiceError(`required reviewer is disabled: ${requirement.principalId}`, { status: 409 });
    }
    if (principal.principalType !== requirement.principalType) {
      throw new CodeServiceError(`required reviewer type does not match: ${requirement.principalId}`, { status: 409 });
    }
    if (!writableMembers.has(principal.principalId)) {
      throw new CodeServiceError(
        `required reviewer does not have write access to this project: ${requirement.principalId}`,
        { status: 409 }
      );
    }
  }
}
