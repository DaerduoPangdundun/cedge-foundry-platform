import {authorizeProposalActionRuntime, currentProposalActionDefinition, proposalPluginRuntimeAuthority, type InternalWriteProposalRecord} from "../registry/action_runtime_authority.js";
import { ActionDefinitionChangedError, actionDefinitionSha256, assertActionDefinitionPin } from "../registry/action_definition_pin.js";
import {actionEvidenceOrigin} from "../authority/action_evidence_origin.js";
import { createHash } from "node:crypto";
import { writeExecutionOutboxRequiresExternalReview } from "#shared/actions";
import type {
  ActionTypeDefinition,
  DryRunStep,
  DryRunValidation,
  WriteDryRunResponse,
  WriteExecutorDryRunResult,
  WriteExecutionOutboxDrainRequest,
  WriteExecutionOutboxDrainResponse,
  WriteExecutionOutboxInterruptedDispatch,
  WriteExecutionOutboxRetryRequest,
  WriteExecutionOutboxRetryResponse,
  WriteExecutionOutboxRecord,
  WriteExecutionRequest,
  WriteExecutionResponse,
  WriteProposalAction,
  WriteProposalRecord
} from "#shared/actions";
import type { AgentRiskLevel } from "#shared";
import type { PlatformPersistenceRecordCursor } from "../../core/persistence/platform_persistence_primitives.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import {
  actionBranchSideEffectEvidence,
  actionExecutionSideEffectPlan,
  drainExecutionOutboxRecord
} from "./write_proposal_side_effects.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import {
  actionWriteScope,
  boundedLimit,
  cacheAndPersistExecutionOutbox,
  claimOutboxForDrain,
  getVisibleOutbox,
  isCompleteClaimFence,
  optionalVisibleProposal,
  listTerminalOutboxForProposalRecovery,
  alignedTerminalOutboxesForProposalRecovery,
  proposalNamespace,
  startWriteExecutionOutboxClaimHeartbeat
} from "./write_proposal_repository.js";
import { governedWriteExecutorFor } from "./write_proposal_executor_registry.js";
import { reconcileCompletedProposal } from "./write_proposal_receipt.js";
import { withExecutionOutboxMutationLock } from "./write_proposal_locks.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformWriteProposalServicesOptions
} from "./write_proposal_service.js";
import type { PlatformWriteExecutionOptions } from "../../core/runtime/platform_runtime_services.js";

type ProposalScope = Parameters<import("../../core/runtime/platform_runtime_services.js").PlatformWriteProposalService["list"]>[1] | undefined;

const WRITE_EXECUTION_MAX_ATTEMPTS = 3;
const TERMINAL_RECOVERY_PAGE_SIZE = 200;

interface TerminalRecoverySweep {
  before?: PlatformPersistenceRecordCursor;
  running: boolean;
}

const terminalRecoverySweeps = new WeakMap<
  Map<string, WriteExecutionOutboxRecord>, Map<string, TerminalRecoverySweep>
>();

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
  const drainSignal = executionOptions.signal;
  if (!drainSignal?.aborted) await recoverTerminalProposals(proposalRecords, outboxRecords, options, tenantFilters, drainSignal);
  const now = new Date();
  const selected = drainSignal?.aborted ? [] : await claimOutboxForDrain(outboxRecords, options, limit, now, request.force === true, tenantFilters);
  const heartbeats = selected.map((claimed) =>
    startWriteExecutionOutboxClaimHeartbeat(options, claimed, tenantFilters)
  );
  const undispatched = new Set(heartbeats);
  const drained: WriteExecutionOutboxRecord[] = [];
  let rescheduled = 0;
  let executed = 0;
  let failed = 0;
  let drainFailure: { error: unknown } | undefined;
  try {
    for (const heartbeat of heartbeats) {
      if (drainSignal?.aborted) break;
      let claimed = heartbeat.current();
      if (heartbeat.lostLease()) {
        await heartbeat.stop();
        continue;
      }
      const outbox = claimed.outbox;
      const previousDispatch = "interruptedDispatch" in claimed ? claimed.interruptedDispatch : undefined;
      const signal = drainSignal
        ? AbortSignal.any([drainSignal, heartbeat.signal])
        : heartbeat.signal;
      let updated: WriteExecutionOutboxRecord;
      let dispatchStarted = false;
      let dispatchEvidence: WriteExecutionOutboxInterruptedDispatch | undefined;
      try {
        if (previousDispatch) {
          updated = interruptedDispatchOutcome(outbox, previousDispatch);
        } else {
          const proposal = await optionalVisibleProposal(proposalRecords, options, outbox.proposalId, actionWriteScope(outbox));
          if (signal.aborted) continue;
          updated = await drainExecutionOutboxRecord(
            outbox, proposal, governedWriteExecutorFor(options, outbox)?.executor, options, new Date(),
            { ...executionOptions, signal }, async () => {
              if (!dispatchStarted) signal.throwIfAborted();
              const evidence = await heartbeat.confirmActive(!dispatchStarted);
              if (dispatchStarted) return;
              signal.throwIfAborted();
              dispatchEvidence = evidence;
              dispatchStarted = true;
              undispatched.delete(heartbeat);
            }
          );
        }
      } catch (error) {
        if (signal.aborted && !dispatchStarted) continue;
        if (heartbeat.lostLease()) continue;
        const status=(error as {status?:number})?.status;
        if(!status || ![403,404,409].includes(status))throw error;
        const blocker = error instanceof ActionDefinitionChangedError ? error.message : "Current proposal authority rejected execution.";
        const checkedAt = new Date().toISOString();
        updated = {
          ...outbox,
          status: "failed",
          nextRetryAt: undefined,
          updatedAt: checkedAt,
          blockedReason: blocker,
          ...(dispatchEvidence ? { interruptedDispatch: dispatchEvidence } : {}),
          executorExecution: {
            ok: false,
            executed: false,
            executedAt: checkedAt,
            executorName: outbox.executorBinding?.name ?? "unavailable",
            operation: outbox.operation,
            mutationSubmitted: dispatchStarted,
            retryable: false,
            blockers: [blocker],
            warnings: dispatchStarted ? ["An executor may have started; external effects require reconciliation."] : []
          }
        };
      }
      if (signal.aborted && !dispatchStarted) continue;
      if (heartbeat.lostLease()) continue;
      claimed = heartbeat.current();
      try {
        await cacheAndPersistExecutionOutbox(outboxRecords, options, updated, "governed_write.execution_outbox.drained", {
          outboxStatus: updated.status,
          attempt: updated.attempt,
          maxAttempts: updated.maxAttempts,
          nextRetryAt: updated.nextRetryAt,
          blockedReason: updated.blockedReason,
          realWriteEnabled: updated.realWriteEnabled,
          executorAttached: updated.executorAttached,
          executorExecution: updated.executorExecution,
          ...(updated.interruptedDispatch ? { interruptedDispatch: updated.interruptedDispatch } : {}),
          claimFence: claimed.fence,
          claimWorkerId: claimed.workerId
        }, claimed);
      } finally {
        await heartbeat.stop();
      }
      undispatched.delete(heartbeat);
      await reconcileCompletedProposal(proposalRecords, outboxRecords, options, updated);
      drained.push(updated);
      if (updated.status === "executed") {
        executed += 1;
      } else if (updated.status === "failed") {
        failed += 1;
      } else {
        rescheduled += 1;
      }
    }
  } catch (error) {
    drainFailure = { error };
    throw error;
  } finally {
    await Promise.all(heartbeats.map((heartbeat) => heartbeat.stop()));
    const claims = [...undispatched].flatMap(heartbeat => {
      const claim = heartbeat.current();
      return !heartbeat.lostLease() && isCompleteClaimFence(claim)
        ? [{ outboxId: claim.outbox.outboxId, workerId: claim.workerId, leaseToken: claim.leaseToken, fence: claim.fence }]
        : [];
    });
    if (claims.length) {
      try {
        await options.persistence?.releaseWriteExecutionOutboxClaims?.(proposalNamespace(options), tenantFilters, claims);
      } catch (error) {
        if (drainFailure) throw new AggregateError([drainFailure.error, error], "Outbox drain and undispatched claim release both failed");
        throw error;
      }
    }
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

function interruptedDispatchOutcome(
  outbox: WriteExecutionOutboxRecord,
  interruptedDispatch: WriteExecutionOutboxInterruptedDispatch
): WriteExecutionOutboxRecord {
  return {
    ...outbox,
    status: "failed",
    attempt: outbox.attempt + 1,
    nextRetryAt: undefined,
    updatedAt: new Date().toISOString(),
    blockedReason: "The previous dispatch ended without a confirmed outcome. Verify the external state before retrying.",
    interruptedDispatch
  };
}

async function recoverTerminalProposals(
  proposalRecords: Map<string, WriteProposalRecord>,
  outboxRecords: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  scope: NonNullable<ProposalScope>,
  signal?: AbortSignal
): Promise<void> {
  let sweeps = terminalRecoverySweeps.get(outboxRecords);
  if (!sweeps) {
    sweeps = new Map();
    terminalRecoverySweeps.set(outboxRecords, sweeps);
  }
  const key = JSON.stringify([
    proposalNamespace(options), scope.organizationId, scope.spaceId, scope.projectId, scope.resourceId, scope.resourceType,
    scope.actionTypeIds, scope.objectFocus, scope.parameterEquals, scope.before
  ]);
  const sweep = sweeps.get(key) ?? { running: false };
  if (sweep.running) return;
  sweep.running = true;
  sweeps.set(key, sweep);
  try {
    const page = await listTerminalOutboxForProposalRecovery(
      outboxRecords, options, TERMINAL_RECOVERY_PAGE_SIZE, scope, sweep.before
    );
    if (signal?.aborted) return;
    let aligned: ReadonlySet<WriteExecutionOutboxRecord> = new Set();
    try {
      aligned = await alignedTerminalOutboxesForProposalRecovery(proposalRecords, options, page.map(row => row.outbox));
    } catch (error) {
      // A denied preflight leaves the fresh receipt checks to handle individual rows.
      if (![403, 404, 409].includes((error as { status?: number }).status ?? 0)) throw error;
    }
    for (const { outbox, cursor } of page) {
      if (signal?.aborted) return;
      // Continue toward older rows even if this record's reconciliation fails.
      sweep.before = cursor;
      if (aligned.has(outbox)) continue;
      await reconcileCompletedProposal(proposalRecords, outboxRecords, options, outbox);
    }
    // Newer outcomes are picked up when the next sweep starts.
    if (page.length < TERMINAL_RECOVERY_PAGE_SIZE) delete sweep.before;
  } finally {
    sweep.running = false;
    if (!sweep.before) sweeps.delete(key);
  }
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
  return withExecutionOutboxMutationLock(outboxRecords, options, outboxId, filters, async () => {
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
    if (writeExecutionOutboxRequiresExternalReview(outbox) && request.externalReviewConfirmed !== true) {
      throw new HttpRouteError("externalReviewConfirmed is required before retrying a submitted external mutation failure", 400);
    }
    const retriedAt = new Date().toISOString();
    const updated: WriteExecutionOutboxRecord = {
      ...outbox,
      status: "ready_for_retry",
      interruptedDispatch: undefined,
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
      ...(outbox.interruptedDispatch ? { interruptedDispatch: outbox.interruptedDispatch } : {}),
      externalReviewConfirmed: request.externalReviewConfirmed === true
    });
    return {
      ok: true,
      kind: "write_execution_outbox_retry",
      retriedAt,
      outbox: updated
    };
  });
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

function outboxEligibleForDrain(
  outbox: WriteExecutionOutboxRecord,
  now: Date,
  force: boolean
): boolean {
  if (!["waiting_executor", "ready_for_retry"].includes(outbox.status)) return false;
  if (force) return true;
  return !outbox.nextRetryAt || outbox.nextRetryAt <= now.toISOString();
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

export async function buildExecutionOutboxRecord(
  proposal: WriteProposalRecord,
  request: WriteExecutionRequest,
  readiness: ProposalExecutorReadiness,
  options: PlatformWriteProposalServicesOptions,
  executorDryRun: WriteExecutorDryRunResult | undefined,
  outboxId = actionExecutionOutboxId(proposal)
): Promise<WriteExecutionOutboxRecord> {
  const now = new Date();
  const createdAt = now.toISOString();
  const approved = proposal.status === "approved";
  const secretProvided = Boolean(request.approvalSecret?.trim()) || request.attestation === "execute_as_current_principal";
  const realWriteEnabled = await realWriteEnabledForProposal(proposal, options);
  const executorBinding = governedWriteExecutorFor(options, proposal);
  const executorAttached = Boolean(executorBinding);
  await authorizeProposalActionRuntime(proposal, options);
  const actionType = await currentProposalActionDefinition(proposal, options) ?? undefined;
  assertActionDefinitionPin(proposal, actionType);
  const definitionPin = actionDefinitionSha256(proposal);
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
              : "Approved execution is queued for the attached executor.";
  const status = !approved || !secretProvided || !readiness.ok || executorDryRun?.ok === false
    ? "blocked"
    : executorAttached && !realWriteEnabled
      ? "waiting_enablement"
      : "waiting_executor";
  const outbox: WriteExecutionOutboxRecord & Pick<InternalWriteProposalRecord, "actionDefinitionSha256"> = {
    outboxId,
    ...(definitionPin ? { actionDefinitionSha256: definitionPin } : {}),
    ...(proposalPluginRuntimeAuthority(proposal) ? {pluginRuntimeAuthority: {...proposalPluginRuntimeAuthority(proposal)!}} : {}),
    ...(actionEvidenceOrigin(proposal)?{evidenceOriginAdmission:structuredClone(actionEvidenceOrigin(proposal)!)}:{}),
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
    ...(status === "waiting_executor" ? { nextRetryAt: createdAt } : {}),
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
  return outbox;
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
  await authorizeProposalActionRuntime(proposal, options);
  const result = await executor.dryRun(proposal, executionOptions);
  await authorizeProposalActionRuntime(proposal, options);
  return result;
}

async function realWriteEnabledForProposal(
  proposal: WriteProposalRecord,
  options: PlatformWriteProposalServicesOptions
): Promise<boolean> {
  const binding = governedWriteExecutorFor(options, proposal);
  if (binding?.realWriteEnabled) return binding.realWriteEnabled();
  if (options.realWriteEnabled) return options.realWriteEnabled();
  const actionType = (await options.actionTypes?.(proposal) ?? []).find((action) => action.id === proposal.actionTypeId || action.id === proposal.operation);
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

export async function proposalExecutorReadiness(
  proposal: WriteProposalRecord,
  actionTypes: ActionTypeDefinition[],
  executor: PlatformGovernedWriteExecutor | undefined
): Promise<ProposalExecutorReadiness> {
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
  const sourceReadiness = await executor?.readiness?.(proposal);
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
