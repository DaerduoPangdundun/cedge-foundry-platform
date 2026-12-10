import { randomUUID } from "node:crypto";
import type {
  WriteExecutionOutboxRecord,
  WriteExecutionRevertRequest,
  WriteExecutionRevertResponse,
  WriteExecutorRevertResult,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { authorizeProposalActionRuntime } from "../registry/action_runtime_authority.js";
import { governedWriteExecutorFor } from "./write_proposal_executor_registry.js";
import { samePrincipal } from "./write_proposal_lifecycle.js";
import { withExecutionOutboxMutationLock } from "./write_proposal_locks.js";
import { projectExecutionReceipt, verifiedRevertReceipt } from "./write_proposal_receipt.js";
import { cacheAndPersistExecutionOutbox, getVisibleOutbox, getVisibleProposal } from "./write_proposal_repository.js";
import type { PlatformGovernedWriteExecutor, PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

type ProposalScope = Parameters<PlatformWriteProposalService["list"]>[1];

export async function revertExecutionOutbox(
  proposals: Map<string, WriteProposalRecord>,
  outboxes: Map<string, WriteExecutionOutboxRecord>,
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
  const reason = request.reason?.trim();
  const lock = <T>(task: () => Promise<T>) => withExecutionOutboxMutationLock(outboxes, options, outboxId, filters, task);
  const admission = await lock(async () => {
    const outbox = await getVisibleOutbox(outboxes, options, outboxId, filters);
    if (!outbox) throw new HttpRouteError(`write execution outbox '${outboxId}' was not found`, 404);
    const proposal = await getVisibleProposal(proposals, options, outbox.proposalId, filters);
    if (!samePrincipal(actor, outbox.requestedBy ?? proposal.requestedBy)) {
      throw new HttpRouteError("only the verified principal who applied the Action can revert it", 403);
    }
    if (outbox.status === "reverted") {
      return { kind: "reverted", response: await revertedResponse(proposals, options, outbox) } as const;
    }
    if (outbox.revertDispatch) {
      throw new HttpRouteError("Action revert already started. Verify its external outcome before retrying.", 409);
    }
    const revert = await resolveRevertCallback(outbox, proposal, options);
    await authorizeProposalActionRuntime(proposal, options);
    executionOptions.signal?.throwIfAborted();
    const dispatch = { dispatchId: randomUUID(), startedAt: nextOutboxTimestamp(outbox) };
    await cacheAndPersistExecutionOutbox(outboxes, options, {
      ...outbox,
      status: "blocked",
      blockedReason: "Action revert is awaiting its external outcome.",
      updatedAt: dispatch.startedAt,
      revertDispatch: dispatch
    },
      "governed_write.execution_outbox.revert_started", { ...dispatch, revertedBy: actor, reason });
    return { kind: "dispatch", outbox, revert, dispatch } as const;
  });
  if (admission.kind === "reverted") return admission.response;

  // The persisted dispatch survives a process loss. Keep the database lock free while the provider runs.
  const result = await admission.revert(admission.outbox, { actor, reason, signal: executionOptions.signal });
  const verified = verifiedRevertReceipt(result);
  if (!verified && (result.reverted !== false || result.mutationSubmitted !== false || result.sideEffectsReverted !== false)) {
    throw revertBlocker(result);
  }
  const response = await lock(async () => {
    const current = await getVisibleOutbox(outboxes, options, outboxId, filters, "receipt");
    if (!current || current.status !== "blocked" || current.revertDispatch?.dispatchId !== admission.dispatch.dispatchId) {
      throw new HttpRouteError("Action revert dispatch changed while awaiting its receipt", 409);
    }
    const completed: WriteExecutionOutboxRecord = {
      ...current,
      status: verified ? "reverted" : "executed",
      blockedReason: verified ? undefined : admission.outbox.blockedReason,
      updatedAt: nextOutboxTimestamp(current),
      revertDispatch: undefined,
      ...(verified ? { executorRevert: result } : {})
    };
    await cacheAndPersistExecutionOutbox(outboxes, options, completed,
      verified ? "governed_write.execution_outbox.reverted" : "governed_write.execution_outbox.revert_declined", {
        dispatchId: admission.dispatch.dispatchId,
        outboxStatus: completed.status,
        revertedAt: verified ? result.revertedAt : undefined,
        revertedBy: actor,
        executorName: result.executorName,
        latestEditVerified: result.versionCheck?.latestEditVerified,
        sideEffectsReverted: false,
        reason
      });
    if (verified) return revertedResponse(proposals, options, completed);
    return undefined;
  });
  if (!response) throw revertBlocker(result);
  return response;
}

async function resolveRevertCallback(
  outbox: WriteExecutionOutboxRecord,
  proposal: WriteProposalRecord,
  options: PlatformWriteProposalServicesOptions
): Promise<NonNullable<PlatformGovernedWriteExecutor["revert"]>> {
  if (outbox.status !== "executed" || proposal.status !== "executed") {
    throw new HttpRouteError("only a successfully executed Action can be reverted", 409);
  }
  const actionType = (await options.actionTypes?.(proposal) ?? []).find(candidate =>
    candidate.id === (outbox.actionTypeId ?? proposal.actionTypeId ?? proposal.operation));
  if (!outbox.revertPolicy?.enabledAtSubmission) {
    throw new HttpRouteError("Action revert was not enabled when this Action was submitted", 409);
  }
  if (!actionType?.revertButtonAfterSubmission) {
    throw new HttpRouteError("Action revert is no longer enabled for this Action type", 409);
  }
  if (outbox.revertPolicy.actionTypeVersion && actionType.version !== outbox.revertPolicy.actionTypeVersion) {
    throw new HttpRouteError("Action type changed after submission; revert eligibility cannot be proven against the original configuration", 409);
  }
  const executor = governedWriteExecutorFor(options, outbox)?.executor;
  if (!outbox.revertPolicy.executorSupportedAtExecution || !executor?.revert) {
    throw new HttpRouteError("the governed write executor does not support Action reverts", 501);
  }
  if (outbox.executorExecution?.executorName && outbox.executorExecution.executorName !== executor.name) {
    throw new HttpRouteError("the executor that applied this Action is not the executor currently bound for revert", 409);
  }
  return executor.revert.bind(executor);
}

async function revertedResponse(
  proposals: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord
): Promise<WriteExecutionRevertResponse> {
  const result = outbox.executorRevert;
  if (!result || !verifiedRevertReceipt(result)) throw new HttpRouteError("Action revert receipt could not be verified", 409);
  const proposal = await projectExecutionReceipt(proposals, options, outbox);
  if (!proposal) throw new HttpRouteError("Action revert proposal was not found", 404);
  return { ok: true, kind: "write_execution_revert", revertedAt: result.revertedAt, proposal, outbox, result };
}

function revertBlocker(result: WriteExecutorRevertResult): HttpRouteError {
  if (result.sideEffectsReverted !== false) {
    return new HttpRouteError("Action revert executors must not claim to revert notifications or webhook side effects", 500);
  }
  const blockers = [
    ...result.blockers,
    ...(!result.versionCheck?.supported ? ["object version checks are unavailable"] : []),
    ...(!result.versionCheck?.latestEditVerified ? ["the Action is not proven to be the latest object edit"] : [])
  ];
  return new HttpRouteError(`Action revert blocked: ${blockers.join("; ") || "executor declined revert"}`, 409);
}

function nextOutboxTimestamp(outbox: WriteExecutionOutboxRecord): string {
  return new Date(Math.max(Date.now(), Date.parse(outbox.updatedAt) + 1)).toISOString();
}
