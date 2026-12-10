import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  WriteDecisionReviewRequest,
  WriteDecisionReviewResponse,
  WriteExecutionRequest,
  WriteExecutionResponse,
  WriteOutcomeEvidenceSourceCatalogResponse,
  WriteOutcomeObservationRequest,
  WriteOutcomeObservationResponse,
  WriteProposalRecord,
  WriteShadowExecutionRequest,
  WriteShadowExecutionResponse
} from "#shared/actions";
import type {
  PlatformObjectSetPrincipal,
  PlatformObjectService,
  PlatformProjectService,
  PlatformWriteExecutionService,
  PlatformWriteProposalService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { z } from "zod";
import { listPlatformOutcomeEvidenceSources } from "../../actions/evidence/outcome_evidence_catalog.js";
import {sendGovernedWriteJson as sendJson} from "./governed_write_public_json.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../../http/route_helpers.js";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestTextSchema
} from "../../http/request_schema.js";
import { routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import { requireRouteUser } from "../route_auth.js";
import {
  governedWriteProjectScope,
  requireGovernedActionExecutionAccess
} from "./governed_write_route_common.js";
import { currentGovernedWriteExecutionPrincipal } from "./governed_write_outbox_routes.js";

export interface GovernedWriteOutcomeRouteContext {
  proposals: PlatformWriteProposalService;
  executions: PlatformWriteExecutionService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
}

type GovernedWriteOutcomeScope = Awaited<ReturnType<typeof governedWriteProjectScope>>;

const writeShadowExecutionRequestSchema: z.ZodType<WriteShadowExecutionRequest> = requestStrictObject({
  rationale: requestTextSchema.optional()
});

const writeOutcomeObservationRequestSchema: z.ZodType<WriteOutcomeObservationRequest> = requestStrictObject({
  observedAt: requestIsoTimestampSchema,
  measurementBasis: requestRequiredTextSchema,
  source: requestStrictObject({
    kind: z.enum(["ontology_object_version", "dataset_release", "external_record"]),
    sourceId: requestIdSchema,
    sourceVersion: requestRequiredTextSchema,
    evidenceDigest: z.string().trim().regex(/^(?:sha256:)?[a-f0-9]{64}$/i),
    verification: z.enum(["signer_attested", "request_platform_verification"])
  }),
  metrics: z.array(requestStrictObject({
    metricId: requestIdSchema,
    semantics: requestRequiredTextSchema,
    value: z.union([requestFiniteNumberSchema, z.string().max(4_096), z.boolean()]),
    unit: requestTextSchema.optional()
  })).min(1).max(10_000),
  supersedesObservationId: requestIdSchema.optional()
});

const writeDecisionReviewRequestSchema: z.ZodType<WriteDecisionReviewRequest> = requestStrictObject({
  observationIds: z.array(requestIdSchema).min(1).max(10_000),
  assessment: z.enum(["confirmed", "partially_confirmed", "not_confirmed", "inconclusive"]),
  findings: z.array(requestRequiredTextSchema).max(10_000),
  rationale: requestRequiredTextSchema
});

const writeExecutionRequestSchema: z.ZodType<WriteExecutionRequest> = requestStrictObject({
  approvalSecret: z.string().min(1).max(32_768).optional(),
  attestation: z.literal("execute_as_current_principal").optional(),
  confirmRealWrite: z.boolean().optional()
});

export interface GovernedWriteOutcomeRouteDependencies {
  proposalWithApprovalAuthority(
    request: IncomingMessage,
    url: URL,
    scope: GovernedWriteOutcomeScope,
    principal: PlatformObjectSetPrincipal,
    proposal: WriteProposalRecord
  ): Promise<WriteProposalRecord>;
  requireProposalActionResourceAccess(
    request: IncomingMessage,
    url: URL,
    scope: GovernedWriteOutcomeScope,
    principal: PlatformObjectSetPrincipal,
    proposal: WriteProposalRecord
  ): Promise<void>;
  requireDecisionReviewer(proposal: WriteProposalRecord, principal: PlatformObjectSetPrincipal): void;
}

export async function handleGovernedWriteOutcomeRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: GovernedWriteOutcomeRouteContext,
  dependencies: GovernedWriteOutcomeRouteDependencies
): Promise<boolean> {
  const shadowExecuteRoute = matchRoutePath(url, "/api/proposals/:proposalId/shadow-execute");
  const outcomeEvidenceSourcesRoute = matchRoutePath(url, "/api/proposals/:proposalId/outcome-evidence-sources");
  const outcomeObservationRoute = matchRoutePath(url, "/api/proposals/:proposalId/outcome-observations");
  const decisionReviewRoute = matchRoutePath(url, "/api/proposals/:proposalId/decision-reviews");
  const executeRoute = matchRoutePath(url, "/api/proposals/:proposalId/execute");
  if (!shadowExecuteRoute && !outcomeEvidenceSourcesRoute && !outcomeObservationRoute && !decisionReviewRoute && !executeRoute) {
    return false;
  }

  const proposalId = shadowExecuteRoute?.proposalId
    ?? outcomeEvidenceSourcesRoute?.proposalId
    ?? outcomeObservationRoute?.proposalId
    ?? decisionReviewRoute?.proposalId
    ?? executeRoute?.proposalId
    ?? "";

  try {
    if (request.method === "POST" && shadowExecuteRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await context.proposals.get(proposalId, scope);
      await dependencies.requireProposalActionResourceAccess(request, url, scope, principal, proposal);
      await requireGovernedActionExecutionAccess({
        projectId: scope.projectId ?? proposal.projectId,
        actionTypeId: proposal.actionTypeId ?? proposal.operation,
        principal,
        persistence: context.persistence,
        tenant: scope
      });
      if (!context.proposals.shadowExecute) {
        throw new HttpRouteError("shadow execution is not available", 501);
      }
      const body = await readJsonBodyWithSchema(request, writeShadowExecutionRequestSchema);
      const responseBody: WriteShadowExecutionResponse = await context.proposals.shadowExecute(proposalId, body, scope);
      sendJson(response, responseBody);
      return true;
    }

    if (request.method === "GET" && outcomeEvidenceSourcesRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "read");
      const proposal = await context.proposals.get(proposalId, scope);
      const sourceKind = url.searchParams.get("kind") ?? "ontology_object_version";
      if (sourceKind !== "ontology_object_version" && sourceKind !== "dataset_release") {
        throw new HttpRouteError("outcome evidence source kind must be ontology_object_version or dataset_release", 400);
      }
      const query = (url.searchParams.get("query") ?? "").trim();
      if (query.length > 200) throw new HttpRouteError("outcome evidence source query is too long", 400);
      const body: WriteOutcomeEvidenceSourceCatalogResponse = await listPlatformOutcomeEvidenceSources({
        objects: context.objects,
        projects: context.projects
      }, {
        proposal,
        sourceKind,
        ...(query ? { query } : {}),
        limit: readPositiveIntegerQueryParam(url, "limit", 20),
        scope
      });
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && outcomeObservationRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await context.proposals.get(proposalId, scope);
      await dependencies.requireProposalActionResourceAccess(request, url, scope, principal, proposal);
      await requireGovernedActionExecutionAccess({
        projectId: scope.projectId ?? proposal.projectId,
        actionTypeId: proposal.actionTypeId ?? proposal.operation,
        principal,
        persistence: context.persistence,
        tenant: scope
      });
      if (!context.proposals.observeOutcome) throw new HttpRouteError("outcome observation is not available", 501);
      const body = await readJsonBodyWithSchema(request, writeOutcomeObservationRequestSchema);
      const responseBody: WriteOutcomeObservationResponse = await context.proposals.observeOutcome(proposalId, body, scope);
      sendJson(response, responseBody);
      return true;
    }

    if (request.method === "POST" && decisionReviewRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await dependencies.proposalWithApprovalAuthority(
        request,
        url,
        scope,
        principal,
        await context.proposals.get(proposalId, scope)
      );
      dependencies.requireDecisionReviewer(proposal, principal);
      if (!context.proposals.reviewDecision) throw new HttpRouteError("decision review is not available", 501);
      const body = await readJsonBodyWithSchema(request, writeDecisionReviewRequestSchema);
      const responseBody: WriteDecisionReviewResponse = await context.proposals.reviewDecision(proposalId, body, scope);
      sendJson(response, responseBody);
      return true;
    }

    if (request.method === "POST" && executeRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await context.proposals.get(proposalId, scope);
      await dependencies.requireProposalActionResourceAccess(request, url, scope, principal, proposal);
      await requireGovernedActionExecutionAccess({
        projectId: scope.projectId ?? proposal.projectId,
        actionTypeId: proposal.actionTypeId ?? proposal.operation,
        principal,
        persistence: context.persistence,
        tenant: scope
      });
      const body = await readJsonBodyWithSchema(request, writeExecutionRequestSchema);
      const executionPrincipal = proposal.executorBinding?.name === "logic_function"
        ? await currentFunctionActionRequester(context, proposal, scope)
        : principal;
      const responseBody: WriteExecutionResponse = await context.executions.execute(proposalId, body, scope, {
        currentPrincipal: executionPrincipal,
        ...(context.auth?.resolveObjectSecurityPrincipal ? {
          resolvePrincipal: (principalId, executionScope) =>
            currentGovernedWriteExecutionPrincipal(context, principalId, executionScope)
        } : {})
      });
      sendJson(response, responseBody);
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }

  return false;
}

async function currentFunctionActionRequester(
  context: GovernedWriteOutcomeRouteContext,
  proposal: WriteProposalRecord,
  scope: GovernedWriteOutcomeScope
): Promise<PlatformObjectSetPrincipal> {
  if (!context.auth?.resolveObjectSecurityPrincipal) {
    throw new HttpRouteError("Function-backed Action requester authorization is unavailable", 503);
  }
  const requestedBy = proposal.requestedBy?.trim();
  if (!requestedBy) {
    throw new HttpRouteError("Function-backed Action requester identity is unavailable", 403);
  }
  const principal = await currentGovernedWriteExecutionPrincipal(context, requestedBy, {
    projectId: proposal.projectId ?? scope.projectId,
    resourceId: proposal.resourceId ?? scope.resourceId,
    resourceType: proposal.resourceType ?? scope.resourceType,
    organizationId: proposal.organizationId ?? scope.organizationId,
    spaceId: proposal.spaceId ?? scope.spaceId
  });
  if (!principal) {
    throw new HttpRouteError("Function-backed Action requester is no longer available", 403);
  }
  return principal;
}
