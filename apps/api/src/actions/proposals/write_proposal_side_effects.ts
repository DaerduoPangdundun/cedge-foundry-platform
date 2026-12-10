import {authorizeProposalActionRuntime} from "../registry/action_runtime_authority.js";
import { ActionDefinitionChangedError, actionDefinitionSha256 } from "../registry/action_definition_pin.js";
import { createHash } from "node:crypto";
import { writeExecutionOutboxRequiresExternalReview } from "#shared/actions";
import { automaticIntakeExecutionBlockers } from "./automatic_intake_policy.js";
import type {
  ActionEffectDefinition,
  ActionSideEffectExecutionPhase,
  ActionSideEffectExecutionRecord,
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteExecutorExecutionResult,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { HttpRouteError } from "../../http/route_helpers.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformWriteProposalServicesOptions
} from "./write_proposal_service.js";
import type { PlatformWriteExecutionOptions } from "../../core/runtime/platform_runtime_services.js";
import { dispatchPendingActionPostEffects } from "./write_proposal_post_effects.js";
import {
  assertActionWritebackResponseContract,
  resolveActionWritebackResponseReferences
} from "../execution/action_writeback_response.js";

const WRITE_EXECUTION_RETRY_DELAY_MS = 15 * 60 * 1000;

interface CurrentOutboxExecutionIdentity {
  principal?: PlatformObjectSetPrincipal;
  requestedBy?: string;
  blockers: string[];
  retryable: boolean;
}

async function currentOutboxExecutionIdentity(
  outbox: WriteExecutionOutboxRecord,
  proposal: WriteProposalRecord | undefined,
  executor: PlatformGovernedWriteExecutor,
  executionOptions: PlatformWriteExecutionOptions
): Promise<CurrentOutboxExecutionIdentity> {
  const outboxRequester = outbox.requestedBy?.trim();
  const proposalRequester = proposal?.requestedBy?.trim();
  if (outboxRequester && proposalRequester && outboxRequester.toLowerCase() !== proposalRequester.toLowerCase()) {
    return {
      blockers: ["Governed write outbox requester does not match its immutable proposal requester."],
      retryable: false
    };
  }
  const requestedBy = outboxRequester ?? proposalRequester;
  if (!requestedBy) {
    return {
      blockers: ["Governed write outbox has no authoritative requester identity."],
      retryable: false
    };
  }
  if (!executionOptions.resolvePrincipal) {
    return {
      blockers: [`Governed write executor '${executor.name}' requires a current principal resolver before side effects or object mutation.`],
      retryable: true
    };
  }
  let principal: PlatformObjectSetPrincipal | null;
  try {
    principal = await executionOptions.resolvePrincipal(requestedBy, {
      projectId: outbox.projectId,
      resourceId: outbox.resourceId,
      resourceType: outbox.resourceType,
      organizationId: outbox.organizationId,
      spaceId: outbox.spaceId
    });
  } catch (error) {
    return {
      blockers: [`Current governed-write principal resolution failed: ${error instanceof Error ? error.message : String(error)}`],
      retryable: true
    };
  }
  const principalId = principal?.id?.trim();
  if (!principalId) {
    return {
      blockers: [`Governed write requester '${requestedBy}' is disabled, deleted, or unavailable in the current tenant.`],
      retryable: false
    };
  }
  if (principalId.toLowerCase() !== requestedBy.toLowerCase()) {
    return {
      blockers: [`Governed write requester '${requestedBy}' resolved to a different principal '${principalId}'.`],
      retryable: false
    };
  }
  return { principal: principal!, requestedBy, blockers: [], retryable: false };
}

export async function drainExecutionOutboxRecord(
  outbox: WriteExecutionOutboxRecord,
  proposal: WriteProposalRecord | undefined,
  executor: PlatformGovernedWriteExecutor | undefined,
  options: PlatformWriteProposalServicesOptions,
  now: Date,
  executionOptions: PlatformWriteExecutionOptions = {},
  beforeDispatch?: () => Promise<void>
): Promise<WriteExecutionOutboxRecord> {
  if (outbox.executorAttached && outbox.realWriteEnabled && executor?.execute) {
    return executeActionPipeline(outbox, proposal, executor, options, now, executionOptions, beforeDispatch);
  }
  return rescheduleExecutorMissingOutbox(outbox, now);
}

async function executeActionPipeline(
  outbox: WriteExecutionOutboxRecord,
  proposal: WriteProposalRecord | undefined,
  executor: PlatformGovernedWriteExecutor,
  options: PlatformWriteProposalServicesOptions,
  now: Date,
  executionOptions: PlatformWriteExecutionOptions,
  beforeDispatch?: () => Promise<void>
): Promise<WriteExecutionOutboxRecord> {
  try {
    const definitionPin = actionDefinitionSha256(outbox);
    if (definitionPin && (!proposal || actionDefinitionSha256(proposal) !== definitionPin)) {
      throw new ActionDefinitionChangedError();
    }
    if (proposal) await authorizeProposalActionRuntime(proposal, options);
    else if (options.actionRuntimeAuthority?.owns(outbox.actionTypeId ?? "")) throw new Error("Plugin proposal authority is unavailable");
  } catch (error) {
    if ((error as { status?: number })?.status === 503) throw error;
    return applyExecutorExecutionResult(outbox, {ok: false, executed: false, executedAt: now.toISOString(), executorName: executor.name,
      operation: outbox.operation, mutationSubmitted: false, retryable: false,
      blockers: [error instanceof ActionDefinitionChangedError ? error.message : "Current proposal authority rejected execution."], warnings: []}, now);
  }
  if (proposal?.approvalPolicy) {
    let blockers: string[];
    let retryable = false;
    try { blockers = await automaticIntakeExecutionBlockers(proposal, options); }
    catch { blockers = ["Automatic intake policy lookup is temporarily unavailable"]; retryable = true; }
    if (blockers.length) return applyExecutorExecutionResult(outbox, {
      ok: false, executed: false, executedAt: now.toISOString(), executorName: executor.name,
      operation: outbox.operation, mutationSubmitted: false, retryable, blockers, warnings: [],
    }, now);
  }
  const currentIdentity = await currentOutboxExecutionIdentity(outbox, proposal, executor, executionOptions);
  if (!currentIdentity.principal) {
    return applyExecutorExecutionResult(outbox, {
      ok: false,
      executed: false,
      executedAt: now.toISOString(),
      executorName: executor.name,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: currentIdentity.retryable,
      blockers: currentIdentity.blockers,
      warnings: []
    }, now);
  }
  const authorizedOutbox: WriteExecutionOutboxRecord = {
    ...outbox,
    requestedBy: currentIdentity.requestedBy
  };
  if (!proposal || !options.objectWriteAuthorizer) {
    return applyExecutorExecutionResult(outbox, {
      ok: false,
      executed: false,
      executedAt: now.toISOString(),
      executorName: executor.name,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: !options.objectWriteAuthorizer,
      blockers: [proposal
        ? "Governed object write authorization service is unavailable."
        : "Governed object write proposal is unavailable at execution time."],
      warnings: []
    }, now);
  }
  let objectAuthorization;
  try {
    objectAuthorization = await options.objectWriteAuthorizer(proposal, authorizedOutbox, currentIdentity.principal);
  } catch (error) {
    return applyExecutorExecutionResult(outbox, {
      ok: false,
      executed: false,
      executedAt: now.toISOString(),
      executorName: executor.name,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: true,
      blockers: [`Current object write authorization failed: ${error instanceof Error ? error.message : String(error)}`],
      warnings: []
    }, now);
  }
  if (objectAuthorization.blockers.length) {
    return applyExecutorExecutionResult(outbox, {
      ok: false,
      executed: false,
      executedAt: now.toISOString(),
      executorName: executor.name,
      operation: outbox.operation,
      mutationSubmitted: false,
      retryable: false,
      blockers: objectAuthorization.blockers,
      warnings: []
    }, now);
  }
  const authorizedExecutionOptions: PlatformWriteExecutionOptions = {
    ...executionOptions,
    currentPrincipal: currentIdentity.principal
  };
  let stagedOutbox = authorizedOutbox;
  const preEffects = outbox.sideEffectPlan?.preEffects
    ?? (outbox.sideEffectPlan?.writeback ? [outbox.sideEffectPlan.writeback] : []);
  for (const effect of preEffects) {
    const existing = successfulSideEffectExecution(stagedOutbox, effect.id, "pre_object_write");
    if (!existing) {
      const execution = await dispatchActionSideEffect(
        stagedOutbox,
        proposal,
        effect,
        "pre_object_write",
        options,
        authorizedExecutionOptions,
        beforeDispatch
      );
      stagedOutbox = appendSideEffectExecution(stagedOutbox, execution);
      if (!execution.ok) {
        return applyExecutorExecutionResult(stagedOutbox, {
          ok: false,
          executed: false,
          startedAt: execution.startedAt,
          executedAt: execution.completedAt,
          executorName: executor.name,
          operation: stagedOutbox.operation,
          mutationSubmitted: false,
          retryable: execution.retryable,
          ...(execution.externalReviewRequired ? { externalReviewRequired: true as const } : {}),
          blockers: execution.blockers.length
            ? execution.blockers
            : [`Action pre-write effect '${effect.id}' failed before object changes.`],
          warnings: execution.warnings
        }, now);
      }
      if (effect.kind === "schedule") {
        stagedOutbox = applyScheduleRunOutput(stagedOutbox, effect, execution);
      } else if (effect.kind === "webhook" && effect.webhook?.mode === "writeback") {
        stagedOutbox = applyWritebackOutput(stagedOutbox, effect, execution);
      }
    } else if (effect.kind === "schedule") {
      stagedOutbox = applyScheduleRunOutput(stagedOutbox, effect, existing);
    } else if (effect.kind === "webhook" && effect.webhook?.mode === "writeback") {
      stagedOutbox = applyWritebackOutput(stagedOutbox, effect, existing);
    }
  }

  const objectExecutionStartedAt = new Date().toISOString();
  await authorizeProposalActionRuntime(proposal, options);
  await beforeDispatch?.();
  const rawObjectExecution = await executor.execute!(stagedOutbox, {...authorizedExecutionOptions,authorizeMutation:async()=>{
    await authorizedExecutionOptions.authorizeMutation?.();
    await authorizeProposalActionRuntime(proposal, options);
    await beforeDispatch?.();
  }});
  try {await authorizeProposalActionRuntime(proposal, options,"receipt");} catch {
    // The executor may already have committed. Preserve uncertainty and block automatic replay or subsequent effects.
    const mayHaveCommitted = rawObjectExecution.mutationSubmitted || rawObjectExecution.executed || rawObjectExecution.externalReviewRequired;
    return applyExecutorExecutionResult(stagedOutbox, {ok: false, executed: false, executedAt: new Date().toISOString(), executorName: executor.name,
      operation: outbox.operation, mutationSubmitted: rawObjectExecution.mutationSubmitted, retryable: false,
      ...(mayHaveCommitted ? { externalReviewRequired: true as const } : {}),
      blockers: ["Action plugin authority changed during dispatch; reconcile the native effect before any further action."], warnings: []}, now);
  }
  const objectExecution: WriteExecutorExecutionResult = {
    ...rawObjectExecution,
    startedAt: rawObjectExecution.startedAt ?? objectExecutionStartedAt
  };
  let executedOutbox = applyExecutorExecutionResult(stagedOutbox, objectExecution, now);
  if (!objectExecution.ok || !objectExecution.executed) return executedOutbox;
  if (options.payloadCommitter && proposal) {
    const commitStartedAt = new Date().toISOString();
    try {
      await beforeDispatch?.();
      await options.payloadCommitter.commit(proposal, executedOutbox);
    } catch (error) {
      const completedAt = new Date().toISOString();
      return applyExecutorExecutionResult(executedOutbox, {
        ok: false,
        executed: false,
        startedAt: commitStartedAt,
        executedAt: completedAt,
        executorName: options.payloadCommitter.name,
        operation: executedOutbox.operation,
        mutationSubmitted: true,
        retryable: true,
        blockers: [
          `Action payload commit failed after the object write: ${
            error instanceof Error ? error.message : String(error)
          }`
        ],
        warnings: ["The object write is idempotent; retry the outbox to complete attachment and media persistence."]
      }, now);
    }
  }

  const postEffects = outbox.sideEffectPlan?.postEffects ?? [];
  const postExecutions = await dispatchPendingActionPostEffects(
    postEffects,
    (effect) => Boolean(successfulSideEffectExecution(executedOutbox, effect.id, "post_object_write")),
    (effect) => dispatchActionSideEffect(
      executedOutbox,
      proposal,
      effect,
      "post_object_write",
      options,
      authorizedExecutionOptions,
      beforeDispatch
    )
  );
  for (const execution of postExecutions) {
    executedOutbox = appendSideEffectExecution(executedOutbox, execution);
  }
  return executedOutbox;
}

async function dispatchActionSideEffect(
  outbox: WriteExecutionOutboxRecord,
  proposal: WriteProposalRecord | undefined,
  effect: ActionEffectDefinition,
  phase: ActionSideEffectExecutionPhase,
  options: PlatformWriteProposalServicesOptions,
  executionOptions: PlatformWriteExecutionOptions,
  beforeDispatch?: () => Promise<void>
): Promise<ActionSideEffectExecutionRecord> {
  const startedAt = new Date().toISOString();
  const failureVisibleToUser = phase === "pre_object_write";
  const attempt = 1 + (outbox.sideEffectExecutions ?? []).filter((execution) =>
    execution.effectId === effect.id && execution.phase === phase
  ).length;
  if (!proposal) {
    return {
      effectId: effect.id,
      effectKind: actionSideEffectKind(effect),
      phase,
      attempt,
      startedAt,
      completedAt: startedAt,
      status: "failed",
      ok: false,
      dispatcherName: options.sideEffectDispatcher?.name ?? "unconfigured",
      retryable: false,
      blockers: [`Proposal '${outbox.proposalId}' is unavailable for Action side-effect input resolution.`],
      warnings: [],
      failureVisibleToUser
    };
  }
  if (!options.sideEffectDispatcher) {
    return {
      effectId: effect.id,
      effectKind: actionSideEffectKind(effect),
      phase,
      attempt,
      startedAt,
      completedAt: startedAt,
      status: "failed",
      ok: false,
      dispatcherName: "unconfigured",
      retryable: false,
      blockers: [`No governed dispatcher is configured for Action ${effect.kind} '${effect.id}'.`],
      warnings: [],
      failureVisibleToUser
    };
  }
  const authorizeMutation = async () => {
    await executionOptions.authorizeMutation?.();
    await authorizeProposalActionRuntime(proposal, options);
    await beforeDispatch?.();
  };
  let dispatcherInvoked = false;
  try {
    await authorizeMutation();
    dispatcherInvoked = true;
    const result = await options.sideEffectDispatcher.dispatch(
      { effect, phase, proposal, outbox },
      { ...executionOptions, authorizeMutation }
    );
    return {
      ...result,
      effectId: effect.id,
      effectKind: actionSideEffectKind(effect),
      phase,
      attempt,
      startedAt,
      status: result.ok ? "succeeded" : "failed",
      failureVisibleToUser
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    return {
      effectId: effect.id,
      effectKind: actionSideEffectKind(effect),
      phase,
      attempt,
      startedAt,
      completedAt,
      status: "failed",
      ok: false,
      dispatcherName: options.sideEffectDispatcher.name,
      retryable: false,
      ...(dispatcherInvoked ? { externalReviewRequired: true as const } : {}),
      blockers: [error instanceof Error ? error.message : String(error)],
      warnings: [],
      failureVisibleToUser
    };
  }
}

function successfulSideEffectExecution(
  outbox: WriteExecutionOutboxRecord,
  effectId: string,
  phase: ActionSideEffectExecutionPhase
): ActionSideEffectExecutionRecord | undefined {
  return outbox.sideEffectExecutions?.find((execution) =>
    execution.effectId === effectId
    && execution.phase === phase
    && execution.status === "succeeded"
  );
}

function appendSideEffectExecution(
  outbox: WriteExecutionOutboxRecord,
  execution: ActionSideEffectExecutionRecord
): WriteExecutionOutboxRecord {
  return {
    ...outbox,
    sideEffectExecutions: [
      ...(outbox.sideEffectExecutions ?? []),
      execution
    ]
  };
}

function applyScheduleRunOutput(
  outbox: WriteExecutionOutboxRecord,
  effect: ActionEffectDefinition,
  execution: ActionSideEffectExecutionRecord
): WriteExecutionOutboxRecord {
  const output = execution.outputPreview;
  if (!output || typeof output !== "object" || Array.isArray(output)) {
    throw new HttpRouteError(`Action schedule '${effect.id}' returned no schedule run identity`, 500);
  }
  const record = output as Record<string, unknown>;
  const scheduleRunRid = typeof record.scheduleRunRid === "string"
    ? record.scheduleRunRid.trim()
    : "";
  const scheduleRid = typeof record.scheduleRid === "string"
    ? record.scheduleRid.trim()
    : "";
  if (!scheduleRunRid || !scheduleRid || scheduleRid !== effect.schedule?.scheduleRid) {
    throw new HttpRouteError(`Action schedule '${effect.id}' returned an invalid schedule run identity`, 500);
  }
  const scheduleRun = {
    effectId: effect.id,
    scheduleRid,
    scheduleRunRid,
    startedAt: execution.startedAt
  };
  return {
    ...outbox,
    ...(outbox.executorDryRun
      ? {
          executorDryRun: {
            ...outbox.executorDryRun,
            ...(outbox.executorDryRun.payloadPreview !== undefined
              ? {
                  payloadPreview: resolveScheduleRunRidReferences(
                    outbox.executorDryRun.payloadPreview,
                    effect.id,
                    scheduleRunRid
                  )
                }
              : {})
          }
        }
      : {}),
    scheduleRuns: [
      ...(outbox.scheduleRuns ?? []).filter((candidate) => candidate.effectId !== effect.id),
      scheduleRun
    ]
  };
}

function applyWritebackOutput(
  outbox: WriteExecutionOutboxRecord,
  effect: ActionEffectDefinition,
  execution: ActionSideEffectExecutionRecord
): WriteExecutionOutboxRecord {
  const output = execution.outputPreview;
  if (!output || typeof output !== "object" || Array.isArray(output)) {
    throw new HttpRouteError(`Action writeback webhook '${effect.id}' returned no execution result`, 500);
  }
  const webhookDispatch = (output as Record<string, unknown>).webhookDispatch;
  if (!webhookDispatch || typeof webhookDispatch !== "object" || Array.isArray(webhookDispatch)) {
    throw new HttpRouteError(`Action writeback webhook '${effect.id}' returned no dispatch result`, 500);
  }
  const dispatch = webhookDispatch as Record<string, unknown>;
  if (dispatch.dryRun !== false || typeof dispatch.statusCode !== "number"
    || dispatch.statusCode < 200 || dispatch.statusCode >= 300) {
    throw new HttpRouteError(`Action writeback webhook '${effect.id}' returned an invalid live response`, 500);
  }
  const responseBody = Object.hasOwn(dispatch, "responseBody")
    ? dispatch.responseBody
    : dispatch.declaredResponse;
  let resolvedPayloadPreview = outbox.executorDryRun?.payloadPreview;
  try {
    assertActionWritebackResponseContract(responseBody, effect.webhook?.outputSchema ?? []);
    if (resolvedPayloadPreview !== undefined) {
      resolvedPayloadPreview = resolveActionWritebackResponseReferences(
        resolvedPayloadPreview,
        effect.id,
        responseBody
      );
    }
  } catch (error) {
    throw new HttpRouteError(error instanceof Error ? error.message : String(error), 422);
  }
  return {
    ...outbox,
    sideEffectExecutions: (outbox.sideEffectExecutions ?? []).map((candidate) =>
      candidate.effectId === execution.effectId
      && candidate.phase === execution.phase
      && candidate.attempt === execution.attempt
        ? sanitizedWritebackExecution(candidate, effect, responseBody, dispatch)
        : candidate
    ),
    ...(outbox.executorDryRun?.payloadPreview !== undefined
      ? {
          executorDryRun: {
            ...outbox.executorDryRun,
            payloadPreview: resolvedPayloadPreview
          }
        }
      : {})
  };
}

function sanitizedWritebackExecution(
  execution: ActionSideEffectExecutionRecord,
  effect: ActionEffectDefinition,
  responseBody: unknown,
  dispatch: Record<string, unknown>
): ActionSideEffectExecutionRecord {
  const output = execution.outputPreview as Record<string, unknown>;
  const {
    responseBody: _responseBody,
    declaredResponse: _declaredResponse,
    ...dispatchMetadata
  } = dispatch;
  return {
    ...execution,
    outputPreview: {
      ...output,
      webhookDispatch: {
        ...dispatchMetadata,
        responseDigest: typeof dispatch.responseDigest === "string"
          ? dispatch.responseDigest
          : `sha256:${createHash("sha256").update(JSON.stringify(responseBody ?? null)).digest("hex")}`,
        declaredResponse: declaredWritebackResponse(
          responseBody,
          effect.webhook?.outputSchema ?? []
        )
      }
    }
  };
}

function declaredWritebackResponse(
  responseBody: unknown,
  outputs: NonNullable<NonNullable<ActionEffectDefinition["webhook"]>["outputSchema"]>
): Record<string, unknown> {
  const projected: Record<string, unknown> = {};
  for (const output of outputs) {
    const value = valueAtPath(responseBody, output.path);
    if (value === undefined) continue;
    setValueAtPath(projected, output.path, value);
  }
  return projected;
}

function valueAtPath(value: unknown, path: string[]): unknown {
  let current = value;
  for (const segment of path) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function setValueAtPath(target: Record<string, unknown>, path: string[], value: unknown): void {
  let current = target;
  for (const [index, segment] of path.entries()) {
    if (index === path.length - 1) {
      current[segment] = value;
      return;
    }
    const existing = current[segment];
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
}

function resolveScheduleRunRidReferences(
  value: unknown,
  effectId: string,
  scheduleRunRid: string
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => resolveScheduleRunRidReferences(item, effectId, scheduleRunRid));
  }
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if (
    record.kind === "action_schedule_run_rid"
    && record.scheduleEffectId === effectId
    && Object.keys(record).length === 2
  ) {
    return scheduleRunRid;
  }
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [
    key,
    resolveScheduleRunRidReferences(item, effectId, scheduleRunRid)
  ]));
}

function actionSideEffectKind(effect: ActionEffectDefinition): "webhook" | "notify" | "schedule" {
  if (effect.kind !== "webhook" && effect.kind !== "notify" && effect.kind !== "schedule") {
    throw new HttpRouteError(`Action effect '${effect.id}' is not a supported side effect`, 422);
  }
  return effect.kind;
}

function applyExecutorExecutionResult(
  outbox: WriteExecutionOutboxRecord,
  execution: WriteExecutorExecutionResult,
  now: Date
): WriteExecutionOutboxRecord {
  const updatedAt = now.toISOString();
  const baseOutbox = { ...outbox };
  delete baseOutbox.nextRetryAt;
  if (execution.ok && execution.executed) {
    return {
      ...baseOutbox,
      status: "executed",
      updatedAt,
      blockedReason: undefined,
      executorExecution: execution
    };
  }
  const attempt = outbox.attempt + 1;
  const requiresExternalReview = writeExecutionOutboxRequiresExternalReview({ ...outbox, executorExecution: execution });
  const exhausted = requiresExternalReview || !execution.retryable || attempt >= outbox.maxAttempts;
  return {
    ...baseOutbox,
    status: exhausted ? "failed" : "ready_for_retry",
    attempt,
    updatedAt,
    ...(exhausted ? {} : { nextRetryAt: new Date(now.getTime() + WRITE_EXECUTION_RETRY_DELAY_MS).toISOString() }),
    blockedReason: execution.blockers.join("; ") || "Governed write executor execution failed.",
    executorExecution: execution
  };
}

function rescheduleExecutorMissingOutbox(
  outbox: WriteExecutionOutboxRecord,
  now: Date
): WriteExecutionOutboxRecord {
  const attempt = outbox.attempt + 1;
  const exhausted = attempt >= outbox.maxAttempts;
  const nextRetryAt = new Date(now.getTime() + WRITE_EXECUTION_RETRY_DELAY_MS).toISOString();
  const baseOutbox = { ...outbox };
  if (exhausted) delete baseOutbox.nextRetryAt;
  return {
    ...baseOutbox,
    status: exhausted ? "failed" : "ready_for_retry",
    attempt,
    updatedAt: now.toISOString(),
    ...(exhausted ? {} : { nextRetryAt }),
    blockedReason: "Real write executor is not attached; external mutation remains blocked.",
    realWriteEnabled: false,
    executorAttached: false
  };
}

export function actionExecutionSideEffectPlan(
  actionType: ActionTypeDefinition | undefined,
  branchContext?: WriteProposalRecord["branchContext"]
): WriteExecutionOutboxRecord["sideEffectPlan"] {
  if (!actionType) return undefined;
  let sideEffects = actionType.effects.filter((effect) =>
    effect.kind === "webhook" || effect.kind === "notify" || effect.kind === "schedule"
  );
  if (branchContext) {
    sideEffects = sideEffects.flatMap((effect) => {
      if (effect.kind === "webhook" && actionType.branching?.webhooks !== "enabled") return [];
      if (effect.kind === "notify") {
        const mode = actionType.branching?.notifications ?? "disabled";
        if (mode === "disabled") return [];
        if (mode === "branch_owner" && effect.notification) {
          return [{
            ...effect,
            notification: {
              ...effect.notification,
              recipients: [{
                source: "static" as const,
                userIds: [branchContext.branchOwnerId]
              }]
            }
          }];
        }
      }
      return [effect];
    });
  }
  if (!sideEffects.length) return undefined;
  for (const effect of sideEffects) {
    if (effect.kind === "webhook" && (!effect.webhook?.webhookId.trim() || !effect.webhook.mode)) {
      throw new HttpRouteError(`Action webhook '${effect.id}' requires a governed webhookId and mode`, 422);
    }
    if (effect.kind === "notify" && (
      !effect.notification?.recipients.length
      || (!effect.notification.contentFunctionId && (!effect.notification.subject || !effect.notification.body))
    )) {
      throw new HttpRouteError(`Action notification '${effect.id}' requires recipients and content`, 422);
    }
    if (effect.kind === "schedule" && (
      !effect.schedule?.scheduleRid.trim()
      || !Array.isArray(effect.schedule.parameterMappings)
    )) {
      throw new HttpRouteError(
        `Action schedule '${effect.id}' requires a project-scoped schedule RID and parameter mappings`,
        422
      );
    }
  }
  const writebacks = sideEffects.filter((effect) =>
    effect.kind === "webhook" && effect.webhook?.mode === "writeback"
  );
  if (writebacks.length > 1) {
    throw new HttpRouteError("An Action can configure only one writeback webhook", 422);
  }
  return {
    ...(actionType.version ? { actionTypeVersion: actionType.version } : {}),
    ...(writebacks[0] ? { writeback: structuredClone(writebacks[0]) } : {}),
    preEffects: actionType.effects
      .filter((effect) =>
        sideEffects.some((candidate) => candidate.id === effect.id)
        && (
          effect.kind === "schedule"
          || (effect.kind === "webhook" && effect.webhook?.mode === "writeback")
        )
      )
      .map((effect) => structuredClone(
        sideEffects.find((candidate) => candidate.id === effect.id) ?? effect
      )),
    postEffects: sideEffects
      .filter((effect) => effect.kind !== "schedule" && effect.id !== writebacks[0]?.id)
      .map((effect) => structuredClone(effect))
  };
}

export function actionBranchSideEffectEvidence(
  actionType: ActionTypeDefinition | undefined,
  branchContext?: WriteProposalRecord["branchContext"]
): WriteExecutionOutboxRecord["branchSideEffects"] {
  if (!actionType || !branchContext) return undefined;
  const webhooksEnabled = actionType.branching?.webhooks === "enabled";
  const notificationMode = actionType.branching?.notifications ?? "disabled";
  return {
    suppressedEffectIds: actionType.effects.flatMap((effect) =>
      (effect.kind === "webhook" && !webhooksEnabled)
      || (effect.kind === "notify" && notificationMode === "disabled")
        ? [effect.id]
        : []
    ),
    reroutedNotificationEffectIds: notificationMode === "branch_owner"
      ? actionType.effects.filter((effect) => effect.kind === "notify").map((effect) => effect.id)
      : [],
    webhooksEnabled,
    notificationMode
  };
}
