import type { WriteExecutionOutboxRecord, WriteExecutorRevertResult, WriteProposalRecord } from "#shared/actions";
import { HttpRouteError } from "../../http/route_helpers.js";
import { withExecutionOutboxMutationLock, withProposalMutationLock } from "./write_proposal_locks.js";
import { hasTerminalExecutionReceipt } from "./write_proposal_persistence.js";
import {
  actionWriteScope,
  cacheAndPersistProposal,
  getVisibleOutbox,
  getVisibleProposal,
  isNotFoundError,
  recordBlockedOutboxProjection
} from "./write_proposal_repository.js";
import type { PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

export async function reconcileCompletedProposal(
  proposals: Map<string, WriteProposalRecord>,
  outboxes: Map<string, WriteExecutionOutboxRecord>,
  options: PlatformWriteProposalServicesOptions,
  receipt: WriteExecutionOutboxRecord
): Promise<void> {
  if (!hasTerminalExecutionReceipt(receipt)) return;
  const scope = actionWriteScope(receipt);
  await withExecutionOutboxMutationLock(outboxes, options, receipt.outboxId, scope, async () => {
    let current: WriteExecutionOutboxRecord | null = null;
    try {
      // Recovery pages can be stale after a manual retry or a revert.
      current = await getVisibleOutbox(outboxes, options, receipt.outboxId, scope, "receipt");
      if (current) await projectExecutionReceipt(proposals, options, current);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status !== 403 && status !== 404 && status !== 409) throw error;
      if (current && hasTerminalExecutionReceipt(current)) await recordBlockedOutboxProjection(options, current, status);
    }
  });
}

const receiptEvents = {
  executed: "governed_write.proposal.executed",
  failed: "governed_write.proposal.execution_failed",
  reverted: "governed_write.proposal.reverted"
} as const;

export function verifiedRevertReceipt(result: WriteExecutorRevertResult | undefined): boolean {
  return Boolean(result?.ok && result.reverted && result.sideEffectsReverted === false
    && result.versionCheck?.supported && result.versionCheck.latestEditVerified);
}

/** Called while the caller owns the outbox mutation lock. */
export async function projectExecutionReceipt(
  proposals: Map<string, WriteProposalRecord>,
  options: PlatformWriteProposalServicesOptions,
  outbox: WriteExecutionOutboxRecord
): Promise<WriteProposalRecord | undefined> {
  if (!hasTerminalExecutionReceipt(outbox)) return undefined;
  if (outbox.status === "reverted" && !verifiedRevertReceipt(outbox.executorRevert)) {
    throw new HttpRouteError("Action revert receipt could not be verified", 409);
  }
  const scope = actionWriteScope(outbox);
  return withProposalMutationLock(proposals, options, outbox.proposalId, scope, async () => {
    const proposal = await getVisibleProposal(proposals, options, outbox.proposalId, scope, "receipt").catch(error => {
      if (!isNotFoundError(error)) throw error;
      return undefined; // Older outboxes can lack a persisted proposal.
    });
    const nextStatus = outbox.status;
    if (!proposal || proposal.status === nextStatus) return proposal;
    const allowed = nextStatus === "reverted" ? ["approved", "failed", "executed"] : ["approved", "failed"];
    if (!allowed.includes(proposal.status)) {
      throw new HttpRouteError(`proposal '${proposal.proposalId}' cannot transition from ${proposal.status} to ${nextStatus}`, 409);
    }
    const updated: WriteProposalRecord = {
      ...proposal,
      status: nextStatus,
      blockedReason: nextStatus === "failed" ? outbox.blockedReason ?? "Governed write execution failed." : ""
    };
    await cacheAndPersistProposal(proposals, options, updated, receiptEvents[nextStatus], {
      status: nextStatus,
      outboxId: outbox.outboxId,
      ...(nextStatus === "reverted" ? {
        revertedAt: outbox.executorRevert?.revertedAt,
        revertedBy: outbox.requestedBy ?? proposal.requestedBy,
        executorName: outbox.executorRevert?.executorName,
        latestEditVerified: outbox.executorRevert?.versionCheck.latestEditVerified,
        sideEffectsReverted: false
      } : {
        executorName: outbox.executorExecution?.executorName,
        ...(outbox.interruptedDispatch ? { interruptedDispatch: outbox.interruptedDispatch }
          : { mutationSubmitted: outbox.executorExecution?.mutationSubmitted === true }),
        blockedReason: outbox.blockedReason
      })
    });
    return updated;
  });
}
