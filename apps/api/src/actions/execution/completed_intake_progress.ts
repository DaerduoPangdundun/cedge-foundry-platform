import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformWriteProposalCursor } from "../../core/runtime/platform_runtime_services.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

export interface CompletedIntakeProgress {
  binding: string;
  before?: PlatformWriteProposalCursor;
  retryAfter?: number;
  authorizationRetryMs?: number;
}

export type UpdateCompletedIntakeProgress = (
  scope: WriteOutboxScope,
  workflowId: string,
  work: (progress: CompletedIntakeProgress | null) => Promise<CompletedIntakeProgress | undefined>
) => Promise<void>;

/** Stores traversal state only. Consumers still own durable side-effect idempotency. */
export function createCompletedIntakeProgressStore(
  category: "planning" | "follow-up" | "local",
  persistence?: Pick<PlatformPersistenceService, "getProjectionCheckpoint" | "setProjectionCheckpoint" | "withAdvisoryLock">,
  runtimeNamespace = "foundry-platform"
): UpdateCompletedIntakeProgress {
  const namespace = persistenceNamespace(runtimeNamespace);
  const memory = new Map<string, CompletedIntakeProgress>();
  return async (scope, workflowId, work) => {
    const { organizationId, spaceId, projectId } = scope;
    const key = {
      organizationId, spaceId, namespace, area: "completed-intake",
      stream: "proposal-pages", projectionId: JSON.stringify([category, projectId, workflowId])
    };
    const identity = JSON.stringify([namespace, key.area, organizationId, spaceId, key.projectionId]);
    const update = async () => {
      if (persistence && (!persistence.getProjectionCheckpoint || !persistence.setProjectionCheckpoint)) {
        throw new Error("Completed intake progress requires durable checkpoints");
      }
      const checkpoint = await persistence?.getProjectionCheckpoint?.<CompletedIntakeProgress>(key);
      const previous = persistence ? checkpoint?.state ?? null : memory.get(identity) ?? null;
      const next = await work(previous);
      if (!next) return;
      // A healthy one-page workflow can restart from the head without writing state.
      if (!previous && !next.before && !next.retryAfter) return;
      if (persistence?.setProjectionCheckpoint) {
        await persistence.setProjectionCheckpoint({
          ...key, state: next, checkpointSeq: (checkpoint?.checkpointSeq ?? 0) + 1, updatedAt: new Date().toISOString()
        });
      } else if (next.before || next.retryAfter) memory.set(identity, next);
      else memory.delete(identity);
    };
    if (persistence?.withAdvisoryLock) await persistence.withAdvisoryLock(identity, update);
    else await update();
  };
}
