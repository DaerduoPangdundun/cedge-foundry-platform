import type {
  PlatformMaterializationJobRecord
} from "../../../core/persistence/platform_materialization_persistence.js";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import type {
  PlatformMaterializationObjectSecurityPrincipalResolver,
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerContext,
  PlatformMaterializationWorkerHandlerResult
} from "../../../core/persistence/platform_materialization_worker.js";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectIndexRebuildOptions,
  PlatformObjectIndexRebuildPublication
} from "../../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformOntologyDefinitionPersistence } from "../../../ontology/storage/platform_ontology_definition_persistence.js";
import { objectFullScopeServiceAccess } from "../access/platform_object_scope_access.js";
import { ontologyObjectIndexRebuildJobId } from "./platform_object_index_lifecycle.js";
import type { PlatformObjectIndexPersistence } from "./platform_object_index_persistence.js";

interface ObjectIndexRebuildMaterializationDependencies {
  ontologyDefinitions?: Pick<PlatformOntologyDefinitionPersistence, "getActiveVersion">;
  objectIndex?: Pick<PlatformObjectIndexPersistence, "getLatestSnapshot">;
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
    const ontologyVersionId = job.inputSnapshotId && job.jobId === ontologyObjectIndexRebuildJobId(job.inputSnapshotId)
      ? job.inputSnapshotId
      : undefined;
    const readActiveVersion = () => dependencies.ontologyDefinitions?.getActiveVersion?.(context.namespace, context.tenant);
    const activeVersion = ontologyVersionId ? await readActiveVersion() : undefined;
    if (ontologyVersionId && !activeVersion) throw new Error("Object Index rebuild requires the active ontology version");
    if (ontologyVersionId && activeVersion && activeVersion.versionId !== ontologyVersionId) {
      return supersededRebuild(ontologyVersionId, activeVersion.versionId);
    }

    const prepareCompletion = context.prepareCompletion;
    let completionPrepared = false;
    const rebuildOptions: PlatformObjectIndexRebuildOptions = {
      ...(ontologyVersionId ? { ontologyVersionId } : {}),
      ...(prepareCompletion ? { prepareCommit: publication => {
        const outcome = rebuildSuccess(job, context, publication);
        completionPrepared = true;
        return [prepareCompletion(outcome), ...(outcome.atomicOperations ?? [])];
      } } : {})
    };

    // A single-project delta can advance the tenant index only from the indexed parent of this publication.
    const base = job.target.projectId && activeVersion?.previousVersionId
      ? await dependencies.objectIndex?.getLatestSnapshot(context.namespace, context.tenant)
      : undefined;
    const rebuildProject = job.target.projectId && (!ontologyVersionId || (base
      && base.snapshotId === job.target.expectedSnapshotId
      && base.ontologyVersionId === activeVersion?.previousVersionId));
    let result;
    try {
      result = rebuildProject
        ? await rebuildProjectIndex(objects, job, context, dependencies.resolveObjectSecurityPrincipal, rebuildOptions)
          .catch(async (error: unknown) => {
            if (ontologyVersionId && error instanceof PlatformPersistenceConflictError
              && (await readActiveVersion())?.versionId === ontologyVersionId) {
              return rebuildTenantIndex(objects, job, context, rebuildOptions);
            }
            throw error;
          })
        : await rebuildTenantIndex(objects, job, context, rebuildOptions);
    } catch (error) {
      const current = ontologyVersionId ? await readActiveVersion() : undefined;
      if (ontologyVersionId && current && current.versionId !== ontologyVersionId) {
        return supersededRebuild(ontologyVersionId, current.versionId);
      }
      throw error;
    }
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
    if (completionPrepared) {
      if (!publishedProjection) throw new Error("Object Index completion requires a committed DatasetKernel receipt");
      return { publishedProjection };
    }
    return {
      ...rebuildSuccess(job, context, { ...result, snapshotId: result.snapshotId,
        writeMode: result.writeMode ?? "snapshot_replace" }),
      ...(publishedProjection
        ? { publishedProjection }
        : { writeProjection: result.writeProjection }),
      activeView: result.activeView
    };
  };
}

function rebuildSuccess(job: PlatformMaterializationJobRecord, context: PlatformMaterializationWorkerHandlerContext,
  result: PlatformObjectIndexRebuildPublication): PlatformMaterializationWorkerHandlerResult {
  const { totalObjects, totalLinks, providers, objectTypes, writeMode } = result;
  const target = writeMode === "project_replace" ? "project Object Index contribution" : "object index snapshot";
  return {
    output: { kind: "projection", snapshotId: result.snapshotId },
    ...(writeMode === "ontology_bind" ? {} : {
      atomicOperations: [{
        kind: "materialization-job.upsert",
        namespace: context.namespace,
        ...(context.tenant ?? {}),
        enqueueIfNeeded: true,
        job: automaticObjectIndexCompactionJob(job, result.snapshotId, result.generatedAt, context.workerId)
      }]
    }),
    progress: {
      phase: "succeeded",
      current: totalObjects,
      total: totalObjects,
      message: `rebuilt ${target} with ${totalObjects} objects and ${totalLinks} links`
    },
    diagnostics: [`providers=${providers}`, `objectTypes=${Object.keys(objectTypes).length}`, `writeMode=${writeMode}`]
  };
}

function supersededRebuild(ontologyVersionId: string, activeVersionId: string): PlatformMaterializationWorkerHandlerResult {
  return {
    terminalStatus: "canceled",
    output: { kind: "none" },
    progress: {
      phase: "canceled",
      current: 0,
      total: 1,
      message: "skipped obsolete Object Index rebuild because a newer ontology version is active"
    },
    diagnostics: [`supersededOntologyVersionId=${ontologyVersionId}`, `activeOntologyVersionId=${activeVersionId}`]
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
  context: PlatformMaterializationWorkerHandlerContext,
  options: PlatformObjectIndexRebuildOptions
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
    options.ontologyVersionId || options.prepareCommit ? options : undefined
  );
}

async function rebuildProjectIndex(
  objects: PlatformObjectService,
  job: Parameters<PlatformMaterializationWorkerHandler>[0],
  context: PlatformMaterializationWorkerHandlerContext,
  resolveObjectSecurityPrincipal: PlatformMaterializationObjectSecurityPrincipalResolver | undefined,
  options: PlatformObjectIndexRebuildOptions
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
    approvalId: job.target.approvalId,
    ...options
  }, {
    mode: "read",
    projectId: job.target.projectId,
    principal,
    scope: "project",
    ...(context.tenant ?? {})
  });
}

export function objectIndexCompactionMaterializationHandler(
  objects: Pick<PlatformObjectService, "compactIndex">
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!objects.compactIndex) {
      throw new Error("object service does not expose object index compaction");
    }
    if (job.target.kind !== "projection" || job.target.projectionId !== "object-index") {
      throw new Error("object index compaction job must target the object-index projection");
    }
    if (job.target.projectId || job.target.resourceId || job.target.resourceType) {
      throw new Error("project-scoped object index compaction requires a dedicated projection target");
    }
    const result = await objects.compactIndex({ ...context.tenant, namespace: context.namespace });
    const deletedRows = result.snapshotRowsDeleted +
      result.objectRowsDeleted +
      result.linkRowsDeleted +
      result.providerRowsDeleted +
      result.primitiveRowsDeleted;
    const continueCleanup = result.checkpointPending === true
      || result.storageSegmentGcPending === true
      || (result.linkEndpointReferenceRowsWritten ?? 0) > 0
      || result.storageSegmentsRetained > 0
      || result.staleSnapshotIds.length > 0
      || deletedRows > 0;
    const batch = Number(job.jobId.match(/:batch:(\d+)$/)?.[1] ?? 0) + 1;
    if (!Number.isSafeInteger(batch)) throw new Error("object index cleanup batch identity overflow");
    const nextJob = continueCleanup ? automaticObjectIndexCompactionJob(
      job, result.latestSnapshotId ?? job.inputSnapshotId ?? "current", result.generatedAt, context.workerId
    ) : undefined;
    if (nextJob) {
      nextJob.jobId = `${job.jobId.replace(/:batch:\d+$/, "")}:batch:${batch}`;
      nextJob.priority = job.priority ?? 110;
    }
    return {
      ...(nextJob ? { atomicOperations: [{
        kind: "materialization-job.upsert" as const,
        namespace: context.namespace,
        ...(context.tenant ?? {}),
        job: nextJob
      }] } : {}),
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
        `linkEndpointReferencesWritten=${result.linkEndpointReferenceRowsWritten ?? 0}`,
        `deltaSquashDeferred=${result.deltaSquashDeferred}`,
        `checkpointPending=${result.checkpointPending === true}`,
        `mutationRowLimit=${result.mutationRowLimit}`,
        `committedTransactions=${result.committedTransactions}`,
        `transactionStatementTimeoutMs=${result.transactionStatementTimeoutMs}`
      ]
    };
  };
}
