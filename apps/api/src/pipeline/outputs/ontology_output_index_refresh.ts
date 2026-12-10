import { createHash } from "node:crypto";
import type { PipelineProjectBinding } from "#shared/pipeline";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

/** Data-only builds do not publish Ontology again. Commit their refresh job
 * with the successful deployment so the native index worker sees new rows too. */
export async function pipelineOntologyIndexRefreshOperations(input: {
  binding: PipelineProjectBinding; tenant: PlatformTenantScope; executionId: string;
  actor: string; requestedAt: string; namespace?: string; persistence?: PlatformPersistenceService;
}): Promise<PlatformPersistenceWriteOperation[]> {
  const { persistence, namespace, tenant, binding } = input;
  if (!persistence?.materializations || !namespace
    || !tenant.organizationId || !tenant.spaceId || !input.actor || !input.executionId) {
    throw Object.assign(new Error("Pipeline Ontology data refresh requires durable deployment and Object Index scheduling"), { status: 503 });
  }
  const key = createHash("sha256").update(JSON.stringify([binding.projectId, binding.resourceId, input.executionId])).digest("hex");
  const jobId = `object-index:pipeline-data:${key}`;
  const existing = await persistence.materializations.getMaterializationJob(namespace, jobId, tenant);
  if (existing) {
    if (existing.status === "failed" || existing.status === "canceled") {
      throw Object.assign(new Error(`Pipeline Object Index refresh ${jobId} requires recovery in Foundry`), { status: 503 });
    }
    return [];
  }
  return [{ kind: "materialization-job.upsert", namespace, ...tenant, job: {
    jobId, materializationId: `object-index:pipeline-data:${binding.projectId}:${binding.resourceId}`,
    kind: "object_index_rebuild", status: "queued", trigger: "projection_lag",
    // The existing worker reads the canonical tenant sources with its own
    // maintenance identity; a scheduler's filtered rows cannot replace an index.
    target: { kind: "projection", projectionId: "object-index", stream: "objects" },
    requestedAt: input.requestedAt, queuedAt: input.requestedAt, updatedAt: input.requestedAt,
    createdBy: input.actor, output: { kind: "projection" },
    progress: { phase: "queued", message: "Synchronize published Pipeline data to Object Index" },
    diagnostics: [`projectId=${binding.projectId}`, `pipelineResourceId=${binding.resourceId}`, `executionId=${input.executionId}`]
  } }];
}
