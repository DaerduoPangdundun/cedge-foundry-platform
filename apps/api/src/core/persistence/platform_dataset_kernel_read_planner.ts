import type { PlatformDatasetKernelDatasetRef } from "#shared/platform-dataset-kernel";
import { readDatasetKernelGovernedActiveView } from "./platform_dataset_kernel_governed_active_view_reads.js";
import { platformDatasetKernelGovernedActiveViewProofStatus } from "./platform_dataset_kernel_governed_active_view_proof.js";
import {
  readPlatformDatasetKernelGovernedDatasetActiveView,
  type PlatformDatasetKernelGovernedActiveViewRead
} from "./platform_dataset_kernel_governed_reader.js";
import { platformDatasetKernelGovernedActiveViewReadResult } from "./platform_dataset_kernel_governed_read_result.js";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery,
  PlatformDatasetKernelReadPlanAction,
  PlatformDatasetKernelReadPlanProofStep
} from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelReadPlanFailedProofStep,
  platformDatasetKernelReadPlanRecommendedAction
} from "./platform_dataset_kernel_read_plan_policy.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export type { PlatformDatasetKernelReadPlanAction };

export type PlatformDatasetKernelReadPlanStrategy = "governed_active_view";
export type PlatformDatasetKernelReadPlanProofMode = "full" | "projection_head";

export interface PlatformDatasetKernelReadPlan {
  kind: "platform_dataset_kernel_read_plan";
  strategy: PlatformDatasetKernelReadPlanStrategy;
  planId: string;
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">;
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId">;
  proofMode: PlatformDatasetKernelReadPlanProofMode;
  proofChain: PlatformDatasetKernelReadPlanProofStep[];
}

export interface PlatformDatasetKernelReadPlanResult {
  kind: "platform_dataset_kernel_read_plan_result";
  plan: PlatformDatasetKernelReadPlan;
  read: PlatformDatasetKernelGovernedActiveViewRead;
  recommendedAction: PlatformDatasetKernelReadPlanAction;
  failedProofStep?: PlatformDatasetKernelReadPlanProofStep;
}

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
    datasetId: plan.dataset.datasetId,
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
  if (activeView.transactionId !== head.datasetTransactionId) {
    return undefined;
  }
  return platformDatasetKernelGovernedActiveViewReadResult("ready", plan.dataset, new Date().toISOString(), {
    activeView,
    provider: head.provider,
    ledgerTransactionId: head.ledgerTransactionId
  });
}
