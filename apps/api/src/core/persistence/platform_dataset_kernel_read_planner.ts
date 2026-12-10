import type { PlatformDatasetKernelReadPlanStrategy, PlatformDatasetKernelReadPlanProofMode, PlatformDatasetKernelReadPlan, PlatformDatasetKernelReadPlanResult } from "./platform_dataset_kernel_read_plan_contract.js";
export type { PlatformDatasetKernelReadPlanStrategy, PlatformDatasetKernelReadPlanProofMode, PlatformDatasetKernelReadPlan, PlatformDatasetKernelReadPlanResult } from "./platform_dataset_kernel_read_plan_contract.js";
import type { PlatformDatasetKernelDatasetRef } from "#shared/platform-dataset-kernel";
import { readDatasetKernelGovernedActiveView } from "./platform_dataset_kernel_governed_active_view_reads.js";
import { platformDatasetKernelGovernedActiveViewProofStatus } from "./platform_dataset_kernel_governed_active_view_proof.js";
import {
  readPlatformDatasetKernelGovernedDatasetActiveView,
  type PlatformDatasetKernelGovernedActiveViewRead
} from "./platform_dataset_kernel_governed_reader.js";
import { platformDatasetKernelGovernedActiveViewReadResult } from "./platform_dataset_kernel_governed_read_result.js";
import type { PlatformDatasetKernelPrimitiveRecordQuery, PlatformDatasetKernelReadPlanAction } from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelReadPlanFailedProofStep,
  platformDatasetKernelReadPlanRecommendedAction
} from "./platform_dataset_kernel_read_plan_policy.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { platformDatasetKernelDatasetScopeFields } from "./platform_dataset_kernel_projection_head_persistence.js";

export type { PlatformDatasetKernelReadPlanAction };

export function planPlatformDatasetKernelGovernedActiveViewRead(
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId"> = {},
  options: { proofMode?: PlatformDatasetKernelReadPlanProofMode } = {}
): PlatformDatasetKernelReadPlan {
  const transactionCursor = query.transactionId ?? "latest";
  return {
    kind: "platform_dataset_kernel_read_plan",
    strategy: "governed_active_view",
    planId: `dataset-kernel:read:${dataset.datasetId}:${transactionCursor}`,
    dataset,
    query,
    proofMode: options.proofMode ?? "full",
    proofChain: [
      "active_view",
      "dataset_transaction",
      "projection_ledger",
      "schema_governance",
      "lineage_contract",
      "row_event",
      "current_view"
    ]
  };
}

export async function readPlatformDatasetKernelGovernedActiveViewPlan(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "dataConnectionMirrorDataset">>,
  plan: PlatformDatasetKernelReadPlan
): Promise<PlatformDatasetKernelGovernedActiveViewRead> {
  return readPlatformDatasetKernelGovernedDatasetActiveView(persistence, plan.dataset, plan.query);
}

export async function executePlatformDatasetKernelReadPlan(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "dataConnectionMirrorDataset" | "datasetKernelProjectionHeads">>,
  plan: PlatformDatasetKernelReadPlan
): Promise<PlatformDatasetKernelReadPlanResult> {
  const projectionHeadRead = plan.proofMode === "projection_head"
    ? await readPlatformDatasetKernelProjectionHeadActiveViewPlan(persistence, plan)
    : undefined;
  const read = projectionHeadRead ?? await readPlatformDatasetKernelGovernedActiveViewPlan(persistence, plan);
  return {
    kind: "platform_dataset_kernel_read_plan_result",
    plan,
    read,
    recommendedAction: platformDatasetKernelReadPlanRecommendedAction(read.status),
    ...(platformDatasetKernelReadPlanFailedProofStep(read.status) ? {
      failedProofStep: platformDatasetKernelReadPlanFailedProofStep(read.status)
    } : {})
  };
}

async function readPlatformDatasetKernelProjectionHeadActiveViewPlan(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "datasetKernelProjectionHeads">>,
  plan: PlatformDatasetKernelReadPlan
): Promise<PlatformDatasetKernelGovernedActiveViewRead | undefined> {
  if (typeof persistence.listRecords !== "function" || typeof persistence.datasetKernelProjectionHeads?.getLatest !== "function") {
    return undefined;
  }
  const head = await persistence.datasetKernelProjectionHeads.getLatest({
    namespace: plan.query.namespace ?? "default",
    ...plan.dataset,
    projectId: plan.dataset.projectId || plan.query.projectId,
    resourceId: plan.dataset.resourceId || plan.query.resourceId,
    resourceType: plan.dataset.resourceType || plan.query.resourceType,
    objectTypeId: plan.dataset.objectTypeId || plan.query.objectTypeId,
    datasetTransactionId: plan.query.transactionId,
    ...(plan.query.organizationId ? { organizationId: plan.query.organizationId } : {}),
    ...(plan.query.spaceId ? { spaceId: plan.query.spaceId } : {})
  });
  if (!head || head.projectionStatus !== "ready") return undefined;
  if (plan.query.transactionId && head.datasetTransactionId !== plan.query.transactionId) return undefined;
  const activeView = await readDatasetKernelGovernedActiveView(persistence, plan.dataset, {
    ...plan.query,
    transactionId: head.datasetTransactionId,
    limit: 1
  });
  if (!activeView || platformDatasetKernelGovernedActiveViewProofStatus({ activeView, dataset: plan.dataset })) {
    return undefined;
  }
  if (activeView.transactionId !== head.datasetTransactionId
    || activeView.dataset.datasetId !== head.dataset.datasetId
    || platformDatasetKernelDatasetScopeFields.some((field) =>
      (activeView.dataset[field] ?? "") !== (head.dataset[field] ?? ""))) {
    return undefined;
  }
  return platformDatasetKernelGovernedActiveViewReadResult("ready", plan.dataset, new Date().toISOString(), {
    activeView,
    provider: head.provider,
    ledgerTransactionId: head.ledgerTransactionId
  });
}
