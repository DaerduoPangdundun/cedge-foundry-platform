import type {
  PlatformMaterializationWorkerHandler,
  PlatformMaterializationWorkerHandlerResult
} from "../core/persistence/platform_materialization_worker.js";
import type {
  PlatformWorkflowLineageProjectionCompactResult,
  PlatformWorkflowLineageProjectionRebuildResult,
  PlatformWorkflowLineageService
} from "../core/runtime/platform_runtime_services.js";

export function workflowLineageRebuildMaterializationHandler(
  workflowLineage: PlatformWorkflowLineageService
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!workflowLineage.rebuildProjection) {
      throw new Error("workflow lineage service does not expose projection rebuild");
    }
    if (job.target.kind !== "workflow_lineage" || job.target.projectionId !== "workflow-lineage") {
      throw new Error("workflow lineage rebuild job must target the workflow-lineage projection");
    }
    if (job.target.runtimeId) {
      throw new Error("runtime-scoped workflow lineage rebuild requires runtime-specific worker routing");
    }
    const prepareCompletion = context.prepareCompletion;
    const result = await workflowLineage.rebuildProjection({
      ...(context.tenant ?? {}),
      ...(job.target.projectId ? { projectId: job.target.projectId } : {}),
      ...(job.target.resourceId ? { resourceId: job.target.resourceId } : {}),
      ...(job.target.resourceType ? { resourceType: job.target.resourceType } : {})
    }, {
      actor: context.workerId,
      ...(prepareCompletion ? { prepareCompletion: (details) => prepareCompletion(rebuildOutcome(details)) } : {})
    });
    if (!result.writeProjection) {
      throw new Error("workflow lineage rebuild must return a DatasetKernel write projection");
    }
    if (!result.activeView) {
      throw new Error("workflow lineage rebuild must return a DatasetKernel active view");
    }
    return {
      ...rebuildOutcome(result),
      writeProjection: result.writeProjection,
      activeView: result.activeView,
      ...(prepareCompletion ? { publishedProjection: { publishReceipt: result.publishReceipt, activeView: result.activeView } } : {})
    };
  };
}

export function workflowLineageCompactionMaterializationHandler(
  workflowLineage: PlatformWorkflowLineageService
): PlatformMaterializationWorkerHandler {
  return async (job, context): Promise<PlatformMaterializationWorkerHandlerResult> => {
    if (!workflowLineage.compactProjection) {
      throw new Error("workflow lineage service does not expose projection compaction");
    }
    if (job.target.kind !== "workflow_lineage" || job.target.projectionId !== "workflow-lineage") {
      throw new Error("workflow lineage compaction job must target the workflow-lineage projection");
    }
    if (job.target.runtimeId) {
      throw new Error("runtime-scoped workflow lineage compaction requires runtime-specific worker routing");
    }
    const prepareCompletion = context.prepareCompletion;
    const result = await workflowLineage.compactProjection({
      ...(context.tenant ?? {}),
      ...(job.target.projectId ? { projectId: job.target.projectId } : {}),
      ...(job.target.resourceId ? { resourceId: job.target.resourceId } : {}),
      ...(job.target.resourceType ? { resourceType: job.target.resourceType } : {})
    }, {
      actor: context.workerId,
      ...(prepareCompletion ? { prepareCompletion: (details) => prepareCompletion(compactionOutcome(details)) } : {})
    });
    return compactionOutcome(result);
  };
}

function rebuildOutcome(
  result: Omit<PlatformWorkflowLineageProjectionRebuildResult, "publishReceipt" | "activeView">
): PlatformMaterializationWorkerHandlerResult {
  const rowCount = result.relationshipCount + result.removedEdgeCount;
  return {
    output: { kind: "projection", snapshotId: result.snapshotId, transactionId: result.snapshotId },
    progress: {
      phase: "succeeded",
      current: rowCount,
      total: rowCount,
      message: `rebuilt workflow lineage projection with ${result.relationshipCount} relationships and ${result.removedEdgeCount} removed edges`
    },
    diagnostics: [`runtimeId=${result.runtimeId}`, `storageRuntimeId=${result.storageRuntimeId}`]
  };
}

function compactionOutcome(result: PlatformWorkflowLineageProjectionCompactResult): PlatformMaterializationWorkerHandlerResult {
  const deletedRows = result.relationshipRowsDeleted + result.removedEdgeRowsDeleted;
  return {
    output: { kind: "projection", snapshotId: result.snapshotId },
    progress: {
      phase: "succeeded",
      current: deletedRows,
      total: deletedRows,
      message: `compacted workflow lineage overlays through ${result.updatedAtThrough}, deleted ${result.relationshipRowsDeleted} relationship rows and ${result.removedEdgeRowsDeleted} removed-edge rows`
    },
    diagnostics: [`runtimeId=${result.runtimeId}`, `storageRuntimeId=${result.storageRuntimeId}`]
  };
}
