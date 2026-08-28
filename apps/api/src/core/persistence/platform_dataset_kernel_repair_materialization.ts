import type {
  PlatformMaterializationJobKind,
  PlatformMaterializationJobRecord,
  PlatformMaterializationTarget,
  PlatformMaterializationTargetKind
} from "./platform_materialization_persistence.js";
import type { PlatformDatasetKernelReadPlanRepairIntent } from "./platform_dataset_kernel_projection_model.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface PlatformDatasetKernelMaterializationRepairOptions extends PlatformTenantScope {
  actor?: string;
}

interface PlatformDatasetKernelMaterializationRepair {
  kind: PlatformMaterializationJobKind;
  targetKind: PlatformMaterializationTargetKind;
  stream: string;
}

export function platformDatasetKernelMaterializationRepairJob(
  intent: PlatformDatasetKernelReadPlanRepairIntent,
  generatedAt: string,
  options: PlatformDatasetKernelMaterializationRepairOptions = {}
): PlatformMaterializationJobRecord | undefined {
  const materialization = platformDatasetKernelMaterializationRepair(intent);
  if (!materialization) return undefined;
  const target: PlatformMaterializationTarget = {
    kind: materialization.targetKind,
    stream: materialization.stream,
    projectionId: intent.provider
  };
  return {
    jobId: `dataset-kernel-repair:${intent.ledgerTransactionId}:${intent.action}`,
    materializationId: `dataset-kernel:${intent.provider}:${intent.dataset.datasetId}`,
    kind: materialization.kind,
    status: "queued",
    target,
    trigger: "projection_lag",
    requestedAt: generatedAt,
    queuedAt: generatedAt,
    updatedAt: generatedAt,
    priority: intent.priority === "high" ? 100 : 10,
    ...(options.actor ? { createdBy: options.actor } : {}),
    inputSnapshotId: intent.transactionId,
    output: { kind: "dataset", datasetId: intent.dataset.datasetId },
    progress: {
      phase: "queued",
      message: "DatasetKernel read-plan repair intent"
    },
    diagnostics: intent.attentionReasons
  };
}

function platformDatasetKernelMaterializationRepair(
  intent: PlatformDatasetKernelReadPlanRepairIntent
): PlatformDatasetKernelMaterializationRepair | undefined {
  if (intent.action !== "refresh_materialization" && intent.action !== "repair_projection") return undefined;
  if (intent.provider === "global_search") {
    return { kind: "global_search_rebuild", targetKind: "global_search", stream: "global-search" };
  }
  if (intent.provider === "object_index") {
    return { kind: "object_index_rebuild", targetKind: "projection", stream: "objects" };
  }
  if (intent.provider === "workflow_lineage") {
    return { kind: "workflow_lineage_rebuild", targetKind: "workflow_lineage", stream: "workflow-lineage" };
  }
  return undefined;
}
