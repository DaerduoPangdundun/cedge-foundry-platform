import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  CodeProjectContext,
  CodeProposalCommentRequest,
  CodeProposalCreateRequest,
  CodeProposalMergeRequest,
  CodeProposalMergeResponse,
  CodeProposalResponse,
  CodeProposalReviewRequest,
  CodeProposalsResponse,
  CodeRepositorySettings
} from "#shared/code";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import { CodeServiceError } from "../code/core/domain.js";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../http/route_helpers.js";
import type { RouteProjectAccessResult } from "./route_project_access.js";
import { routeCodeActor } from "./route_code_project_access.js";
import {
  codeProposalCommentRequestBodySchema,
  codeProposalCreateRequestBodySchema,
  codeProposalMergeRequestBodySchema,
  codeProposalReviewRequestBodySchema
} from "./code_request_schemas.js";

type CodeProposalCreateRouteRequest = Omit<CodeProposalCreateRequest, "projectContext"> & { projectContext?: unknown };

export interface CodeProposalRouteContext {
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

export async function handleCodeProposalRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: CodeProposalRouteContext
): Promise<boolean> {
  const proposalActionRoute = matchRoutePath(
    url,
    "/api/code/repos/:repoId/proposals/:proposalId/:proposalAction"
  );
  if (proposalActionRoute) {
    const repoId = proposalActionRoute.repoId!;
    const proposalId = proposalActionRoute.proposalId!;
    const proposalAction = proposalActionRoute.proposalAction!;
    if (request.method === "POST" && proposalAction === "comments") {
      const body = await readJsonBodyWithSchema(request, codeProposalCommentRequestBodySchema) as CodeProposalCommentRequest;
      const access = await context.requireRepositoryProjectAccess(
        request,
        repoId,
        context.projectContext,
        "write"
      );
      const result = await context.builds.commentOnProposal(repoId, proposalId, {
        ...body,
        actor: routeCodeActor(access)
      });
      sendJson(response, result, 201);
      return true;
    }
    if (request.method === "POST" && proposalAction === "reviews") {
      const body = await readJsonBodyWithSchema(request, codeProposalReviewRequestBodySchema) as CodeProposalReviewRequest;
      const access = await context.requireRepositoryProjectAccess(
        request,
        repoId,
        context.projectContext,
        "write"
      );
      const result = await context.builds.reviewProposal(repoId, proposalId, {
        ...body,
        actor: routeCodeActor(access),
        actorGroups: access.actorGroups ?? []
      });
      sendJson(response, result, 201);
      return true;
    }
    if (request.method === "POST" && proposalAction === "merge") {
      const body = await readJsonBodyWithSchema(request, codeProposalMergeRequestBodySchema) as CodeProposalMergeRequest;
      const access = await context.requireRepositoryProjectAccess(
        request,
        repoId,
        context.projectContext,
        "write"
      );
      const [repo, proposal] = await Promise.all([
        context.provider.getRepository(repoId, context.projectContext),
        context.builds.getProposal(repoId, proposalId)
      ]);
      const settings: CodeRepositorySettings = repo.settings ?? {
        defaultBranch: repo.branch,
        mergeModes: ["squash", "merge", "fast-forward"],
        protectedBranches: []
      };
      const mode = body.mode ?? settings.mergeModes[0];
      context.builds.assertProposalMergeAllowed(proposal, settings, mode);
      const actor = routeCodeActor(access);
      const merge = await context.provider.mergeBranch(repoId, {
        source: proposal.branch,
        target: proposal.targetBranch,
        proposalId: proposal.proposalId,
        message: body.message || `${mode} proposal ${proposal.title}`,
        actor
      });
      const result: CodeProposalMergeResponse = await context.builds.completeProposalMerge(
        repoId,
        proposalId,
        { ...body, mode, actor },
        merge
      );
      sendJson(response, result);
      return true;
    }
    return false;
  }

  const proposalRoute = matchRoutePath(url, "/api/code/repos/:repoId/proposals");
  if (request.method === "POST" && proposalRoute) {
    const body = await readJsonBodyWithSchema(request, codeProposalCreateRequestBodySchema) as CodeProposalCreateRouteRequest;
    const proposalProjectContext = context.projectContext ?? projectContextFromBody(body.projectContext);
    const access = await context.requireRepositoryProjectAccess(
      request,
      proposalRoute.repoId!,
      proposalProjectContext,
      "write"
    );
    const [repository, branches] = await Promise.all([
      context.provider.getRepository(proposalRoute.repoId!, proposalProjectContext),
      context.provider.listBranches(proposalRoute.repoId!, proposalProjectContext)
    ]);
    const sourceBranch = body.sourceBranch?.trim() || repository.branch;
    const targetBranch = body.targetBranch?.trim() || repository.settings?.defaultBranch || "master";
    const branchNames = new Set(branches.map((branch) => branch.name));
    if (!branchNames.has(sourceBranch)) {
      throw new CodeServiceError(`pull request source branch not found: ${sourceBranch}`, { status: 404 });
    }
    if (!branchNames.has(targetBranch)) {
      throw new CodeServiceError(`pull request target branch not found: ${targetBranch}`, { status: 404 });
    }
    const branchComparison = await context.provider.compareBranches(
      proposalRoute.repoId!,
      targetBranch,
      sourceBranch
    );
    if (branchComparison.files.length === 0) {
      throw new CodeServiceError("pull request has no changes to propose", { status: 409 });
    }
    const proposalRequest: CodeProposalCreateRequest = {
      ...body,
      actor: routeCodeActor(access),
      projectContext: proposalProjectContext,
      sourceBranch,
      targetBranch
    };
    const result: CodeProposalResponse = await context.builds.createProposal(
      proposalRoute.repoId!,
      proposalRequest,
      branchComparison
    );
    sendJson(response, result, 201);
    return true;
  }

  const proposalDetailRoute = matchRoutePath(url, "/api/code/repos/:repoId/proposals/:proposalId");
  if (request.method === "GET" && proposalDetailRoute) {
    await context.requireRepositoryProjectAccess(
      request,
      proposalDetailRoute.repoId!,
      context.projectContext,
      "read"
    );
    const result: CodeProposalResponse = {
      proposal: await context.builds.getProposal(
        proposalDetailRoute.repoId!,
        proposalDetailRoute.proposalId!
      )
    };
    sendJson(response, result);
    return true;
  }

  if (request.method === "GET" && proposalRoute) {
    await context.requireRepositoryProjectAccess(
      request,
      proposalRoute.repoId!,
      context.projectContext,
      "read"
    );
    const limit = readPositiveIntegerQueryParam(url, "limit", 100);
    const result: CodeProposalsResponse = {
      proposals: await context.builds.listProposals(proposalRoute.repoId!, limit)
    };
    sendJson(response, result);
    return true;
  }

  return false;
}

function projectContextFromBody(value: unknown): CodeProjectContext | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const projectId = typeof record.projectId === "string" ? record.projectId : "";
  const name = typeof record.name === "string" ? record.name : "";
  if (!projectId) return undefined;
  const portfolio = typeof record.portfolio === "string" && record.portfolio
    ? record.portfolio
    : "Runtime Workspace";
  const displayName = name || projectId;
  const pathSegments = Array.isArray(record.pathSegments)
    ? record.pathSegments.filter((segment): segment is string => typeof segment === "string" && segment.length > 0)
    : [portfolio, displayName];
  return {
    projectId,
    name: displayName,
    portfolio,
    location: typeof record.location === "string" && record.location
      ? record.location
      : `/${portfolio}/${displayName}`,
    pathSegments
  };
}
