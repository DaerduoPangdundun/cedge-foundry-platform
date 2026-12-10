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
import type { PlatformCodeService } from "../../core/runtime/platform_runtime_services.js";
import { CodeServiceError } from "../../code/core/domain.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";
import { routeCodeActor } from "../access/route_code_project_access.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {codeBuildRouteReadAuthority,codeBuildRouteSourceAuthority} from "../capabilities/code_build_source_access.js";
import {
  codeProposalCommentRequestBodySchema,
  codeProposalCreateRequestBodySchema,
  codeProposalMergeRequestBodySchema,
  codeProposalReviewRequestBodySchema
} from "./code_request_schemas.js";

type CodeProposalCreateRouteRequest = Omit<CodeProposalCreateRequest, "projectContext"> & { projectContext?: unknown };

export interface CodeProposalRouteContext {
  auth?:PlatformAuthService;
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
  const readProposal=async(repoId:string,id:string)=>{if(!context.builds.readProposal)throw new CodeServiceError("Native Code validation read owner is unavailable",{status:503});return context.builds.readProposal(repoId,id,await codeBuildRouteReadAuthority(request,url,context.auth));};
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
      await readProposal(repoId,proposalId);
      const result = await context.builds.commentOnProposal(repoId, proposalId, {
        ...body,
        actor: routeCodeActor(access)
      });
      await readProposal(repoId,proposalId);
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
      await readProposal(repoId,proposalId);
      const result = await context.builds.reviewProposal(repoId, proposalId, {
        ...body,
        actor: routeCodeActor(access),
        actorGroups: access.actorGroups ?? []
      });
      await readProposal(repoId,proposalId);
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
        readProposal(repoId, proposalId)
      ]);
      const settings: CodeRepositorySettings = repo.settings ?? {
        defaultBranch: repo.branch,
        mergeModes: ["squash", "merge", "fast-forward"],
        protectedBranches: []
      };
      const mode = body.mode ?? settings.mergeModes[0];
      context.builds.assertProposalMergeAllowed(proposal, settings, mode);
      const sourceCommitHash = proposal.sourceCommitHash;
      const targetCommitHash = proposal.targetCommitHash;
      if (!sourceCommitHash || !targetCommitHash) {
        throw new CodeServiceError("pull request does not pin immutable branch commits", { status: 409 });
      }
      const currentComparison = await context.provider.compareBranches(
        repoId,
        proposal.targetBranch,
        proposal.branch
      );
      if (
        currentComparison.headCommitHash !== sourceCommitHash
        || currentComparison.baseCommitHash !== targetCommitHash
      ) {
        throw new CodeServiceError(
          "pull request source or target changed after review; refresh the proposal and review the new commits",
          { status: 409 }
        );
      }
      const validationBuildId = proposal.validationBuildId;
      const validationSourceDigest = proposal.validationSourceDigest;
      if (!validationBuildId || !validationSourceDigest) {
        throw new CodeServiceError("pull request does not contain commit-bound validation evidence", { status: 409 });
      }
      const [sourceSnapshot, validationBuild] = await Promise.all([
        context.provider.getCommittedBranchSnapshot(repoId, proposal.branch, sourceCommitHash),
        context.builds.getBuild(validationBuildId)
      ]);
      if (
        sourceSnapshot.sourceDigest !== validationSourceDigest
        || validationBuild.repoId !== repoId
        || validationBuild.branch !== proposal.branch
        || validationBuild.sourceCommitHash !== sourceCommitHash
        || validationBuild.status !== "succeeded"
        || validationBuild.artifact?.sourceDigest !== validationSourceDigest
      ) {
        throw new CodeServiceError("pull request validation evidence does not match its reviewed source commit", { status: 409 });
      }
      const actor = routeCodeActor(access);
      const merge = await context.provider.mergeBranch(repoId, {
        source: proposal.branch,
        target: proposal.targetBranch,
        proposalAuthorization: {
          proposalId: proposal.proposalId,
          source: proposal.branch,
          target: proposal.targetBranch,
          sourceCommitHash,
          targetCommitHash
        },
        message: body.message || `${mode} proposal ${proposal.title}`,
        actor
      });
      const result: CodeProposalMergeResponse = await context.builds.completeProposalMerge(
        repoId,
        proposalId,
        { ...body, mode, actor },
        merge
      );
      await readProposal(repoId,proposalId);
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
    const actor = routeCodeActor(access);
    if (!actor) throw new CodeServiceError("authenticated actor is required to create a pull request", { status: 401 });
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
    const sourceCommitHash = branchComparison.headCommitHash;
    if (!sourceCommitHash) {
      throw new CodeServiceError("pull request source branch has no immutable commit", { status: 409 });
    }
    const sourceSnapshot = await context.provider.getCommittedBranchSnapshot(
      proposalRoute.repoId!,
      sourceBranch,
      sourceCommitHash
    );
    const validation = await context.builds.createValidationBuild(
      proposalRoute.repoId!,
      actor,
      sourceSnapshot,
      await codeBuildRouteSourceAuthority(request,url,context.auth,repository)
    );
    const proposalRequest: CodeProposalCreateRequest = {
      ...body,
      actor,
      projectContext: proposalProjectContext,
      sourceBranch,
      targetBranch
    };
    const result: CodeProposalResponse = await context.builds.createProposal(
      proposalRoute.repoId!,
      proposalRequest,
      branchComparison,
      validation.build,
      await codeBuildRouteSourceAuthority(request,url,context.auth,repository)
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
      proposal: await readProposal(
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
    if(!context.builds.readProposals)throw new CodeServiceError("Native Code validation read owner is unavailable",{status:503});
    const result:CodeProposalsResponse={proposals:await context.builds.readProposals(proposalRoute.repoId!,limit,await codeBuildRouteReadAuthority(request,url,context.auth))};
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
  const displayName = name || projectId;
  const pathSegments = Array.isArray(record.pathSegments)
    ? record.pathSegments.filter((segment): segment is string => typeof segment === "string" && segment.length > 0)
    : [displayName];
  return {
    projectId,
    name: displayName,
    location: typeof record.location === "string" && record.location
      ? record.location
      : `/${displayName}`,
    pathSegments
  };
}
