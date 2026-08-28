import { createHash } from "node:crypto";
import type {
  ActionTypeDefinition,
  DryRunStep,
  DryRunValidation,
  WriteDryRunResponse,
  WriteExecutorDryRunResult,
  WriteExecutionOutboxDrainRequest,
  WriteExecutionOutboxDrainResponse,
  WriteExecutionOutboxRetryRequest,
  WriteExecutionOutboxRetryResponse,
  WriteExecutionOutboxRecord,
  WriteExecutionRevertRequest,
  WriteExecutionRevertResponse,
  WriteExecutionRequest,
  WriteExecutionResponse,
  WriteProposalAction,
  WriteProposalRecord
} from "#shared/actions";
import type { AgentRiskLevel } from "#shared";
import { HttpRouteError } from "../../http/route_helpers.js";
import {
  actionBranchSideEffectEvidence,
  actionExecutionSideEffectPlan,
  drainExecutionOutboxRecord,
  outboxRequiresExternalReview
} from "./write_proposal_side_effects.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import {
  actionWriteScope,
  boundedLimit,
  cacheAndPersistExecutionOutbox,
  cacheAndPersistProposal,
  claimOutboxForDrain,
  getVisibleOutbox,
  getVisibleProposal,
  isNotFoundError,
  optionalVisibleProposal,
  startWriteExecutionOutboxClaimHeartbeat
} from "./write_proposal_repository.js";
import { governedWriteExecutorFor } from "./write_proposal_executor_registry.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformWriteProposalServicesOptions
} from "./write_proposal_service.js";
import type { PlatformWriteExecutionOptions } from "../../core/runtime/platform_runtime_services.js";

type ProposalScope = Parameters<import("../../core/runtime/platform_runtime_services.js").PlatformWriteProposalService["list"]>[1] | undefined;

const WRITE_EXECUTION_MAX_ATTEMPTS = 3;
const WRITE_EXECUTION_RETRY_DELAY_MS = 15 * 60 * 1000;

export async function drainExecutionOutbox(
  proposalRecords: Map<string, WriteProposalRecord>,
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  request: WriteExecutionOutboxDrainRequest,
  filters: ProposalScope,
  executionOptions: PlatformWriteExecutionOptions = {}
): Promise<WriteExecutionOutboxDrainResponse> {
  const tenantFilters = requiredActionWriteTenantScope(filters);
  const limit = boundedLimit(request.limit ?? 20);
  const now = new Date();
  const selected = await claimOutboxForDrain(outboxRecords, options, limit, now, request.force === true, tenantFilters);
  const heartbeats = selected.map((claimed) =>
    startWriteExecutionOutboxClaimHeartbeat(options, claimed, tenantFilters)
  );
  const drained: WriteExecutionOutboxRecord[] = [];
  let rescheduled = 0;
  let executed = 0;
  let failed = 0;
  try {
    for (const heartbeat of heartbeats) {
      let claimed = heartbeat.current();
      if (heartbeat.lostLease()) {
        await heartbeat.stop();
        continue;
      }
      const outbox = claimed.outbox;
      const signal = executionOptions.signal
        ? AbortSignal.any([executionOptions.signal, heartbeat.signal])
        : heartbeat.signal;
      let updated: WriteExecutionOutboxRecord;
      try {
        const proposal = await optionalVisibleProposal(
          proposalRecords,
          options,
          outbox.proposalId,
          actionWriteScope(outbox)
        );
        updated = await drainExecutionOutboxRecord(
          outbox,
          proposal,
          governedWriteExecutorFor(options, outbox)?.executor,
          options,
          new Date(),
          { ...executionOptions, signal }
        );
      } catch (error) {
        await heartbeat.stop();
        if (heartbeat.lostLease()) continue;
        throw error;
      }
      await heartbeat.stop();
      if (heartbeat.lostLease()) continue;
      claimed = heartbeat.current();
      await cacheAndPersistExecutionOutbox(outboxRecords, options, updated, "governed_write.execution_outbox.drained", {
        outboxStatus: updated.status,
        attempt: updated.attempt,
        maxAttempts: updated.maxAttempts,
        nextRetryAt: updated.nextRetryAt,
        blockedReason: updated.blockedReason,
        realWriteEnabled: updated.realWriteEnabled,
        executorAttached: updated.executorAttached,
        executorExecution: updated.executorExecution,
        claimFence: claimed.fence,
        claimWorkerId: claimed.workerId
      }, claimed);
      await updateProposalLifecycleFromExecutionOutbox(proposalRecords, options, updated);
      drained.push(updated);
      if (updated.status === "executed") {
        executed += 1;
      } else if (updated.status === "failed") {
        failed += 1;
      } else {
        rescheduled += 1;
      }
    }
  } finally {
    await Promise.all(heartbeats.map((heartbeat) => heartbeat.stop()));
  }
  return {
    ok: true,
    kind: "write_execution_outbox_drain",
    drainedAt: now.toISOString(),
    summary: {
      requested: selected.length,
      processed: drained.length,
      rescheduled,
      executed,
      failed,
      skipped: Math.max(0, selected.length - drained.length),
      realWriteEnabled: options.realWriteEnabled?.() ?? false,
      executorAttached: Boolean(options.executor || options.executorBindings?.length)
    },
    outbox: drained
  };
}

async function updateProposalLifecycleFromExecutionOutbox(
  proposalRecords: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord
): Promise<void> {
  if (outbox.status !== "executed" && outbox.status !== "failed") return;
  let proposal: WriteProposalRecord;
  try {
    proposal = await getVisibleProposal(proposalRecords, options, outbox.proposalId, actionWriteScope(outbox));
  } catch (error) {
    // Legacy durable outbox records may predate proposal lifecycle persistence.
    // Keep draining those records without fabricating a proposal to transition.
    if (isNotFoundError(error)) return;
    throw error;
  }
  const nextStatus = outbox.status;
  if (proposal.status === nextStatus) return;
  if (!["approved", "failed"].includes(proposal.status)) {
    throw new HttpRouteError(
      `proposal '${proposal.proposalId}' cannot transition from ${proposal.status} to ${nextStatus}`,
      409
    );
  }
  const updated: WriteProposalRecord = {
    ...proposal,
    status: nextStatus,
    blockedReason: nextStatus === "failed"
      ? outbox.blockedReason ?? "Governed write execution failed."
      : ""
  };
  await cacheAndPersistProposal(
    proposalRecords,
    options,
    updated,
    nextStatus === "executed"
      ? "governed_write.proposal.executed"
      : "governed_write.proposal.execution_failed",
    {
      status: nextStatus,
      outboxId: outbox.outboxId,
      executorName: outbox.executorExecution?.executorName,
      mutationSubmitted: outbox.executorExecution?.mutationSubmitted === true,
      blockedReason: outbox.blockedReason
    }
  );
}

export async function retryExecutionOutbox(
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outboxId: string,
  request: WriteExecutionOutboxRetryRequest,
  filters: ProposalScope
): Promise<WriteExecutionOutboxRetryResponse> {
  if (!request.reason?.trim()) {
    throw new HttpRouteError("reason is required", 400);
  }
  const outbox = await getVisibleOutbox(outboxRecords, options, outboxId, filters);
  if (!outbox) {
    throw new HttpRouteError(`write execution outbox '${outboxId}' was not found`, 404);
  }
  if (outbox.status !== "failed") {
    throw new HttpRouteError("only failed write execution outbox records can be retried manually", 409);
  }
  if (hasPartialMultiRecordCompletion(outbox)) {
    throw new HttpRouteError(
      "partially completed multi-record writes cannot be retried in place; reconcile the immutable per-record results and submit a new compensating proposal",
      409
    );
  }
  if (outboxRequiresExternalReview(outbox) && request.externalReviewConfirmed !== true) {
    throw new HttpRouteError("externalReviewConfirmed is required before retrying a submitted external mutation failure", 400);
  }
  const retriedAt = new Date().toISOString();
  const updated: WriteExecutionOutboxRecord = {
    ...outbox,
    status: "ready_for_retry",
    updatedAt: retriedAt,
    nextRetryAt: retriedAt,
    maxAttempts: Math.max(outbox.maxAttempts, outbox.attempt + 1),
    blockedReason: `Manual retry requested: ${request.reason.trim()}`
  };
  await cacheAndPersistExecutionOutbox(outboxRecords, options, updated, "governed_write.execution_outbox.manual_retry_requested", {
    outboxStatus: updated.status,
    attempt: updated.attempt,
    maxAttempts: updated.maxAttempts,
    nextRetryAt: updated.nextRetryAt,
    blockedReason: updated.blockedReason,
    reason: request.reason.trim(),
    externalReviewConfirmed: request.externalReviewConfirmed === true
  });
  return {
    ok: true,
    kind: "write_execution_outbox_retry",
    retriedAt,
    outbox: updated
  };
}

function hasPartialMultiRecordCompletion(outbox: WriteExecutionOutboxRecord): boolean {
  const preview = outbox.executorExecution?.responsePreview;
  if (!preview || typeof preview !== "object" || Array.isArray(preview)) return false;
  const summary = (preview as Record<string, unknown>).summary;
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return false;
  const values = summary as Record<string, unknown>;
  return typeof values.requested === "number"
    && values.requested > 1
    && typeof values.completed === "number"
    && values.completed > 0
    && typeof values.blocked === "number"
    && values.blocked > 0;
}

export async function revertExecutionOutbox(
  proposalRecords: Map<string, WriteProposalRecord>,
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  outboxId: string,
  request: WriteExecutionRevertRequest,
  filters: ProposalScope,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<WriteExecutionRevertResponse> {
  if (request.attestation !== "revert_as_current_principal") {
    throw new HttpRouteError("verified principal revert attestation is required", 400);
  }
  const actor = filters?.actor?.trim();
  if (!actor) throw new HttpRouteError("verified Action submitter identity is required", 403);
  const outbox = await getVisibleOutbox(outboxRecords, options, outboxId, filters);
  if (!outbox) throw new HttpRouteError(`write execution outbox '${outboxId}' was not found`, 404);
  const proposal = await getVisibleProposal(proposalRecords, options, outbox.proposalId, filters);
  const requester = outbox.requestedBy ?? proposal.requestedBy;
  if (!requester || !samePrincipal(actor, requester)) {
    throw new HttpRouteError("only the verified principal who applied the Action can revert it", 403);
  }
  if (outbox.status === "reverted" && proposal.status === "reverted" && outbox.executorRevert) {
    return {
      ok: true,
      kind: "write_execution_revert",
      revertedAt: outbox.executorRevert.revertedAt,
      proposal,
      outbox,
      result: outbox.executorRevert
    };
  }
  if (outbox.status !== "executed" || proposal.status !== "executed") {
    throw new HttpRouteError("only a successfully executed Action can be reverted", 409);
  }
  const actionType = (options.actionTypes?.() ?? []).find((candidate) =>
    candidate.id === (outbox.actionTypeId ?? proposal.actionTypeId ?? proposal.operation)
  );
  if (!outbox.revertPolicy?.enabledAtSubmission) {
    throw new HttpRouteError("Action revert was not enabled when this Action was submitted", 409);
  }
  if (!actionType?.revertButtonAfterSubmission) {
    throw new HttpRouteError("Action revert is no longer enabled for this Action type", 409);
  }
  if (outbox.revertPolicy.actionTypeVersion
    && actionType.version !== outbox.revertPolicy.actionTypeVersion) {
    throw new HttpRouteError(
      "Action type changed after submission; revert eligibility cannot be proven against the original configuration",
      409
    );
  }
  const executor = governedWriteExecutorFor(options, outbox)?.executor;
  if (!outbox.revertPolicy.executorSupportedAtExecution || !executor?.revert) {
    throw new HttpRouteError("the governed write executor does not support Action reverts", 501);
  }
  if (outbox.executorExecution?.executorName && outbox.executorExecution.executorName !== executor.name) {
    throw new HttpRouteError("the executor that applied this Action is not the executor currently bound for revert", 409);
  }
  const result = await executor.revert(outbox, {
    actor,
    ...(request.reason?.trim() ? { reason: request.reason.trim() } : {}),
    ...(executionOptions.signal ? { signal: executionOptions.signal } : {})
  });
  if (result.sideEffectsReverted !== false) {
    throw new HttpRouteError("Action revert executors must not claim to revert notifications or webhook side effects", 500);
  }
  if (!result.ok || !result.reverted || !result.versionCheck.supported || !result.versionCheck.latestEditVerified) {
    const blockers = [
      ...result.blockers,
      ...(!result.versionCheck.supported ? ["object version checks are unavailable"] : []),
      ...(!result.versionCheck.latestEditVerified ? ["the Action is not proven to be the latest object edit"] : [])
    ];
    throw new HttpRouteError(`Action revert blocked: ${blockers.join("; ") || "executor declined revert"}`, 409);
  }
  const revertedOutbox: WriteExecutionOutboxRecord = {
    ...outbox,
    status: "reverted",
    updatedAt: result.revertedAt,
    blockedReason: undefined,
    executorRevert: result
  };
  await cacheAndPersistExecutionOutbox(
    outboxRecords,
    options,
    revertedOutbox,
    "governed_write.execution_outbox.reverted",
    {
      outboxStatus: revertedOutbox.status,
      revertedAt: result.revertedAt,
      revertedBy: actor,
      executorName: result.executorName,
      latestEditVerified: result.versionCheck.latestEditVerified,
      sideEffectsReverted: false,
      reason: request.reason?.trim()
    }
  );
  const revertedProposal: WriteProposalRecord = {
    ...proposal,
    status: "reverted",
    blockedReason: ""
  };
  await cacheAndPersistProposal(
    proposalRecords,
    options,
    revertedProposal,
    "governed_write.proposal.reverted",
    {
      status: "reverted",
      outboxId,
      revertedAt: result.revertedAt,
      revertedBy: actor,
      latestEditVerified: true,
      sideEffectsReverted: false
    }
  );
  return {
    ok: true,
    kind: "write_execution_revert",
    revertedAt: result.revertedAt,
    proposal: revertedProposal,
    outbox: revertedOutbox,
    result
  };
}

function outboxEligibleForDrain(
  outbox: WriteExecutionOutboxRecord,
  now: Date,
  force: boolean
): boolean {
  if (!["waiting_executor", "ready_for_retry"].includes(outbox.status)) return false;
  if (force) return true;
  return !outbox.nextRetryAt || outbox.nextRetryAt <= now.toISOString();
}

export function samePrincipal(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left?.trim() && right?.trim() && left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase());
}

interface ProposalExecutorReadiness {
  ok: boolean;
  blockers: string[];
  warnings: string[];
  checks: string[];
  pathNote: string;
  dryRunNoMutationReason: string;
}

export function buildDryRunResponse(
  proposal: WriteProposalRecord,
  readiness: ProposalExecutorReadiness
): WriteDryRunResponse {
  const createdAt = new Date().toISOString();
  const blockedReason = dryRunBlockedReason(readiness);
  return {
    proposalId: proposal.proposalId,
    createdAt,
    mode: "dry_run",
    ...(proposal.executionTarget ? { executionTarget: proposal.executionTarget } : {}),
    ...(proposal.targetValidation ? { targetValidation: proposal.targetValidation } : {}),
    ok: readiness.ok,
    ...(blockedReason ? { blockedReason } : {}),
    validation: validationSummary(readiness.ok, dryRunSummary(readiness)),
    steps: proposal.actions.map((action) => dryRunStep(action, true, readiness)),
    audit: { written: true }
  };
}

export function buildExecutionResponse(
  proposal: WriteProposalRecord,
  readiness: ProposalExecutorReadiness,
  outbox: WriteExecutionOutboxRecord
): WriteExecutionResponse {
  const blockedReason = outbox.blockedReason
    ?? "Real write executor is not attached; external mutation remains blocked.";
  return {
    proposalId: proposal.proposalId,
    createdAt: outbox.createdAt,
    mode: "execute",
    ...(proposal.executionTarget ? { executionTarget: proposal.executionTarget } : {}),
    ...(proposal.targetValidation ? { targetValidation: proposal.targetValidation } : {}),
    ok: false,
    realWriteEnabled: outbox.realWriteEnabled,
    executed: false,
    blockedReason,
    validation: validationSummary(false, blockedReason),
    steps: proposal.actions.map((action) => dryRunStep(action, true, readiness)),
    audit: { written: true },
    result: {
      outbox,
      ...(outbox.executorDryRun ? { executorDryRun: outbox.executorDryRun } : {}),
      ...(outbox.executorExecution ? { executorExecution: outbox.executorExecution } : {})
    }
  };
}

export function buildExecutionOutboxRecord(
  proposal: WriteProposalRecord,
  request: WriteExecutionRequest,
  readiness: ProposalExecutorReadiness,
  options: PlatformWriteProposalServicesOptions,
  executorDryRun: WriteExecutorDryRunResult | undefined,
  outboxId = actionExecutionOutboxId(proposal)
): WriteExecutionOutboxRecord {
  const now = new Date();
  const createdAt = now.toISOString();
  const approved = proposal.status === "approved";
  const secretProvided = Boolean(request.approvalSecret?.trim());
  const realWriteEnabled = realWriteEnabledForProposal(proposal, options);
  const executorBinding = governedWriteExecutorFor(options, proposal);
  const executorAttached = Boolean(executorBinding);
  const actionType = (options.actionTypes?.() ?? []).find((candidate) =>
    candidate.id === (proposal.actionTypeId ?? proposal.operation)
  );
  const sideEffectPlan = actionExecutionSideEffectPlan(actionType, proposal.branchContext);
  const branchSideEffects = actionBranchSideEffectEvidence(actionType, proposal.branchContext);
  const blockedReason = !approved
    ? "Proposal must be approved before execution."
    : !secretProvided
      ? "approvalSecret is required"
      : !readiness.ok
        ? `Executor readiness failed: ${readiness.blockers.join("; ")}`
        : !executorAttached
          ? "Real write executor is not attached; external mutation remains blocked."
          : !realWriteEnabled
            ? realWriteDisabledReason(proposal)
            : executorDryRun?.ok === false
              ? `Executor dry-run failed: ${executorDryRun.blockers.join("; ")}`
              : "Real write executor dry-run is attached; mutation execution remains blocked until executor execution is implemented.";
  const status = !approved || !secretProvided || !readiness.ok || executorDryRun?.ok === false
    ? "blocked"
    : executorAttached && !realWriteEnabled
      ? "waiting_enablement"
      : "waiting_executor";
  return {
    outboxId,
    proposalId: proposal.proposalId,
    ...(proposal.requestedBy ? { requestedBy: proposal.requestedBy } : {}),
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
    ...(proposal.resourceType ? { resourceType: proposal.resourceType } : {}),
    ...(proposal.organizationId ? { organizationId: proposal.organizationId } : {}),
    ...(proposal.spaceId ? { spaceId: proposal.spaceId } : {}),
    operation: proposal.operation,
    ...(proposal.actionTypeId ? { actionTypeId: proposal.actionTypeId } : {}),
    ...(proposal.actionTypeVersion ? { actionTypeVersion: proposal.actionTypeVersion } : {}),
    ...(proposal.branchContext ? { branchContext: structuredClone(proposal.branchContext) } : {}),
    ...(proposal.executorBinding ? { executorBinding: structuredClone(proposal.executorBinding) } : {}),
    ...(proposal.realWriteEnvironmentFlag
      ? { realWriteEnvironmentFlag: proposal.realWriteEnvironmentFlag }
      : {}),
    status,
    attempt: 1,
    maxAttempts: WRITE_EXECUTION_MAX_ATTEMPTS,
    createdAt,
    updatedAt: createdAt,
    ...(status === "waiting_executor" ? { nextRetryAt: new Date(now.getTime() + WRITE_EXECUTION_RETRY_DELAY_MS).toISOString() } : {}),
    blockedReason,
    readinessBlockers: readiness.blockers,
    readinessWarnings: readiness.warnings,
    realWriteEnabled,
    executorAttached,
    ...(sideEffectPlan ? { sideEffectPlan } : {}),
    ...(branchSideEffects ? { branchSideEffects } : {}),
    revertPolicy: {
      enabledAtSubmission: actionType?.revertButtonAfterSubmission === true,
      ...(actionType?.version ? { actionTypeVersion: actionType.version } : {}),
      executorSupportedAtExecution: typeof executorBinding?.executor.revert === "function",
      sideEffectsReverted: false
    },
    ...(executorDryRun ? { executorDryRun } : {})
  };
}

export function actionExecutionOutboxId(proposal: WriteProposalRecord): string {
  const identity = [
    proposal.organizationId ?? "",
    proposal.spaceId ?? "",
    proposal.projectId ?? "",
    proposal.proposalId
  ].join("\n");
  return `outbox-${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`;
}

export async function runExecutorDryRun(
  options: PlatformWriteProposalServicesOptions,
  proposal: WriteProposalRecord,
  readiness: ProposalExecutorReadiness,
  executionOptions?: PlatformWriteExecutionOptions
): Promise<WriteExecutorDryRunResult | undefined> {
  const executor = governedWriteExecutorFor(options, proposal)?.executor;
  if (!executor || !readiness.ok) return undefined;
  return executor.dryRun(proposal, executionOptions);
}

function realWriteEnabledForProposal(
  proposal: WriteProposalRecord,
  options: PlatformWriteProposalServicesOptions
): boolean {
  const binding = governedWriteExecutorFor(options, proposal);
  if (binding?.realWriteEnabled) return binding.realWriteEnabled();
  if (options.realWriteEnabled) return options.realWriteEnabled();
  const actionType = (options.actionTypes?.() ?? []).find((action) => action.id === proposal.actionTypeId || action.id === proposal.operation);
  const flag = proposal.realWriteEnvironmentFlag ?? actionType?.realWriteEnvironmentFlag;
  return Boolean(flag && process.env[flag] === "true");
}

function realWriteDisabledReason(proposal: WriteProposalRecord): string {
  return proposal.actionTypeId
    ? `Real write environment flag for ${proposal.actionTypeId} is not enabled; external mutation remains blocked.`
    : "Real write environment flag is not enabled; external mutation remains blocked.";
}

function dryRunStep(
  action: WriteProposalAction,
  blocked: boolean,
  readiness: ProposalExecutorReadiness
): DryRunStep {
  return {
    id: action.id,
    label: action.label,
    method: "POST",
    endpoint: action.endpoint ?? "proposal-only",
    target: action.target,
    blocked,
    ...(action.payloadPreview !== undefined ? { payloadPreview: action.payloadPreview } : {}),
    notes: [
      readiness.pathNote,
      "No external write request was sent.",
      ...readiness.checks,
      ...readiness.warnings.map((warning) => `Warning: ${warning}`),
      ...readiness.blockers.map((blocker) => `Blocked: ${blocker}`)
    ]
  };
}

function validationSummary(ok: boolean, summary: string): DryRunValidation {
  return {
    ok,
    checkedAt: new Date().toISOString(),
    summary
  };
}

export function proposalExecutorReadiness(
  proposal: WriteProposalRecord,
  actionTypes: ActionTypeDefinition[],
  executor: PlatformGovernedWriteExecutor | undefined
): ProposalExecutorReadiness {
  const actionType = actionTypes.find((action) => action.id === proposal.actionTypeId || action.id === proposal.operation);
  const executorAttached = Boolean(executor);
  const blockers: string[] = [];
  const warnings: string[] = [];
  const checks: string[] = [];
  checks.push("Checked governed write executor readiness.");
  if (!actionType) {
    warnings.push("ActionType definition was not available for this proposal.");
  } else {
    const functionBatchItems = proposal.functionBatch?.items;
    if (functionBatchItems) {
      for (const item of functionBatchItems) {
        for (const parameter of actionType.parameters) {
          const value = item.parameters[parameter.id];
          if (parameter.required && parameterValueMissing(value)) {
            blockers.push(`Function batch item '${item.itemId}' is missing required parameter '${parameter.id}'.`);
          }
          if (value !== undefined && parameter.enumValues?.length && typeof value === "string" && !parameter.enumValues.includes(value)) {
            blockers.push(`Function batch item '${item.itemId}' has invalid value '${value}' for '${parameter.id}'; expected one of ${parameter.enumValues.join(", ")}.`);
          }
        }
      }
    } else {
      for (const parameter of actionType.parameters) {
        const value = readinessParameterValue(proposal, parameter.id, executor);
        if (parameter.required && parameterValueMissing(value)) {
          blockers.push(`Missing required parameter '${parameter.id}'.`);
        }
        if (value !== undefined && parameter.enumValues?.length && typeof value === "string" && !parameter.enumValues.includes(value)) {
          blockers.push(`Invalid value '${value}' for '${parameter.id}'; expected one of ${parameter.enumValues.join(", ")}.`);
        }
      }
    }
    if (actionType.executionMode === "proposal_only") {
      checks.push("ActionType is proposal-only; real execution requires a separate executor.");
    } else if (actionType.executionMode === "executor_v0" && actionType.executor?.supported && executorAttached) {
      checks.push(`ActionType executor ${actionType.executor.name} supports governed dry-run/outbox execution.`);
    } else if (actionType.executionMode === "executor_v0" && actionType.executor?.supported) {
      checks.push(`ActionType executor ${actionType.executor.name} is declared but not attached to this service instance.`);
    }
    if (actionType.approvalRequired) {
      checks.push("ActionType requires approval before execution.");
    }
  }
  const sourceReadiness = executor?.readiness?.(proposal);
  blockers.push(...sourceReadiness?.blockers ?? []);
  warnings.push(...sourceReadiness?.warnings ?? []);
  checks.push(...sourceReadiness?.checks ?? []);
  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    checks,
    pathNote: actionType?.executionMode === "executor_v0" && actionType.executor?.supported && executorAttached
      ? "Executor-backed governed write path."
      : "Proposal-only governed write path.",
    dryRunNoMutationReason: actionType?.executionMode === "executor_v0" && actionType.executor?.supported && executorAttached
      ? "Executor dry-run completed without external mutation."
      : "Dry-run is proposal-only; no external mutation was executed."
  };
}

function dryRunSummary(readiness: ProposalExecutorReadiness): string {
  if (readiness.ok) {
    return "Executor readiness checks passed; dry-run did not call the external write endpoint.";
  }
  return `Executor readiness blocked dry-run: ${readiness.blockers.join("; ")}`;
}

export function dryRunBlockedReason(readiness: ProposalExecutorReadiness): string | undefined {
  return readiness.ok
    ? readiness.dryRunNoMutationReason
    : `Executor readiness failed: ${readiness.blockers.join("; ")}`;
}

function parameterValueMissing(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

function readinessParameterValue(
  proposal: WriteProposalRecord,
  key: string,
  executor: PlatformGovernedWriteExecutor | undefined
): unknown {
  const value = proposal.parameters?.[key];
  if (!parameterValueMissing(value)) return value;
  return executor?.parameterValue?.(proposal, key);
}
