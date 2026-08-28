import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ActionTypeDefinition,
  WriteDryRunResponse,
  WriteProposalApprovalRequest,
  WriteProposalApprovalQueueResponse,
  WriteProposalApprovalReadinessResponse,
  WriteProposalDetailResponse,
  WriteProposalListResponse,
  WriteProposalLifecycleReadinessResponse,
  WriteProposalRejectRequest,
  WriteProposalWithdrawRequest,
  WriteProposalRequest,
  WriteProposalResponse,
  WriteProposalRecord,
  WriteProposalTransitionResponse,
  WriteProposalWithdrawalReadinessResponse
} from "#shared/actions";
import { SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID } from "#shared/simulation";
import { prepareGovernedWriteProposalRequest } from "../actions/proposals/write_proposal_request_service.js";
import { prepareActionInlineEditBatch } from "../actions/execution/action_inline_edit_service.js";
import { prepareActionFunctionBatch } from "../actions/execution/action_function_batch_service.js";
import {
  actionRequestWithAuthoritativeBranch,
  type PlatformActionBranchService
} from "../actions/branching/action_branch_service.js";
import type { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import {
  governedProposalApprovalQueue,
  governedProposalApprovalReadiness,
  governedProposalParticipantPlan
} from "../actions/proposals/write_proposal_approval_readiness.js";
import { actionTypeForScopeWithOverlays } from "../actions/registry/service.js";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import { requestFiniteNumberSchema, requestIdSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type {
  PlatformActionService,
  PlatformControlPanelService,
  PlatformFoundryConfigService,
  PlatformIdentityService,
  PlatformObjectSetPrincipal,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformSimulationService,
  PlatformWriteDryRunService,
  PlatformWriteExecutionService,
  PlatformWriteProposalService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import type { SimulationWorkerFleetCapacityHandoffService } from "../platform/simulation/simulation_worker_fleet_capacity_handoff_service.js";
import type { SimulationProjectContext } from "../core/runtime/platform_runtime_object_services.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import {
  routeObjectSetAccessRequest,
  routeObjectSetPrincipal
} from "./route_object_set_principal.js";
import { requireRouteUser } from "./route_auth.js";
import {
  rejectApplicationTokenForUnsupportedRoute,
  requestHasApplicationToken,
  requireApplicationRestriction
} from "./application_restrictions.js";
import { handleGovernedWriteOutboxRoutes } from "./governed_write_outbox_routes.js";
import { handleGovernedWriteOutcomeRoutes } from "./governed_write_outcome_routes.js";
import { mapGovernedApprovalQueue } from "./governed_write_approval_queue.js";
import {
  governedActionExecutionAccess,
  governedWriteProjectScope,
  requireGovernedActionOntologyResourceViewAccess,
  requireGovernedActionExecutionAccess,
  type GovernedActionExecutionAccessReadiness
} from "./governed_write_route_common.js";

interface GovernedWriteRouteContext {
  proposals: PlatformWriteProposalService;
  dryRuns: PlatformWriteDryRunService;
  executions: PlatformWriteExecutionService;
  actions?: PlatformActionService;
  controlPanel?: PlatformControlPanelService;
  objects?: PlatformObjectService;
  ontology?: PlatformOntologyService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  developerApplications?: DeveloperApplicationService;
  simulation?: PlatformSimulationService;
  foundryConfig?: PlatformFoundryConfigService;
  workerFleetCapacityHandoffs?: SimulationWorkerFleetCapacityHandoffService;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  actionBranches?: PlatformActionBranchService;
}

function governedObjectContract<T>(): z.ZodType<T> {
  return z.custom<T>((value) => Boolean(value && typeof value === "object" && !Array.isArray(value)), "expected an object");
}

const governedWriteParametersSchema = z.object({
  documentNumber: requestRequiredTextSchema.optional(),
  documentId: requestIdSchema.optional(),
  propertyName: z.enum(["Title", "Comments", "Description"]).optional(),
  value: z.string().max(1_048_576).optional(),
  name: requestRequiredTextSchema.optional(),
  title: requestRequiredTextSchema.optional(),
  comments: requestRequiredTextSchema.optional(),
  description: requestRequiredTextSchema.optional(),
  contextId: requestIdSchema.optional(),
  folderId: requestIdSchema.optional(),
  partNumber: requestRequiredTextSchema.optional(),
  partId: requestIdSchema.optional(),
  parentNumber: requestRequiredTextSchema.optional(),
  childNumber: requestRequiredTextSchema.optional(),
  quantity: requestFiniteNumberSchema.optional(),
  unit: requestRequiredTextSchema.max(160).optional(),
  traceCode: requestRequiredTextSchema.optional(),
  bomAction: z.enum(["add_use", "remove_use", "update_quantity"]).optional(),
  filePath: requestRequiredTextSchema.max(4_096).optional(),
  mimeType: requestRequiredTextSchema.max(255).optional()
}).catchall(z.json());
const writeProposalRequestSchema = requestStrictObject({
  question: requestRequiredTextSchema,
  actionTypeId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  requestedBy: requestIdSchema.optional(),
  operation: z.enum(["create_document", "update_document", "delete_document", "create_part", "delete_part", "update_bom", "import_content", "create_capa", "unknown"]).optional(),
  target: requestRequiredTextSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  executionTarget: governedObjectContract<NonNullable<WriteProposalRequest["executionTarget"]>>().optional(),
  targetValidation: governedObjectContract<NonNullable<WriteProposalRequest["targetValidation"]>>().optional(),
  interfaceResolutions: z.array(governedObjectContract<NonNullable<WriteProposalRequest["interfaceResolutions"]>[number]>()).max(1_000).optional(),
  rationale: requestRequiredTextSchema.optional(),
  simulationEvidence: governedObjectContract<NonNullable<WriteProposalRequest["simulationEvidence"]>>().optional(),
  branchName: requestIdSchema.optional(),
  branchContext: governedObjectContract<NonNullable<WriteProposalRequest["branchContext"]>>().optional(),
  inlineEditBatch: governedObjectContract<NonNullable<WriteProposalRequest["inlineEditBatch"]>>().optional(),
  functionBatch: governedObjectContract<NonNullable<WriteProposalRequest["functionBatch"]>>().optional(),
  persist: z.boolean().optional(),
  parameters: governedWriteParametersSchema.optional()
}) satisfies z.ZodType<WriteProposalRequest>;
const writeProposalApprovalRequestSchema = requestStrictObject({
  approvalSecret: z.string().min(1).max(4_096).optional(),
  attestation: z.literal("decide_as_current_principal"),
  comment: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<WriteProposalApprovalRequest>;
const writeProposalRejectRequestSchema = requestStrictObject({
  attestation: z.literal("decide_as_current_principal"),
  reason: requestRequiredTextSchema
}) satisfies z.ZodType<WriteProposalRejectRequest>;
const writeProposalWithdrawRequestSchema = requestStrictObject({
  attestation: z.literal("withdraw_as_current_principal").optional(),
  reason: requestRequiredTextSchema
}) satisfies z.ZodType<WriteProposalWithdrawRequest>;

export async function handleGovernedWriteRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: GovernedWriteRouteContext
): Promise<boolean> {
  const { proposals, dryRuns, executions } = context;
  const proposalCollectionRoute = url.pathname === "/api/proposals"
    || url.pathname === "/api/actions/proposals";

  if (requestHasApplicationToken(request) && !(request.method === "POST" && proposalCollectionRoute)) {
    rejectApplicationTokenForUnsupportedRoute(request, "application token can only create governed Action proposals");
  }

  if (await handleGovernedWriteOutboxRoutes(request, response, url, context, {
    requireProposalActionResourceAccess: (routeRequest, routeUrl, scope, principal, proposal) =>
      requireGovernedProposalActionResourceAccess(routeRequest, routeUrl, context, scope, principal, proposal)
  })) return true;

  if (await handleGovernedWriteOutcomeRoutes(request, response, url, context, {
    proposalWithApprovalAuthority: (routeRequest, routeUrl, scope, principal, proposal) =>
      governedProposalWithApprovalAuthority(routeRequest, routeUrl, context, scope, principal, proposal),
    requireProposalActionResourceAccess: (routeRequest, routeUrl, scope, principal, proposal) =>
      requireGovernedProposalActionResourceAccess(routeRequest, routeUrl, context, scope, principal, proposal),
    requireDecisionReviewer: requireGovernedDecisionReviewer
  })) return true;

  if (request.method === "GET" && url.pathname === "/api/proposals/approval-queue") {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const limit = readPositiveIntegerQueryParam(url, "limit", 100);
    const listed = await proposals.list(limit, scope);
    const governed = await mapGovernedApprovalQueue(listed, (proposal) =>
      governedProposalWithApprovalAuthority(
        request,
        url,
        context,
        scope,
        principal,
        proposal
      ));
    const body: WriteProposalApprovalQueueResponse = governedProposalApprovalQueue(
      governed,
      principal,
      scope.projectId
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && proposalCollectionRoute) {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: WriteProposalListResponse = { proposals: await proposals.list(limit, scope) };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && proposalCollectionRoute) {
    try {
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const body = await readJsonBodyWithSchema(request, writeProposalRequestSchema);
      const applicationActionTypeId = body.actionTypeId ?? body.operation;
      if (!applicationActionTypeId && requestHasApplicationToken(request)) {
        rejectApplicationTokenForUnsupportedRoute(request, "application token proposals require an explicit actionTypeId");
      }
      await requireApplicationRestriction(request, {
        operation: "actions.propose",
        projectId: scope.projectId ?? body.projectId,
        ...(applicationActionTypeId ? { resources: [{ kind: "action_type", id: applicationActionTypeId }] } : {})
      }, context);
      const principal = await routeObjectSetPrincipal(request, url, context);
      const objectSetAccess = await routeObjectSetAccessRequest(request, url, "use", context, principal);
      const resolvedActionType = applicationActionTypeId && context.actions
        ? context.foundryConfig
          ? await actionTypeForScopeWithOverlays({
              actions: context.actions,
              foundryConfig: context.foundryConfig
            }, applicationActionTypeId, scope, objectSetAccess) ?? undefined
          : context.actions.get(applicationActionTypeId)
        : undefined;
      if (applicationActionTypeId && context.actions && !resolvedActionType) {
        throw new HttpRouteError(`action type not installed in requested project scope: ${applicationActionTypeId}`, 404);
      }
      if (resolvedActionType) {
        await requireGovernedActionOntologyResourceViewAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: {
            ...scope,
            projectId: scope.projectId ?? body.projectId
          },
          actionType: resolvedActionType,
          interfaceResolutions: body.interfaceResolutions
        });
      }
      await requireGovernedActionExecutionAccess({
        projectId: scope.projectId ?? body.projectId,
        actionTypeId: body.actionTypeId ?? body.operation,
        principal,
        persistence: context.persistence,
        tenant: scope
      });
      const scopedBody: WriteProposalRequest = {
        ...body,
        ...scope
      };
      const branchPrepared = resolvedActionType
        ? await actionRequestWithAuthoritativeBranch(scopedBody, resolvedActionType, context.actionBranches)
        : { ok: true as const, request: scopedBody };
      if (!branchPrepared.ok) {
        sendJson(response, { error: branchPrepared.error }, branchPrepared.status);
        return true;
      }
      const preparationContext = {
        actions: context.actions,
        objects: context.objects,
        principal,
        simulation: context.simulation,
        simulationScope: governedWriteSimulationEvidenceScope(scope),
        access: objectSetAccess,
        actionType: resolvedActionType,
        attachments: context.attachments,
        media: context.media,
        ontology: context.ontology
      };
      const prepared = branchPrepared.request.inlineEditBatch && resolvedActionType
        ? await prepareActionInlineEditBatch(branchPrepared.request, resolvedActionType, preparationContext)
        : branchPrepared.request.functionBatch && resolvedActionType
          ? await prepareActionFunctionBatch(branchPrepared.request, resolvedActionType, preparationContext)
          : await prepareGovernedWriteProposalRequest(branchPrepared.request, preparationContext);
      if (!prepared.ok) {
        sendJson(response, prepared.body, prepared.status);
        return true;
      }
      const responseBody: WriteProposalResponse = await proposals.create({
        ...prepared.request,
        ...scope
      }, resolvedActionType);
      if (prepared.attachmentIds?.length && context.attachments && resolvedActionType) {
        const organizationId = scope.organizationId ?? prepared.request.organizationId;
        const spaceId = scope.spaceId ?? prepared.request.spaceId;
        const projectId = scope.projectId ?? prepared.request.projectId ?? resolvedActionType.projectId;
        const principalId = principal.id;
        if (!organizationId || !spaceId || !projectId || !principalId) {
          throw new HttpRouteError("Action attachment proposal binding requires tenant, project, and principal scope", 500);
        }
        await context.attachments.bindToProposal(
          prepared.attachmentIds,
          responseBody.proposal.proposalId,
          {
            actionTypeId: resolvedActionType.id,
            projectId,
            organizationId,
            spaceId,
            principalId
          }
        );
      }
      if (prepared.mediaUploadIds?.length && context.media && resolvedActionType) {
        const organizationId = scope.organizationId ?? prepared.request.organizationId;
        const spaceId = scope.spaceId ?? prepared.request.spaceId;
        const projectId = scope.projectId ?? prepared.request.projectId ?? resolvedActionType.projectId;
        const principalId = principal.id;
        if (!organizationId || !spaceId || !projectId || !principalId) {
          throw new HttpRouteError("Action media proposal binding requires tenant, project, and principal scope", 500);
        }
        await context.media.bindToProposal(
          prepared.mediaUploadIds,
          responseBody.proposal.proposalId,
          {
            actionTypeId: resolvedActionType.id,
            projectId,
            organizationId,
            spaceId,
            principalId
          }
        );
      }
      sendJson(response, responseBody);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const proposalRoute = matchRoutePath(url, "/api/proposals/:proposalId");
  const approvalReadinessRoute = matchRoutePath(url, "/api/proposals/:proposalId/approval-readiness");
  const lifecycleReadinessRoute = matchRoutePath(url, "/api/proposals/:proposalId/lifecycle-readiness");
  const withdrawalReadinessRoute = matchRoutePath(url, "/api/proposals/:proposalId/withdrawal-readiness");
  const approveRoute = matchRoutePath(url, "/api/proposals/:proposalId/approve");
  const rejectRoute = matchRoutePath(url, "/api/proposals/:proposalId/reject");
  const withdrawRoute = matchRoutePath(url, "/api/proposals/:proposalId/withdraw");
  const dryRunRoute = matchRoutePath(url, "/api/proposals/:proposalId/dry-run");
  if (!proposalRoute && !approvalReadinessRoute && !lifecycleReadinessRoute && !withdrawalReadinessRoute && !approveRoute && !rejectRoute && !withdrawRoute && !dryRunRoute) {
    return false;
  }

  const proposalId = proposalRoute?.proposalId
    ?? approvalReadinessRoute?.proposalId
    ?? lifecycleReadinessRoute?.proposalId
    ?? withdrawalReadinessRoute?.proposalId
    ?? approveRoute?.proposalId
    ?? rejectRoute?.proposalId
    ?? withdrawRoute?.proposalId
    ?? dryRunRoute?.proposalId
    ?? "";
  try {
    if (request.method === "GET" && proposalRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "read");
      const body: WriteProposalDetailResponse = { proposal: await proposals.get(proposalId, scope) };
      sendJson(response, body);
      return true;
    }
    if (request.method === "GET" && approvalReadinessRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "read");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await governedProposalWithApprovalAuthority(
        request,
        url,
        context,
        scope,
        principal,
        await proposals.get(proposalId, scope)
      );
      const body: WriteProposalApprovalReadinessResponse = governedProposalApprovalReadiness(proposal, principal);
      sendJson(response, body);
      return true;
    }
    if (request.method === "GET" && lifecycleReadinessRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "read");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await governedProposalWithApprovalAuthority(
        request,
        url,
        context,
        scope,
        principal,
        await proposals.get(proposalId, scope)
      );
      const actionAccess = await governedActionExecutionAccess({
        projectId: scope.projectId ?? proposal.projectId,
        actionTypeId: proposal.actionTypeId ?? proposal.operation,
        principal,
        persistence: context.persistence,
        tenant: scope
      });
      const body = governedProposalLifecycleReadiness(proposal, principal, actionAccess);
      sendJson(response, body);
      return true;
    }
    if (request.method === "GET" && withdrawalReadinessRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await proposals.get(proposalId, scope);
      const body: WriteProposalWithdrawalReadinessResponse = governedProposalWithdrawalReadiness(proposal, principal);
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST" && approveRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await governedProposalWithApprovalAuthority(
        request,
        url,
        context,
        scope,
        principal,
        await proposals.get(proposalId, scope)
      );
      requireGovernedProposalReviewer(proposal, principal);
      const body = await readJsonBodyWithSchema(request, writeProposalApprovalRequestSchema);
      const capacityHandoffRequired = proposal.actionTypeId === SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID;
      if (capacityHandoffRequired && !context.workerFleetCapacityHandoffs) {
        throw new HttpRouteError("capacity Proposal approval handoff is not configured", 503);
      }
      const responseBody: WriteProposalTransitionResponse = await proposals.approve(proposalId, body, scope);
      if (capacityHandoffRequired) {
        await context.workerFleetCapacityHandoffs!.reconcileApproved({ proposalId, scope });
      }
      sendJson(response, responseBody);
      return true;
    }
    if (request.method === "POST" && rejectRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      const proposal = await governedProposalWithApprovalAuthority(
        request,
        url,
        context,
        scope,
        principal,
        await proposals.get(proposalId, scope)
      );
      requireGovernedProposalReviewer(proposal, principal);
      const body = await readJsonBodyWithSchema(request, writeProposalRejectRequestSchema);
      const responseBody: WriteProposalTransitionResponse = await proposals.reject(proposalId, body, scope);
      sendJson(response, responseBody);
      return true;
    }
    if (request.method === "POST" && withdrawRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const principal = await routeObjectSetPrincipal(request, url, context);
      if (!principal.id?.trim() || principal.source !== "verified_session") {
        throw new HttpRouteError("governed Proposal withdrawal requires the verified requester session", 403);
      }
      const proposal = await proposals.get(proposalId, scope);
      if (!proposal.requestedBy || normalizedAuthority(proposal.requestedBy) !== normalizedAuthority(principal.id)) {
        throw new HttpRouteError("only the verified Proposal requester can withdraw a pending Proposal", 403);
      }
      const body = await readJsonBodyWithSchema(request, writeProposalWithdrawRequestSchema);
      const responseBody: WriteProposalTransitionResponse = await proposals.withdraw(proposalId, body, scope);
      sendJson(response, responseBody);
      return true;
    }
    if (request.method === "POST" && dryRunRoute) {
      await requireRouteUser(request, context.auth);
      const scope = await governedWriteProjectScope(request, url, context, "write");
      const body: WriteDryRunResponse = await dryRuns.dryRun(proposalId, scope);
      sendJson(response, body);
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }

  return false;
}

export function governedProposalWithdrawalReadiness(
  proposal: WriteProposalRecord,
  principal: PlatformObjectSetPrincipal
): WriteProposalWithdrawalReadinessResponse {
  const principalId = principal.id?.trim();
  const verified = Boolean(principalId && principal.source === "verified_session");
  const requesterMatch = Boolean(
    verified
    && proposal.requestedBy
    && normalizedAuthority(principalId ?? "") === normalizedAuthority(proposal.requestedBy)
  );
  const checks: WriteProposalWithdrawalReadinessResponse["checks"] = [
    {
      id: "proposal_state",
      status: proposal.status === "draft" ? "ready" : "blocked",
      message: proposal.status === "draft" ? "Proposal is pending and can be withdrawn." : `Proposal state '${proposal.status}' cannot be withdrawn.`
    },
    {
      id: "verified_identity",
      status: verified ? "ready" : "blocked",
      message: verified ? "Withdrawal identity comes from the verified session." : "A verified session identity is required."
    },
    {
      id: "requester_identity",
      status: requesterMatch ? "ready" : "blocked",
      message: requesterMatch ? "The current principal is the verified Proposal requester." : "Only the verified Proposal requester can withdraw this Proposal."
    }
  ];
  return {
    ok: true,
    kind: "write_proposal_withdrawal_readiness",
    generatedAt: new Date().toISOString(),
    proposalId: proposal.proposalId,
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    status: proposal.status,
    principal: { ...(principalId ? { id: principalId } : {}), verified },
    ...(proposal.requestedBy ? { requestedBy: proposal.requestedBy } : {}),
    checks,
    canWithdraw: checks.every((check) => check.status === "ready")
  };
}

export function governedProposalLifecycleReadiness(
  proposal: WriteProposalRecord,
  principal: PlatformObjectSetPrincipal,
  actionAccess: GovernedActionExecutionAccessReadiness
): WriteProposalLifecycleReadinessResponse {
  const approval = governedProposalApprovalReadiness(proposal, principal);
  const principalId = principal.id?.trim();
  const verified = Boolean(principalId && principal.source === "verified_session");
  const terminal = ["rejected", "withdrawn", "failed"].includes(proposal.status);
  const participantIds = [
    proposal.requestedBy,
    proposal.approvedBy,
    proposal.shadowExecution?.recordedBy,
    ...(proposal.outcomeObservations ?? []).map((observation) => observation.recordedBy)
  ];
  const reviewerIndependent = Boolean(
    verified
    && !participantIds.some((participant) => participant && normalizedAuthority(participant) === normalizedAuthority(principalId ?? ""))
  );
  const approvalAuthorityReady = approval.checks
    .filter((check) => check.id === "approval_role" || check.id === "approval_group")
    .every((check) => check.status === "ready");
  const identityCheck = {
    id: "verified_identity",
    status: verified ? "ready" as const : "blocked" as const,
    message: verified ? "Lifecycle actor comes from the verified interactive session." : "A verified interactive session is required."
  };
  const actionAccessCheck = {
    id: "action_execution_authority",
    status: actionAccess.ready ? "ready" as const : "blocked" as const,
    message: actionAccess.message
  };
  const shadowChecks = [
    {
      id: "proposal_approved",
      status: proposal.status === "approved" || proposal.status === "executed" ? "ready" as const : "blocked" as const,
      message: proposal.status === "approved" || proposal.status === "executed" ? "Proposal has independent approval." : "Independent approval is required before shadow execution."
    },
    identityCheck,
    actionAccessCheck,
    {
      id: "external_write_disabled",
      status: "ready" as const,
      message: "Shadow execution records expected changes and cannot submit an external write."
    }
  ];
  const outcomeChecks = [
    {
      id: "shadow_execution_recorded",
      status: proposal.shadowExecution ? "ready" as const : "blocked" as const,
      message: proposal.shadowExecution ? "Shadow execution is recorded." : "A shadow execution is required before actual outcome observation."
    },
    identityCheck,
    actionAccessCheck
  ];
  const reviewChecks = [
    {
      id: "actual_outcome_observed",
      status: proposal.outcomeObservations?.length ? "ready" as const : "blocked" as const,
      message: proposal.outcomeObservations?.length ? "At least one actual outcome is recorded." : "An actual outcome is required before decision review."
    },
    identityCheck,
    {
      id: "independent_reviewer",
      status: reviewerIndependent ? "ready" as const : "blocked" as const,
      message: reviewerIndependent
        ? "Reviewer is independent from the requester, approver, shadow recorder, and outcome signers."
        : "Reviewer must be independent from every prior lifecycle participant."
    },
    {
      id: "review_authority",
      status: approvalAuthorityReady ? "ready" as const : "blocked" as const,
      message: approvalAuthorityReady ? "Required review authority is satisfied." : "The current principal lacks the Proposal review authority."
    }
  ];
  const stage = (
    completed: boolean,
    locked: boolean,
    checks: WriteProposalLifecycleReadinessResponse["stages"]["shadowExecution"]["checks"]
  ): WriteProposalLifecycleReadinessResponse["stages"]["shadowExecution"] => {
    if (completed) return { status: "completed", canAct: false, checks };
    if (terminal) return { status: "terminal", canAct: false, checks };
    if (locked) return { status: "locked", canAct: false, checks };
    const canAct = checks.every((check) => check.status === "ready");
    return { status: canAct ? "ready" : "blocked", canAct, checks };
  };
  const independentApproval = proposal.status === "draft"
    ? { status: approval.canDecide ? "ready" as const : "blocked" as const, canAct: approval.canDecide, checks: approval.checks }
    : terminal
      ? { status: "terminal" as const, canAct: false, checks: approval.checks }
      : { status: "completed" as const, canAct: false, checks: approval.checks };
  const shadowExecution = stage(Boolean(proposal.shadowExecution), proposal.status !== "approved" && proposal.status !== "executed", shadowChecks);
  const actualOutcome = stage(Boolean(proposal.outcomeObservations?.length), !proposal.shadowExecution, outcomeChecks);
  const decisionReview = stage(Boolean(proposal.decisionReviews?.length), !proposal.outcomeObservations?.length, reviewChecks);
  const nextAction = independentApproval.canAct ? "independent_approval"
    : shadowExecution.canAct ? "shadow_execution"
      : actualOutcome.canAct ? "actual_outcome"
        : decisionReview.canAct ? "decision_review"
          : "none";
  return {
    ok: true,
    kind: "write_proposal_lifecycle_readiness",
    generatedAt: new Date().toISOString(),
    proposalId: proposal.proposalId,
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    proposalStatus: proposal.status,
    principal: { ...(principalId ? { id: principalId } : {}), verified },
    participantPlan: governedProposalParticipantPlan(proposal),
    stages: { independentApproval, shadowExecution, actualOutcome, decisionReview },
    nextAction
  };
}

function normalizedAuthoritySet(values: string[] | undefined): Set<string> {
  return new Set((values ?? []).map(normalizedAuthority).filter(Boolean));
}

function normalizedAuthority(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function governedWriteSimulationEvidenceScope(scope: {
  projectId?: string;
  actor?: string;
  actorGroups?: string[];
  organizationId?: string;
  spaceId?: string;
  unrestricted?: boolean;
  elevation?: PlatformProjectAccessOptions["elevation"];
}): SimulationProjectContext {
  return {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.actor ? { actor: scope.actor } : {}),
    ...(scope.actorGroups ? { actorGroups: scope.actorGroups } : {}),
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
    ...propagatedProjectAccessElevation(scope)
  };
}

function requireGovernedProposalReviewer(
  proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>,
  principal: PlatformObjectSetPrincipal
): void {
  const reviewerId = principal.id?.trim();
  if (!reviewerId) throw new HttpRouteError("verified reviewer identity is required", 403);
  if (principal.source !== "verified_session") {
    throw new HttpRouteError("governed proposal decisions require a verified interactive session", 403);
  }
  if (proposal.requestedBy?.trim().toLocaleLowerCase() === reviewerId.toLocaleLowerCase()) {
    throw new HttpRouteError("proposal requester cannot decide the same governed write", 403);
  }
  requireGovernedProposalApprovalAuthority(proposal, principal);
}

function requireGovernedDecisionReviewer(
  proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>,
  principal: PlatformObjectSetPrincipal
): void {
  const reviewerId = principal.id?.trim();
  if (!reviewerId) throw new HttpRouteError("verified decision reviewer identity is required", 403);
  if (principal.source !== "verified_session") {
    throw new HttpRouteError("governed decision reviews require a verified interactive session", 403);
  }
  const participants = [
    proposal.requestedBy,
    proposal.approvedBy,
    proposal.shadowExecution?.recordedBy,
    ...(proposal.outcomeObservations ?? []).map((observation) => observation.recordedBy)
  ];
  if (participants.some((participant) => participant?.trim().toLocaleLowerCase() === reviewerId.toLocaleLowerCase())) {
    throw new HttpRouteError(
      "decision reviewer must be independent from the proposal requester, approver, shadow recorder, and outcome observation signer",
      403
    );
  }
  requireGovernedProposalApprovalAuthority(proposal, principal);
}

function requireGovernedProposalApprovalAuthority(
  proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>,
  principal: PlatformObjectSetPrincipal
): void {
  const approvalRoles = proposal.approvalRoles ?? [];
  const approvalGroups = proposal.approvalGroups ?? [];
  const principalGroups = new Set((principal.groups ?? []).map((group) => group.trim().toLocaleLowerCase()));
  if (approvalRoles.length) {
    throw new HttpRouteError("proposal approval uses retired role authorization; create a new group-governed proposal", 409);
  }
  if (approvalGroups.length && !approvalGroups.some((group) => principalGroups.has(group.trim().toLocaleLowerCase()))) {
    throw new HttpRouteError(`proposal approval requires membership in one of: ${approvalGroups.join(", ")}`, 403);
  }
}

async function governedProposalWithApprovalAuthority(
  request: IncomingMessage,
  url: URL,
  context: GovernedWriteRouteContext,
  scope: Awaited<ReturnType<typeof governedWriteProjectScope>>,
  principal: PlatformObjectSetPrincipal,
  proposal: WriteProposalRecord
): Promise<WriteProposalRecord> {
  if (proposal.approvalRoles !== undefined || proposal.approvalGroups !== undefined) return proposal;
  const actionTypeId = proposal.actionTypeId;
  if (!actionTypeId || !context.actions) return proposal;
  const access = await routeObjectSetAccessRequest(request, url, "use", context, principal);
  const action: ActionTypeDefinition | null = context.foundryConfig
    ? await actionTypeForScopeWithOverlays({ actions: context.actions, foundryConfig: context.foundryConfig }, actionTypeId, scope, access)
    : context.actions.get(actionTypeId);
  if (!action) {
    throw new HttpRouteError(`approval authority snapshot is missing and ActionType is unavailable: ${actionTypeId}`, 409);
  }
  if (proposal.actionTypeVersion && action.version !== proposal.actionTypeVersion) {
    throw new HttpRouteError(
      `approval authority snapshot is missing and ActionType version changed from ${proposal.actionTypeVersion} to ${action.version}; create a new proposal`,
      409
    );
  }
  return {
    ...proposal,
    approvalRoles: [...(action.authorization?.approvalRoles ?? [])],
    approvalGroups: [...(action.authorization?.approvalGroups ?? [])]
  };
}

async function requireGovernedProposalActionResourceAccess(
  request: IncomingMessage,
  url: URL,
  context: GovernedWriteRouteContext,
  scope: Awaited<ReturnType<typeof governedWriteProjectScope>>,
  principal: PlatformObjectSetPrincipal,
  proposal: WriteProposalRecord
): Promise<void> {
  const actionTypeId = proposal.actionTypeId;
  if (!actionTypeId || !context.actions) return;
  const access = await routeObjectSetAccessRequest(request, url, "use", context, principal);
  const action: ActionTypeDefinition | null = context.foundryConfig
    ? await actionTypeForScopeWithOverlays(
        { actions: context.actions, foundryConfig: context.foundryConfig },
        actionTypeId,
        scope,
        access
      )
    : context.actions.getForScope?.(actionTypeId, scope, access) ?? context.actions.get(actionTypeId);
  if (!action) {
    throw new HttpRouteError(`ActionType is unavailable in the current project scope: ${actionTypeId}`, 409);
  }
  if (proposal.actionTypeVersion && action.version !== proposal.actionTypeVersion) {
    throw new HttpRouteError(
      `ActionType version changed from ${proposal.actionTypeVersion} to ${action.version}; create a new proposal`,
      409
    );
  }
  await requireGovernedActionOntologyResourceViewAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: {
      ...scope,
      projectId: scope.projectId ?? proposal.projectId
    },
    actionType: action,
    interfaceResolutions: proposal.interfaceResolutions
  });
}
