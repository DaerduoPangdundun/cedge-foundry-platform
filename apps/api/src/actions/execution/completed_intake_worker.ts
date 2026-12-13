import { createHash } from "node:crypto";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import { createCompletedIntakeProgressStore, type UpdateCompletedIntakeProgress } from "./completed_intake_progress.js";
import { readIntakeProposalPage, type IntakeProposalReader } from "./intake_proposal_page.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

const AUTHORIZATION_RETRY_MS = 60_000;

class IntakeWorkflowAuthorizationUnavailable extends Error {}

export async function requireIntakeWorkflowPrincipal(
  resolve: () => Promise<PlatformObjectSetPrincipal | null>,
  expectedId: string,
  message: string,
  permission?: string
): Promise<PlatformObjectSetPrincipal & { id: string }> {
  const principal = await resolve().catch(error => {
    if (error && typeof error === "object" && "status" in error && (error.status === 403 || error.status === 404)) {
      throw new IntakeWorkflowAuthorizationUnavailable(message, { cause: error });
    }
    throw error;
  });
  if (!principal || principal.id !== expectedId || (permission && !principal.permissions?.includes(permission))) {
    throw new IntakeWorkflowAuthorizationUnavailable(message);
  }
  return { ...principal, id: expectedId };
}
/** The consumer must persist enqueue idempotency before returning; no in-memory completion marker. */
export function createCompletedIntakeWorker(options: {
  proposals: IntakeProposalReader;
  actionTypeIds: string[];
  workflowId: string;
  workflowBinding?: object;
  updateProgress?: UpdateCompletedIntakeProgress;
  now?: () => number;
  consume: (proposal: WriteProposalRecord, idempotencyKey: string, signal: AbortSignal) => Promise<void>;
  onError: (error: unknown, proposalId: string) => void;
}) {
  if (!options.workflowId.trim() || !options.actionTypeIds.length) throw new Error("Explicit completion workflow and Actions are required");
  const updateProgress = options.updateProgress ?? createCompletedIntakeProgressStore("local");
  const now = options.now ?? Date.now;
  const binding = createHash("sha256").update(JSON.stringify({
    ...options.workflowBinding, actionTypeIds: [...options.actionTypeIds].sort()
  })).digest("hex");
  return async (scope: WriteOutboxScope, signal: AbortSignal): Promise<void> => {
    if (signal.aborted) return;
    const key = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId]);
    await updateProgress(scope, options.workflowId, async stored => {
      const progress = stored?.binding === binding ? stored : null;
      if (signal.aborted || (progress?.retryAfter ?? 0) > now()) return;
      const before = progress?.before;
      const page = await readIntakeProposalPage(options.proposals, {
        ...scope, stage: "completed", actionTypeIds: options.actionTypeIds, ...(before ? { before } : {})
      });
      if (before && page.nextBefore?.proposalId === before.proposalId) throw new Error("Completed intake pagination did not advance");
      for (const proposal of page.records) {
        if (signal.aborted) return;
        if (proposal.status !== "executed" || !proposal.actionTypeId || !options.actionTypeIds.includes(proposal.actionTypeId)
          || proposal.organizationId !== scope.organizationId || proposal.spaceId !== scope.spaceId
          || proposal.projectId !== scope.projectId) continue;
        const identity = JSON.stringify([key, options.workflowId, proposal.proposalId]);
        const idempotencyKey = `completed-intake-${createHash("sha256").update(identity).digest("hex")}`;
        try {
          await options.consume(proposal, idempotencyKey, signal);
        } catch (error) {
          if (signal.aborted) return;
          options.onError(error, proposal.proposalId);
          if (error instanceof IntakeWorkflowAuthorizationUnavailable) {
            // Keep the page until the bound principal is authorized. Advancing clears the delay.
            const previous = progress?.authorizationRetryMs ?? 0;
            const authorizationRetryMs = Number.isSafeInteger(previous) && previous > 0
              ? Math.min(15 * AUTHORIZATION_RETRY_MS, previous * 2)
              : AUTHORIZATION_RETRY_MS;
            return { binding, before, authorizationRetryMs, retryAfter: now() + authorizationRetryMs };
          }
        }
      }
      if (signal.aborted) return;
      if (!page.nextBefore && !before && !progress?.retryAfter && (!stored || progress)) return;
      return { binding, before: page.nextBefore };
    });
  };
}
