import type {
  ActionEffectDefinition,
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
  verifiedOutcomeSource
} from "./write_proposal_lifecycle.js";
import { createProposalRecord } from "./write_proposal_builder.js";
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
  revertExecutionOutbox,
  runExecutorDryRun,
  samePrincipal
} from "./write_proposal_execution.js";
import {
  actionWriteCacheKey,
  cacheAndPersistExecutionOutbox,
  cacheAndPersistProposal,
  getVisibleOutbox,
  getVisibleProposal,
  isNotFoundError,
  listVisibleOutbox,
  listVisibleOutboxAlerts,
  listVisibleProposals,
  proposalNamespace,
  proposalVisibleForScope
} from "./write_proposal_repository.js";
export {
  actionBranchSideEffectEvidence,
  actionExecutionSideEffectPlan
} from "./write_proposal_side_effects.js";

export interface PlatformWriteProposalServicesOptions {
  actionTypes?: () => ActionTypeDefinition[];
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
  readiness?(proposal: WriteProposalRecord): PlatformGovernedWriteExecutorReadiness;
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
  const records = new Map<string, WriteProposalRecord>();
  const outboxRecords = new Map<string, WriteExecutionOutboxRecord>();
  const proposalScopeLocks = new Map<string, Promise<void>>();
  const proposals: PlatformWriteProposalService = {
    list: async (limit, filters) => listVisibleProposals(records, options, limit, filters),
    create: async (request, actionType) => withProposalScopeLock(proposalScopeLocks, options, request, async () => {
      const proposal = createProposalRecord(request, actionType
        ? [actionType, ...(options.actionTypes?.() ?? []).filter((candidate) => candidate.id !== actionType.id)]
        : options.actionTypes?.() ?? []);
      if (request.simulationEvidence) {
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
          records.set(actionWriteCacheKey(existing.proposalId, existing), existing);
          return { proposal: existing, audit: { written: false } };
        }
      }
      await cacheAndPersistProposal(records, options, proposal, "governed_write.proposal.created", {
        status: proposal.status,
        operation: proposal.operation,
        actionTypeId: proposal.actionTypeId
      });
      return {
        proposal,
        audit: { written: true }
      };
    }),
    get: async (proposalId, filters) => getVisibleProposal(records, options, proposalId, filters),
    approve: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      if (request.attestation !== "decide_as_current_principal") {
        throw new HttpRouteError("verified principal decision attestation is required", 400);
      }
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      const reviewer = filters?.actor?.trim();
      const comment = request.comment?.trim();
      if (!reviewer) throw new HttpRouteError("verified reviewer identity is required", 403);
      if (samePrincipal(reviewer, proposal.requestedBy)) {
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
      const updated: WriteProposalRecord = {
        ...proposal,
        status: "approved",
        approvedAt: new Date().toISOString(),
        approvedBy: reviewer,
        ...(comment ? { approvalComment: comment } : {})
      };
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.approved", {
        status: updated.status,
        approvedBy: updated.approvedBy,
        approvalComment: comment
      });
      return {
        proposal: updated,
        audit: { written: true }
      };
    }),
    reject: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      if (request.attestation !== "decide_as_current_principal") {
        throw new HttpRouteError("verified principal decision attestation is required", 400);
      }
      const reason = request.reason?.trim();
      if (!reason) throw new HttpRouteError("rejection reason is required", 400);
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      const reviewer = filters?.actor?.trim();
      if (!reviewer) throw new HttpRouteError("verified reviewer identity is required", 403);
      if (samePrincipal(reviewer, proposal.requestedBy)) {
        throw new HttpRouteError("proposal requester cannot reject the same governed write", 403);
      }
      if (proposal.status === "rejected") {
        if (samePrincipal(reviewer, proposal.rejectedBy) && proposal.rejectionReason === reason) {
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
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.rejected", {
        status: updated.status,
        rejectedBy: updated.rejectedBy,
        rejectionReason: reason
      });
      await options.payloadCommitter?.discard?.(updated, "rejected");
      return {
        proposal: updated,
        audit: { written: true }
      };
    }),
    withdraw: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      if (request.attestation !== "withdraw_as_current_principal") {
        throw new HttpRouteError("verified principal withdrawal attestation is required", 400);
      }
      const reason = request.reason?.trim();
      if (!reason) throw new HttpRouteError("withdrawal reason is required", 400);
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      const requester = filters?.actor?.trim();
      if (!requester) throw new HttpRouteError("verified proposal requester identity is required", 403);
      if (!proposal.requestedBy || !samePrincipal(requester, proposal.requestedBy)) {
        throw new HttpRouteError("only the verified Proposal requester can withdraw a pending Proposal", 403);
      }
      if (proposal.status === "withdrawn") {
        if (samePrincipal(requester, proposal.withdrawnBy) && proposal.withdrawalReason === reason) {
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
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.withdrawn", {
        status: updated.status,
        withdrawnBy: updated.withdrawnBy,
        withdrawalReason: reason
      });
      await options.payloadCommitter?.discard?.(updated, "withdrawn");
      return { proposal: updated, audit: { written: true } };
    }),
    shadowExecute: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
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
    observeOutcome: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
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
    reviewDecision: async (proposalId, request, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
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
    dryRun: async (proposalId, filters) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      const executor = governedWriteExecutorFor(options, proposal)?.executor;
      const readiness = proposalExecutorReadiness(proposal, options.actionTypes?.() ?? [], executor);
      const updated: WriteProposalRecord = {
        ...proposal,
        dryRunAt: new Date().toISOString()
      };
      await cacheAndPersistProposal(records, options, updated, "governed_write.proposal.dry_run", {
        status: updated.status,
        ok: readiness.ok,
        blockers: readiness.blockers,
        warnings: readiness.warnings,
        blockedReason: dryRunBlockedReason(readiness)
      });
      return buildDryRunResponse(updated, readiness);
    })
  };

  const executions: PlatformWriteExecutionService = {
    execute: async (proposalId, request, filters, executionOptions = {}) => withProposalScopeLock(proposalScopeLocks, options, filters, async () => {
      const proposal = await getVisibleProposal(records, options, proposalId, filters);
      const executor = governedWriteExecutorFor(options, proposal)?.executor;
      const readiness = proposalExecutorReadiness(proposal, options.actionTypes?.() ?? [], executor);
      const outboxId = actionExecutionOutboxId(proposal);
      const existing = await getVisibleOutbox(outboxRecords, options, outboxId, filters);
      if (existing) return buildExecutionResponse(proposal, readiness, existing);
      const executorDryRun = await runExecutorDryRun(options, proposal, readiness, executionOptions);
      const outbox = buildExecutionOutboxRecord(proposal, request, readiness, options, executorDryRun, outboxId);
      const execution = buildExecutionResponse(proposal, readiness, outbox);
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
    listOutboxAlerts: async (limit, filters) => listVisibleOutboxAlerts(outboxRecords, options, limit, filters),
    getOutbox: async (outboxId, filters) => getVisibleOutbox(outboxRecords, options, outboxId, filters),
    drainOutbox: async (request, filters, executionOptions = {}) =>
      drainExecutionOutbox(records, outboxRecords, options, request, filters, executionOptions),
    retryOutbox: async (outboxId, request, filters) => retryExecutionOutbox(outboxRecords, options, outboxId, request, filters),
    revertOutbox: async (outboxId, request, filters, executionOptions = {}) =>
      revertExecutionOutbox(records, outboxRecords, options, outboxId, request, filters, executionOptions)
  };

  return {
    writeProposals: proposals,
    writeDryRuns: dryRuns,
    writeExecutions: executions
  };
}

async function withProposalScopeLock<T>(
  locks: Map<string, Promise<void>>,
  options: PlatformWriteProposalServicesOptions,
  scope: {
    projectId?: string;
    organizationId?: string;
    spaceId?: string;
  } | undefined,
  task: () => Promise<T>
): Promise<T> {
  const tenantScope = requiredActionWriteTenantScope(scope);
  const lockKey = [
    proposalNamespace(options),
    tenantScope.organizationId,
    tenantScope.spaceId,
    scope?.projectId ?? "global"
  ].map((part) => encodeURIComponent(part)).join(":");
  const previous = locks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.catch(() => undefined).then(() => gate);
  locks.set(lockKey, tail);
  await previous.catch(() => undefined);
  try {
    if (options.kernelPersistence?.withAdvisoryLock) {
      return await options.kernelPersistence.withAdvisoryLock(
        `governed-write:proposal-scope:${lockKey}`,
        task,
        { timeoutMs: 10_000 }
      );
    }
    return await task();
  } finally {
    release();
    if (locks.get(lockKey) === tail) locks.delete(lockKey);
  }
}
