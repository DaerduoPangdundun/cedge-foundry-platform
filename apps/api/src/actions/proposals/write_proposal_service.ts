import {actionRuntimeResultFence} from "./write_proposal_runtime_result_fence.js";
import type {ActionNativeSourceAuthority} from "../authority/action_native_source_authority.js";
import {captureActionEvidenceOrigin,assertSameActionEvidenceOrigin,actionEvidenceOrigin,type ActionEvidenceOriginAuthority} from "../authority/action_evidence_origin.js";
import {authorizeProposalActionRuntime, actionRuntimeUnavailable, runtimeAuthorityOwnsAction, type ActionRuntimeAuthority,
  type InternalWriteProposalRecord, type ProposalActionDefinitionLookup} from "../registry/action_runtime_authority.js";
import { actionOperationDigest } from "../registry/action_definition_pin.js";
import type {
  ActionEffectDefinition,
  ActionNotificationInboxResponse,
  ActionSideEffectDispatchResult,
  ActionSideEffectExecutionPhase,
  ActionTypeDefinition,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutorRevertResult,
  WriteExecutionOutboxRecord,
  WriteOutcomeObservationRecord,
  WriteOutcomeObservationRequest,
  WriteProposalRecord,
  WriteProposalRequest
} from "#shared/actions";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type {
  PlatformRuntimeServices,
  PlatformWriteExecutionOptions,
  PlatformWriteDryRunService,
  PlatformWriteExecutionService,
  PlatformWriteProposalService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformWriteProposalPersistence
} from "./write_proposal_persistence.js";
import {
  buildDecisionReviewRecord,
  buildOutcomeObservationRecord,
  buildShadowExecutionRecord,
  requiredActionWriteTenantScope,
  samePrincipal,
  verifiedOutcomeSource
} from "./write_proposal_lifecycle.js";
import { createProposalRecord } from "./write_proposal_builder.js";
import { automaticIntakePolicyBlockers, type AutomaticIntakePolicy } from "./automatic_intake_policy.js";
import { assertProposalReplay } from "./write_proposal_idempotency.js";
import {
  governedWriteExecutorFor,
  validateGovernedWriteExecutorBindings
} from "./write_proposal_executor_registry.js";
import {
  actionExecutionOutboxId,
  buildDryRunResponse,
  buildExecutionOutboxRecord,
  buildExecutionResponse,
  drainExecutionOutbox,
  dryRunBlockedReason,
  proposalExecutorReadiness,
  retryExecutionOutbox,
  runExecutorDryRun
} from "./write_proposal_execution.js";
import { withProposalCreationLock, withProposalMutationLock } from "./write_proposal_locks.js";
import { revertExecutionOutbox } from "./write_proposal_revert.js";
import {
  decodePersistenceRecordCursor,
  encodePersistenceRecordCursor,
} from "../../core/persistence/platform_persistence_helpers.js";
import { actionNotificationInboxPage } from "../notifications/action_notification_inbox.js";
import { revalidateProposalLogicEvidence, verifyNewProposalLogicEvidence, type ActionLogicEvidenceVerifier } from "../evidence/action_logic_evidence.js";
import {
  actionWriteCacheKey,
  cacheAndPersistExecutionOutbox,
  cacheAndPersistProposal,
  getVisibleOutbox,
  getVisibleProposal,
  isNotFoundError,
  listIntakePage,
  listVisibleOutbox,
  listVisibleOutboxAlerts,
  listVisibleProposals,
  hasPendingIntakeCandidates,
  proposalNamespace,
  proposalVisibleForScope
} from "./write_proposal_repository.js";
export {
  actionBranchSideEffectEvidence,
  actionExecutionSideEffectPlan
} from "./write_proposal_side_effects.js";

export interface PlatformWriteProposalServicesOptions extends ProposalActionDefinitionLookup {
  nativeSourceAuthority?: ActionNativeSourceAuthority;
  evidenceOriginAuthority?: ActionEvidenceOriginAuthority;
  actionRuntimeAuthority?: ActionRuntimeAuthority;
  logicEvidenceVerifier?: ActionLogicEvidenceVerifier;
  resolveAutomaticIntakePolicy?: (policyId: string, scope: Pick<WriteProposalRecord, "projectId" | "organizationId" | "spaceId">) => Promise<AutomaticIntakePolicy | null>;
  persistence?: PlatformWriteProposalPersistence;
  kernelPersistence?: PlatformPersistenceService;
  namespace?: string;
  realWriteEnabled?: () => boolean;
  executor?: PlatformGovernedWriteExecutor;
  executorBindings?: PlatformGovernedWriteExecutorBinding[];
  sideEffectDispatcher?: PlatformActionSideEffectDispatcher;
  payloadCommitter?: PlatformActionPayloadCommitter;
  outcomeEvidenceVerifier?: PlatformOutcomeEvidenceVerifier;
  objectWriteAuthorizer?: PlatformActionObjectWriteAuthorizer;
  writeExecutionClaimLeaseMs?: number;
}

export interface PlatformActionObjectWriteAuthorizationResult {
  blockers: string[];
}

export type PlatformActionObjectWriteAuthorizer = (
  proposal: WriteProposalRecord,
  outbox: WriteExecutionOutboxRecord,
  principal: NonNullable<PlatformWriteExecutionOptions["currentPrincipal"]>
) => Promise<PlatformActionObjectWriteAuthorizationResult>;

export type PlatformOutcomeEvidenceVerificationScope = Parameters<PlatformWriteProposalService["get"]>[1];

export interface PlatformOutcomeEvidenceVerificationInput {
  proposal: WriteProposalRecord;
  observedAt: string;
  source: WriteOutcomeObservationRequest["source"];
  scope?: PlatformOutcomeEvidenceVerificationScope;
}

export type PlatformOutcomeEvidenceVerifier = (
  input: PlatformOutcomeEvidenceVerificationInput
) => Promise<WriteOutcomeObservationRecord["source"]>;

export interface PlatformGovernedWriteExecutor {
  name: string;
  parameterValue?(proposal: WriteProposalRecord, parameterId: string): unknown;
  readiness?(proposal: WriteProposalRecord): PlatformGovernedWriteExecutorReadiness | Promise<PlatformGovernedWriteExecutorReadiness>;
  dryRun(
    proposal: WriteProposalRecord,
    options?: PlatformWriteExecutionOptions
  ): Promise<WriteExecutorDryRunResult>;
  execute?(outbox: WriteExecutionOutboxRecord, options?: PlatformWriteExecutionOptions): Promise<WriteExecutorExecutionResult>;
  revert?(
    outbox: WriteExecutionOutboxRecord,
    options: { actor: string; reason?: string; signal?: AbortSignal }
  ): Promise<WriteExecutorRevertResult>;
}

export interface PlatformActionSideEffectDispatchInput {
  effect: ActionEffectDefinition;
  phase: ActionSideEffectExecutionPhase;
  proposal: WriteProposalRecord;
  outbox: WriteExecutionOutboxRecord;
}

export interface PlatformActionSideEffectDispatcher {
  name: string;
  dispatch(
    input: PlatformActionSideEffectDispatchInput,
    options?: PlatformWriteExecutionOptions
  ): Promise<ActionSideEffectDispatchResult>;
}

export interface PlatformActionPayloadCommitter {
  name: string;
  commit(proposal: WriteProposalRecord, outbox: WriteExecutionOutboxRecord): Promise<void>;
  discard?(proposal: WriteProposalRecord, reason: "rejected" | "withdrawn"): Promise<void>;
}

export interface PlatformGovernedWriteExecutorReadiness {
  blockers?: string[];
  warnings?: string[];
  checks?: string[];
}

export interface PlatformGovernedWriteExecutorBinding {
  actionTypeIds: readonly string[];
  operations?: readonly string[];
  executor: PlatformGovernedWriteExecutor;
  realWriteEnabled?: () => boolean;
}

export function createPlatformWriteProposalServices(
  options: PlatformWriteProposalServicesOptions = {}
): Pick<PlatformRuntimeServices, "writeProposals" | "writeDryRuns" | "writeExecutions"> {
  validateGovernedWriteExecutorBindings(options.executorBindings ?? []);
  if (!options.persistence && options.kernelPersistence?.writeProposals) {
    options = { ...options, persistence: options.kernelPersistence.writeProposals };
  }
  const objectWriteAuthorizer = options.objectWriteAuthorizer;
  if (objectWriteAuthorizer) options = {
    ...options,
    objectWriteAuthorizer: async (proposal, outbox, principal) => {
      try {
        await revalidateProposalLogicEvidence(proposal, options, {
          projectId: proposal.projectId, organizationId: proposal.organizationId, spaceId: proposal.spaceId,
          actor: principal.id, actorGroups: principal.groups,
          actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds
        });
      } catch (error) {
        // A temporary source outage must retain the existing outbox retry path;
        // an expired/revoked/mismatched proof is a terminal validation blocker.
        if (!(error instanceof HttpRouteError) || error.status >= 500) throw error;
        return {blockers: [error instanceof Error ? error.message : "Action Logic evidence revalidation failed"]};
      }
      return objectWriteAuthorizer(proposal, outbox, principal);
    }
  };
  const records = new Map<string, WriteProposalRecord>();
  const outboxRecords = new Map<string, WriteExecutionOutboxRecord>();
  const proposals: PlatformWriteProposalService = {
    hasPendingIntakeCandidates: scope => hasPendingIntakeCandidates(records, options, scope),
    approveByPolicy: async (proposalId, policyId, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      await authorizeProposalActionRuntime(proposal, options);
      const policy = await options.resolveAutomaticIntakePolicy?.(policyId, proposal);
      if (!policy || policy.policyId !== policyId) throw new HttpRouteError("Enabled automatic intake policy is unavailable", 409);
      const action = (await options.actionTypes?.(proposal) ?? []).find(candidate => candidate.id === proposal.actionTypeId);
      const replay = proposal.status === "approved" && proposal.approvalPolicy?.policyId === policyId
        && proposal.approvalPolicy.actionDigest === policy.actionDigest;
      const blockers = automaticIntakePolicyBlockers(policy, replay ? { ...proposal, status: "draft" } : proposal, action);
      if (blockers.length) throw new HttpRouteError(blockers.join("; "), 409);
      if (replay) return { proposal, audit: { written: false } };
      const updated: WriteProposalRecord = {
        ...proposal, status: "approved", approvedAt: new Date().toISOString(), approvedBy: `policy:${policy.policyId}`,
        approvalComment: "Automatically authorized by the configured intake policy; no human review was performed.",
        approvalPolicy: { kind: "validated_intake", policyId: policy.policyId, actionDigest: policy.actionDigest, submitterPrincipalId: policy.submitterPrincipalId },
      };
      await authorizeProposalActionRuntime(updated, options);
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.policy_approved", {
        status: updated.status, approvalPolicy: updated.approvalPolicy, approvedBy: updated.approvedBy,
      });
      return { proposal: updated, audit: { written: true } };
    }),
    list: async (limit, filters) => listVisibleProposals(records, options, limit, filters),
    listIntakePage: async (limit, filters) => listIntakePage(records, options, limit, filters),
    create: async (request, actionType, nativeAccess, evidenceOrigin) => withProposalCreationLock(records, options, request, async () => {
      if (request.idempotencyKey && (options.persistence || options.kernelPersistence) && !options.kernelPersistence?.withAdvisoryLock)
        throw new HttpRouteError("persisted idempotent proposals require the platform advisory lock service", 503);
      const availableActions = actionType
        ? [actionType, ...(await options.actionTypes?.(request) ?? []).filter((candidate) => candidate.id !== actionType.id)]
        : await options.actionTypes?.(request) ?? [];
      const resolvedAction = availableActions.find(candidate => candidate.id === (request.actionTypeId ?? request.operation));
      if (request.expectedActionTypeVersion !== undefined && request.expectedActionTypeVersion !== resolvedAction?.version) {
        throw new HttpRouteError("Action definition version changed; reload before submitting a new proposal", 409);
      }
      const logicEvidence = await verifyNewProposalLogicEvidence({request, actionType: resolvedAction, scope: request, verifier: options.logicEvidenceVerifier});
      const proposal: InternalWriteProposalRecord = createProposalRecord(request, availableActions, logicEvidence);
      if (resolvedAction && (options.currentActionType || options.actionTypes)) {
        proposal.actionDefinitionSha256 = actionOperationDigest(resolvedAction);
      }
      if (options.actionRuntimeAuthority && resolvedAction && runtimeAuthorityOwnsAction(options.actionRuntimeAuthority, resolvedAction)) {
        const proof = await options.actionRuntimeAuthority.resolve(resolvedAction, {...request, actor: request.requestedBy});
        if (!proof?.provider || !proof.revision) throw actionRuntimeUnavailable();
        proposal.pluginRuntimeAuthority = {...proof};
      } else if (options.actionRuntimeAuthority?.owns(request.actionTypeId ?? "")) {
        throw actionRuntimeUnavailable();
      }
      if(evidenceOrigin)proposal.evidenceOriginAdmission=await captureActionEvidenceOrigin(proposal,evidenceOrigin,options.evidenceOriginAuthority,nativeAccess);
      if (options.nativeSourceAuthority?.requires(proposal, resolvedAction)) {
        if (!nativeAccess) throw Object.assign(new Error("Original native Action requester access is required"), {status:403});
        proposal.nativeSourceAdmission = await options.nativeSourceAuthority.capture(proposal,nativeAccess,resolvedAction);
      }
      if (request.simulationEvidence || request.idempotencyKey) {
        let existing: WriteProposalRecord | null = null;
        try {
          const persistence = options.persistence ?? options.kernelPersistence?.writeProposals;
          existing = persistence
            ? await persistence.getWriteProposal(proposalNamespace(options), proposal.proposalId, request)
            : records.get(actionWriteCacheKey(proposal.proposalId, proposal)) ?? null;
        } catch (error) {
          if (!isNotFoundError(error)) throw error;
        }
        if (existing && proposalVisibleForScope(existing, request)) {
          await authorizeProposalActionRuntime(existing, options);
          assertSameActionEvidenceOrigin(existing,proposal);
          if (request.idempotencyKey) assertProposalReplay(existing, request);
          records.set(actionWriteCacheKey(existing.proposalId, existing), existing);
          return { proposal: existing, audit: { written: false } };
        }
      }
      await authorizeProposalActionRuntime(proposal, options);
      await cacheAndPersistProposal(records, options, proposal, "governed_write.proposal.created", {
        status: proposal.status,
        operation: proposal.operation,
        actionTypeId: proposal.actionTypeId,
        ...(proposal.logicEvidence ? {logicEvidence: proposal.logicEvidence} : {})
      });
      return {
        proposal,
        audit: { written: true }
      };
    }),
    get: async (proposalId, filters) => getVisibleProposal(records, options, proposalId, filters,"read"),
    approve: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      if (request.attestation !== "decide_as_current_principal") {
        throw new HttpRouteError("verified principal decision attestation is required", 400);
      }
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      await authorizeProposalActionRuntime(proposal, options);
      const reviewer = filters?.actor?.trim();
      const administratorSelfReview = samePrincipal(reviewer, proposal.requestedBy)
        && filters?.actorPermissions?.includes("platform.admin") === true;
      const comment = request.comment?.trim() || (administratorSelfReview ? "Platform administrator self approval" : undefined);
      if (!reviewer) throw new HttpRouteError("verified reviewer identity is required", 403);
      if (samePrincipal(reviewer, proposal.requestedBy) && (!administratorSelfReview || proposal.logicEvidence || actionEvidenceOrigin(proposal)?.reference.responseId)) {
        throw new HttpRouteError("proposal requester cannot approve the same governed write", 403);
      }
      if (proposal.status === "approved") {
        if (samePrincipal(reviewer, proposal.approvedBy) && (proposal.approvalComment ?? "") === (comment ?? "")) {
          return { proposal, audit: { written: false } };
        }
        throw new HttpRouteError("approved proposal is immutable", 409);
      }
      if (proposal.status !== "draft") {
        throw new HttpRouteError(`${proposal.status} proposal cannot be approved`, 409);
      }
      await revalidateProposalLogicEvidence(proposal, options, filters ?? {});
      const updated: WriteProposalRecord = {
        ...proposal,
        status: "approved",
        approvedAt: new Date().toISOString(),
        approvedBy: reviewer,
        ...(comment ? { approvalComment: comment } : {})
      };
      await authorizeProposalActionRuntime(updated, options);
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.approved", {
        status: updated.status,
        approvedBy: updated.approvedBy,
        approvalComment: comment,
        ...(administratorSelfReview ? { reviewException: { kind: "platform_admin_self_approval", actor: reviewer, reason: comment } } : {})
      });
      return {
        proposal: updated,
        audit: { written: true }
      };
    }),
    reject: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      if (request.attestation !== "decide_as_current_principal") {
        throw new HttpRouteError("verified principal decision attestation is required", 400);
      }
      const reason = request.reason?.trim();
      if (!reason) throw new HttpRouteError("rejection reason is required", 400);
      const proposal = await getVisibleProposal(records, options, proposalId, filters,"read");
      await authorizeProposalActionRuntime(proposal, options,"read");
      const reviewer = filters?.actor?.trim();
      if (!reviewer) throw new HttpRouteError("verified reviewer identity is required", 403);
      const administratorSelfReview = samePrincipal(reviewer, proposal.requestedBy)
        && filters?.actorPermissions?.includes("platform.admin") === true;
      if (samePrincipal(reviewer, proposal.requestedBy) && (!administratorSelfReview || proposal.logicEvidence)) {
        throw new HttpRouteError("proposal requester cannot reject the same governed write", 403);
      }
      if (proposal.status === "rejected") {
        if (samePrincipal(reviewer, proposal.rejectedBy) && proposal.rejectionReason === reason) {
          await options.payloadCommitter?.discard?.(proposal, "rejected");
          return { proposal, audit: { written: false } };
        }
        throw new HttpRouteError("rejected proposal is immutable", 409);
      }
      if (proposal.status !== "draft") {
        throw new HttpRouteError(`${proposal.status} proposal cannot be rejected`, 409);
      }
      const updated: WriteProposalRecord = {
        ...proposal,
        status: "rejected",
        rejectedAt: new Date().toISOString(),
        rejectedBy: reviewer,
        rejectionReason: reason
      };
      await authorizeProposalActionRuntime(updated, options,"read");
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.rejected", {
        status: updated.status,
        rejectedBy: updated.rejectedBy,
        rejectionReason: reason,
        ...(administratorSelfReview ? { reviewException: { kind: "platform_admin_self_rejection", actor: reviewer, reason } } : {})
      });
      await options.payloadCommitter?.discard?.(updated, "rejected");
      return {
        proposal: updated,
        audit: { written: true }
      };
    }),
    withdraw: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      if (request.attestation !== "withdraw_as_current_principal") {
        throw new HttpRouteError("verified principal withdrawal attestation is required", 400);
      }
      const reason = request.reason?.trim();
      if (!reason) throw new HttpRouteError("withdrawal reason is required", 400);
      const proposal = await getVisibleProposal(records, options, proposalId, filters,"read");
      await authorizeProposalActionRuntime(proposal, options,"read");
      const requester = filters?.actor?.trim();
      if (!requester) throw new HttpRouteError("verified proposal requester identity is required", 403);
      if (!proposal.requestedBy || !samePrincipal(requester, proposal.requestedBy)) {
        throw new HttpRouteError("only the verified Proposal requester can withdraw a pending Proposal", 403);
      }
      if (proposal.status === "withdrawn") {
        if (samePrincipal(requester, proposal.withdrawnBy) && proposal.withdrawalReason === reason) {
          await options.payloadCommitter?.discard?.(proposal, "withdrawn");
          return { proposal, audit: { written: false } };
        }
        throw new HttpRouteError("withdrawn proposal is immutable", 409);
      }
      if (proposal.status !== "draft") {
        throw new HttpRouteError(`${proposal.status} proposal cannot be withdrawn`, 409);
      }
      const updated: WriteProposalRecord = {
        ...proposal,
        status: "withdrawn",
        withdrawnAt: new Date().toISOString(),
        withdrawnBy: requester,
        withdrawalReason: reason
      };
      await authorizeProposalActionRuntime(updated, options,"read");
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.withdrawn", {
        status: updated.status,
        withdrawnBy: updated.withdrawnBy,
        withdrawalReason: reason
      });
      await options.payloadCommitter?.discard?.(updated, "withdrawn");
      return { proposal: updated, audit: { written: true } };
    }),
    shadowExecute: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      await authorizeProposalActionRuntime(proposal, options);
      const actor = filters?.actor?.trim();
      if (!actor) {
        throw new HttpRouteError("verified shadow execution actor is required", 403);
      }
      if (proposal.status !== "approved" || !proposal.approvedAt || !proposal.approvedBy) {
        throw new HttpRouteError("proposal must complete independent approval before shadow execution", 409);
      }
      const shadowExecution = buildShadowExecutionRecord(proposal, actor, request);
      if (proposal.shadowExecution) {
        if (proposal.shadowExecution.inputDigest !== shadowExecution.inputDigest) {
          throw new HttpRouteError("shadow execution is immutable; proposal inputs no longer match the recorded digest", 409);
        }
        return { proposal, shadowExecution: proposal.shadowExecution, audit: { written: false } };
      }
      const updated: WriteProposalRecord = { ...proposal, shadowExecution };
      await authorizeProposalActionRuntime(updated, options);
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.shadow_execution_recorded", {
        shadowExecutionId: shadowExecution.shadowExecutionId,
        inputDigest: shadowExecution.inputDigest,
        recordedBy: shadowExecution.recordedBy,
        expectedChangeCount: shadowExecution.expectedChanges.length,
        externalWriteSubmitted: false,
        actualOutcomeStatus: shadowExecution.actualOutcomeStatus
      });
      return { proposal: updated, shadowExecution, audit: { written: true } };
    }),
    observeOutcome: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters,"read");
      await authorizeProposalActionRuntime(proposal, options,"read");
      const actor = filters?.actor?.trim();
      if (!actor) throw new HttpRouteError("verified outcome observation signer is required", 403);
      if (!proposal.shadowExecution) {
        throw new HttpRouteError("a recorded shadow execution is required before observing an actual outcome", 409);
      }
      const verifiedSource = await verifiedOutcomeSource(proposal, request, filters, options);
      const observation = buildOutcomeObservationRecord(proposal, actor, request, verifiedSource);
      const existing = proposal.outcomeObservations?.find((candidate) => candidate.observationId === observation.observationId);
      if (existing) {
        if (existing.inputDigest !== observation.inputDigest) {
          throw new HttpRouteError("outcome observation is immutable", 409);
        }
        return { proposal, observation: existing, audit: { written: false } };
      }
      const updated: WriteProposalRecord = {
        ...proposal,
        outcomeObservations: [...(proposal.outcomeObservations ?? []), observation]
      };
      await authorizeProposalActionRuntime(updated, options,"read");
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.outcome_observed", {
        observationId: observation.observationId,
        shadowExecutionId: observation.shadowExecutionId,
        inputDigest: observation.inputDigest,
        observedAt: observation.observedAt,
        recordedBy: observation.recordedBy,
        measurementBasis: observation.measurementBasis,
        sourceKind: observation.source.kind,
        sourceId: observation.source.sourceId,
        sourceVersion: observation.source.sourceVersion,
        sourceVerification: observation.source.verification,
        evidenceDigest: observation.source.evidenceDigest,
        metricCount: observation.metrics.length,
        simulationDerived: false,
        actualOutcomeStatus: observation.actualOutcomeStatus
      });
      return { proposal: updated, observation, audit: { written: true } };
    }),
    reviewDecision: async (proposalId, request, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters,"read");
      await authorizeProposalActionRuntime(proposal, options,"read");
      const actor = filters?.actor?.trim();
      if (!actor) throw new HttpRouteError("verified decision reviewer is required", 403);
      if (!proposal.shadowExecution) {
        throw new HttpRouteError("a recorded shadow execution is required before decision review", 409);
      }
      const review = buildDecisionReviewRecord(proposal, actor, request);
      const existing = proposal.decisionReviews?.find((candidate) => candidate.reviewId === review.reviewId);
      if (existing) {
        if (existing.inputDigest !== review.inputDigest) throw new HttpRouteError("decision review is immutable", 409);
        return { proposal, review: existing, audit: { written: false } };
      }
      const updated: WriteProposalRecord = {
        ...proposal,
        decisionReviews: [...(proposal.decisionReviews ?? []), review]
      };
      await authorizeProposalActionRuntime(updated, options,"read");
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.decision_reviewed", {
        reviewId: review.reviewId,
        shadowExecutionId: review.shadowExecutionId,
        observationIds: review.observationIds,
        observationCount: review.observationIds.length,
        assessment: review.assessment,
        reviewedBy: review.reviewedBy,
        inputDigest: review.inputDigest,
        independentReview: true,
        actualOutcomeStatus: review.actualOutcomeStatus
      });
      return { proposal: updated, review, audit: { written: true } };
    })
  };

  const dryRuns: PlatformWriteDryRunService = {
    dryRun: async (proposalId, filters) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      await authorizeProposalActionRuntime(proposal, options);
      await revalidateProposalLogicEvidence(proposal, options, filters ?? {});
      const executor = governedWriteExecutorFor(options, proposal)?.executor;
      const readiness = await proposalExecutorReadiness(proposal, await options.actionTypes?.(proposal) ?? [], executor);
      const updated: WriteProposalRecord = {
        ...proposal,
        dryRunAt: new Date().toISOString()
      };
      await authorizeProposalActionRuntime(updated, options);
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.dry_run", {
        status: updated.status,
        ok: readiness.ok,
        blockers: readiness.blockers,
        warnings: readiness.warnings,
        blockedReason: dryRunBlockedReason(readiness)
      });
      await authorizeProposalActionRuntime(updated, options);
      return buildDryRunResponse(updated, readiness);
    })
  };

  const executions: PlatformWriteExecutionService = {
    execute: async (proposalId, request, filters, executionOptions = {}) => withProposalMutationLock(records, options, proposalId, filters, async () => {
      if (request.attestation === "execute_as_current_principal") {
        const principal = executionOptions.currentPrincipal;
        if (!filters?.actor || principal?.source !== "verified_session" || principal.id !== filters.actor)
          throw new HttpRouteError("execution attestation requires the verified current principal", 403);
        if (request.confirmRealWrite !== true)
          throw new HttpRouteError("execution attestation requires explicit real-write confirmation", 400);
      }
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      await authorizeProposalActionRuntime(proposal, options);
      const executor = governedWriteExecutorFor(options, proposal)?.executor;
      const readiness = await proposalExecutorReadiness(proposal, await options.actionTypes?.(proposal) ?? [], executor);
      const outboxId = actionExecutionOutboxId(proposal);
      const existing = await getVisibleOutbox(outboxRecords, options, outboxId, filters);
      if (existing) return buildExecutionResponse(proposal, readiness, existing);
      await revalidateProposalLogicEvidence(proposal, options, filters ?? {});
      const executorDryRun = await runExecutorDryRun(options, proposal, readiness, executionOptions);
      const outbox = await buildExecutionOutboxRecord(proposal, request, readiness, options, executorDryRun, outboxId);
      const execution = buildExecutionResponse(proposal, readiness, outbox);
      await authorizeProposalActionRuntime(proposal, options);
      await cacheAndPersistExecutionOutbox(outboxRecords, options, outbox, "governed_write.proposal.execution_outbox_recorded", {
        status: proposal.status,
        ok: execution.ok,
        executed: execution.executed,
        realWriteEnabled: execution.realWriteEnabled,
        executorAttached: outbox.executorAttached,
        blockedReason: execution.blockedReason,
        outboxId: outbox.outboxId,
        outboxStatus: outbox.status,
        attempt: outbox.attempt,
        maxAttempts: outbox.maxAttempts,
        nextRetryAt: outbox.nextRetryAt,
        readinessBlockers: readiness.blockers,
        readinessWarnings: readiness.warnings,
        executorDryRun
      });
      return execution;
    }),
    listOutbox: async (limit, filters) => listVisibleOutbox(outboxRecords, options, limit, filters),
    listNotifications: async (limit, principal, cursor, filters): Promise<ActionNotificationInboxResponse> => {
      const generatedAt = new Date().toISOString();
      const principalId = principal.id?.trim();
      if (!principalId) {
        return {
          ok: true,
          kind: "action_notification_inbox",
          generatedAt,
          notifications: [],
          page: { limit: 0, nextCursor: null }
        };
      }
      let decodedCursor;
      try {
        decodedCursor = decodePersistenceRecordCursor(cursor);
      } catch {
        throw new HttpRouteError("notification cursor is invalid", 400);
      }
      const tenantFilters = requiredActionWriteTenantScope(filters);
      const bounded = Math.max(1, Math.min(100, Math.floor(Number.isFinite(limit) ? limit : 20)));
      if (options.persistence?.listActionNotificationInbox) {
        const persisted = await options.persistence.listActionNotificationInbox(
          proposalNamespace(options),
          bounded,
          {
            ...tenantFilters,
            ...(filters?.projectId ? { projectId: filters.projectId } : {}),
            userId: principalId,
            groupIds: (principal.groups ?? []).map((groupId) => groupId.trim()).filter(Boolean),
            ...(decodedCursor ? { cursor: decodedCursor } : {})
          }
        );
        return {
          ok: true,
          kind: "action_notification_inbox",
          generatedAt,
          notifications: persisted.notifications,
          page: {
            limit: bounded,
            nextCursor: persisted.nextCursor ? encodePersistenceRecordCursor(persisted.nextCursor) : null
          }
        };
      }
      const page = actionNotificationInboxPage(
        Array.from(outboxRecords.values()),
        principal,
        bounded,
        decodedCursor
      );
      return {
        ok: true,
        kind: "action_notification_inbox",
        generatedAt,
        notifications: page.notifications,
        page: {
          limit: bounded,
          nextCursor: page.nextCursor ? encodePersistenceRecordCursor(page.nextCursor) : null
        }
      };
    },
    listOutboxAlerts: async (limit, filters) => listVisibleOutboxAlerts(outboxRecords, options, limit, filters),
    getOutbox: async (outboxId, filters) => getVisibleOutbox(outboxRecords, options, outboxId, filters,"read"),
    drainOutbox: async (request, filters, executionOptions = {}) =>
      drainExecutionOutbox(records, outboxRecords, options, request, filters, executionOptions),
    retryOutbox: async (outboxId, request, filters) => retryExecutionOutbox(outboxRecords, options, outboxId, request, filters),
    revertOutbox: async (outboxId, request, filters, executionOptions = {}) =>
      revertExecutionOutbox(records, outboxRecords, options, outboxId, request, filters, executionOptions)
  };

  return {
    writeProposals: actionRuntimeResultFence(proposals, options),
    writeDryRuns: actionRuntimeResultFence(dryRuns,options),
    writeExecutions: actionRuntimeResultFence(executions, options, ["drainOutbox"])
  };
}
