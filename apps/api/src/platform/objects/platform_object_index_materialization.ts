import type {
  PlatformMaterializationJobRecord
} from "../../core/persistence/platform_materialization_persistence.js";
import type {
  PlatformMaterializationObjectSecurityPrincipalResolver,
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerContext,
  PlatformMaterializationWorkerHandlerResult
} from "../../core/persistence/platform_materialization_worker.js";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformOntologyDefinitionPersistence } from "../../ontology/storage/platform_ontology_definition_persistence.js";
import { objectFullScopeServiceAccess } from "./platform_object_scope_access.js";

interface ObjectIndexRebuildMaterializationDependencies {
  ontologyDefinitions?: Pick<PlatformOntologyDefinitionPersistence, "getActiveVersion">;
  resolveObjectSecurityPrincipal?: PlatformMaterializationObjectSecurityPrincipalResolver;
}

export function objectIndexRebuildMaterializationHandler(
  objects: PlatformObjectService,
  dependencies: ObjectIndexRebuildMaterializationDependencies = {}
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (job.target.kind !== "projection" || job.target.projectionId !== "object-index") {
      throw new Error("object index rebuild job must target the object-index projection");
    }
    if (job.inputSnapshotId && dependencies.ontologyDefinitions?.getActiveVersion) {
      const activeVersion = await dependencies.ontologyDefinitions.getActiveVersion(
        context.namespace,
        context.tenant
      );
      if (activeVersion && activeVersion.versionId !== job.inputSnapshotId) {
        return {
          terminalStatus: "canceled",
          output: { kind: "none" },
          progress: {
            phase: "canceled",
            current: 0,
            total: 1,
            message: "skipped obsolete Object Index rebuild because a newer ontology version is active"
          },
          diagnostics: [
            `supersededOntologyVersionId=${job.inputSnapshotId}`,
            `activeOntologyVersionId=${activeVersion.versionId}`
          ]
        };
      }
    }
    const result = job.target.projectId
      ? await rebuildProjectIndex(objects, job, context, dependencies.resolveObjectSecurityPrincipal)
      : await rebuildTenantIndex(objects, job, context);
    if (!result.writeProjection) {
      throw new Error("object index rebuild must return a DatasetKernel write projection");
    }
    if (!result.activeView) {
      throw new Error("object index rebuild must return a DatasetKernel active view");
    }
    if (!result.snapshotId) {
      throw new Error("object index rebuild must return its persisted snapshot identity");
    }
    const publishedProjection = result.publishReceipt
      ? {
          publishReceipt: result.publishReceipt,
          activeView: result.activeView
        }
      : undefined;
    return {
      output: {
        kind: "projection",
        snapshotId: result.snapshotId
      },
      ...(publishedProjection
        ? { publishedProjection }
        : { writeProjection: result.writeProjection }),
      activeView: result.activeView,
      ...(result.writeMode === "ontology_bind" ? {} : {
        atomicOperations: [{
          kind: "materialization-job.upsert" as const,
          namespace: context.namespace,
          ...(context.tenant ?? {}),
          job: automaticObjectIndexCompactionJob(job, result.snapshotId, result.generatedAt, context.workerId)
        }]
      }),
      progress: {
        phase: "succeeded",
        current: result.totalObjects,
        total: result.totalObjects,
        message: `rebuilt object index snapshot with ${result.totalObjects} objects and ${result.totalLinks} links`
      },
      diagnostics: [
        `providers=${result.providers}`,
        `objectTypes=${Object.keys(result.objectTypes).length}`,
        `writeMode=${result.writeMode ?? "snapshot_replace"}`
      ]
    };
  };
}

function automaticObjectIndexCompactionJob(
  rebuildJob: PlatformMaterializationJobRecord,
  snapshotId: string,
  requestedAt: string,
  createdBy: string
): PlatformMaterializationJobRecord {
  return {
    jobId: `object-index:compaction:${snapshotId}`,
    materializationId: "object-index:retention",
    kind: "object_index_compaction",
    status: "queued",
    target: {
      kind: "projection",
      projectionId: "object-index",
      stream: "objects"
    },
    trigger: "retention",
    requestedAt,
    queuedAt: requestedAt,
    updatedAt: requestedAt,
    priority: Math.max(110, (rebuildJob.priority ?? 100) + 10),
    createdBy,
    inputSnapshotId: snapshotId,
    progress: {
      phase: "queued",
      current: 0,
      total: 1,
      message: "waiting to enforce Object Index snapshot and Dataset Kernel retention"
    },
    diagnostics: [
      `sourceRebuildJobId=${rebuildJob.jobId}`,
      `sourceSnapshotId=${snapshotId}`
    ]
  };
}

async function rebuildTenantIndex(
  objects: PlatformObjectService,
  job: Parameters<PlatformMaterializationWorkerHandler>[0],
  context: PlatformMaterializationWorkerHandlerContext
) {
  if (!objects.rebuildIndex) throw new Error("object service does not expose object index rebuild");
  if (job.target.resourceId || job.target.resourceType) {
    throw new Error("tenant Object Index rebuild cannot target a project resource");
  }
  return objects.rebuildIndex(
    objectFullScopeServiceAccess(
      "object-index-materialization",
      "rebuild the tenant Object Index projection",
      context.tenant
    ),
    job.inputSnapshotId ? { ontologyVersionId: job.inputSnapshotId } : undefined
  );
}

async function rebuildProjectIndex(
  objects: PlatformObjectService,
  job: Parameters<PlatformMaterializationWorkerHandler>[0],
  context: PlatformMaterializationWorkerHandlerContext,
  resolveObjectSecurityPrincipal: PlatformMaterializationObjectSecurityPrincipalResolver | undefined
) {
  if (!objects.rebuildProjectIndex) {
    throw new Error("object service does not expose project Object Index replacement");
  }
  if (job.target.resourceId || job.target.resourceType) {
    throw new Error("project Object Index replacement must cover the whole project projection");
  }
  if (job.target.expectedSnapshotId === undefined || !job.target.idempotencyKey || !job.target.approvalId) {
    throw new Error("project Object Index replacement requires approved base snapshot and idempotency contract");
  }
  if (!job.createdBy?.trim()) {
    throw new Error("project Object Index replacement requires the authorized source-read principal");
  }
  if (!resolveObjectSecurityPrincipal) {
    throw new Error("project Object Index replacement authorization refresh is unavailable");
  }
  const actor = job.createdBy.trim();
  const principal = await resolveObjectSecurityPrincipal(actor, context.tenant ?? {});
  if (!principal) {
    throw new Error("project Object Index replacement requester is no longer active");
  }
  if (!principal.id?.trim() || principal.id.trim() !== actor) {
    throw new Error("project Object Index replacement requester does not match the current principal");
  }
  return objects.rebuildProjectIndex({
    projectId: job.target.projectId!,
    expectedLatestSnapshotId: job.target.expectedSnapshotId,
    idempotencyKey: job.target.idempotencyKey,
    approvalId: job.target.approvalId
  }, {
    mode: "read",
    projectId: job.target.projectId,
    principal,
    scope: "project",
    ...(context.tenant ?? {})
  });
}

export function objectIndexCompactionMaterializationHandler(
  objects: PlatformObjectService
): PlatformMaterializationWorkerHandler {
  return async (job): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!objects.compactIndex) {
      throw new Error("object service does not expose object index compaction");
    }
    if (job.target.kind !== "projection" || job.target.projectionId !== "object-index") {
      throw new Error("object index compaction job must target the object-index projection");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped object index compaction requires a dedicated projection target");
    }
    const result = await objects.compactIndex();
    const deletedRows = result.snapshotRowsDeleted +
      result.objectRowsDeleted +
      result.linkRowsDeleted +
      result.providerRowsDeleted +
      result.primitiveRowsDeleted;
    return {
      output: {
        kind: "projection",
        ...(result.latestSnapshotId ? { snapshotId: result.latestSnapshotId } : {})
      },
      progress: {
        phase: "succeeded",
        current: deletedRows,
        total: deletedRows,
        message: `compacted object index snapshots, deleted ${result.snapshotRowsDeleted} snapshots, ${result.objectRowsDeleted} objects, ${result.linkRowsDeleted} links, ${result.providerRowsDeleted} providers, and ${result.primitiveRowsDeleted} Dataset Kernel primitives`
      },
      diagnostics: [
        `retainedSnapshots=${result.retainedSnapshots}`,
        `staleSnapshots=${result.staleSnapshotIds.length}`,
        `stalePrimitiveTransactions=${result.stalePrimitiveTransactionIds.length}`,
        `deferredSnapshots=${result.deferredSnapshotIds.length}`,
        `deferredPrimitiveTransactions=${result.deferredPrimitiveTransactionIds.length}`,
        `providerReferencesWritten=${result.providerReferenceRowsWritten}`,
        `linkReferencesWritten=${result.linkReferenceRowsWritten}`,
        `deltaSquashDeferred=${result.deltaSquashDeferred}`,
        `mutationRowLimit=${result.mutationRowLimit}`,
        `committedTransactions=${result.committedTransactions}`,
        `transactionStatementTimeoutMs=${result.transactionStatementTimeoutMs}`
      ]
    };
  };
}
