import { createHash } from "node:crypto";
import type { PlatformMaterializationPersistence } from "../../core/persistence/platform_materialization_persistence.js";
import type { OntologyEditPlanExecutionContext } from "./ontology_edit_plan_context.js";

/** Queue the existing authoritative projection worker after a governed source write. */
export function createProjectDatasetIndexRefresh(
  persistence: PlatformMaterializationPersistence | undefined,
  namespace: string
) {
  return async (context: OntologyEditPlanExecutionContext, transactionId: string): Promise<void> => {
    if (!persistence || !context.organizationId || !context.spaceId || !context.projectId || !context.actor || !context.idempotencyKey) {
      throw new Error("Governed Dataset Object Index refresh requires durable storage and exact execution scope.");
    }
    const tenant = { organizationId: context.organizationId, spaceId: context.spaceId };
    const key = createHash("sha256").update(JSON.stringify([context.projectId, context.idempotencyKey])).digest("hex");
    const jobId = `object-index:governed-dataset:${key}`;
    const existing = await persistence.getMaterializationJob(namespace, jobId, tenant);
    if (existing) {
      if (existing.status === "failed" || existing.status === "canceled") throw new Error(`Object Index refresh ${jobId} requires recovery in Foundry.`);
      return;
    }
    const now = new Date().toISOString();
    await persistence.upsertMaterializationJob(namespace, {
      jobId, materializationId: `object-index:governed-dataset:${context.projectId}`,
      kind: "object_index_rebuild", status: "queued",
      // The existing tenant projection worker reads canonical sources under its
      // own trusted identity; a submitter's filtered view cannot replace an index.
      target: { kind: "projection", projectionId: "object-index", stream: "objects" },
      trigger: "projection_lag", requestedAt: now, queuedAt: now, updatedAt: now,
      createdBy: context.actor, output: { kind: "projection" },
      progress: { phase: "queued", message: "Synchronize approved Dataset write to Object Index" },
      diagnostics: [`projectId=${context.projectId}`, `action=${context.actionTypeId}@${context.actionTypeVersion}`, `idempotencyKey=${context.idempotencyKey}`, `sourceTransactionId=${transactionId}`]
    }, tenant);
  };
}
