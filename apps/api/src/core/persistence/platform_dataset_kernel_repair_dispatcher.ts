import type {
  PlatformMaterializationJobRecord,
  PlatformMaterializationPersistence
} from "./platform_materialization_persistence.js";
import type {
  PlatformDatasetKernelReadPlanRepairIntent,
  PlatformDatasetKernelReadPlanRepairTarget
} from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelMaterializationRepairJob
} from "./platform_dataset_kernel_repair_materialization.js";
import {
  platformDatasetKernelRepairDispatchManualReviewDocket,
  platformDatasetKernelRepairDispatchManualReviewDocketItem,
  type PlatformDatasetKernelRepairDispatchManualReviewDocket
} from "./platform_dataset_kernel_repair_docket.js";
import {
  platformDatasetKernelRepairDispatchReceipt,
  platformDatasetKernelRepairDispatchReceiptRecord,
  type PlatformDatasetKernelRepairDispatchReceipt
} from "./platform_dataset_kernel_repair_receipt.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { mapWithConcurrency } from "../limits/platform_concurrency.js";

export const PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY = 8;

export type PlatformDatasetKernelRepairDispatchStatus =
  | "queued"
  | "manual_review";

export interface PlatformDatasetKernelRepairDispatch {
  kind: "platform_dataset_kernel_repair_dispatch";
  dispatchId: string;
  status: PlatformDatasetKernelRepairDispatchStatus;
  target: PlatformDatasetKernelReadPlanRepairTarget;
  action: PlatformDatasetKernelReadPlanRepairIntent["action"];
  provider: PlatformDatasetKernelReadPlanRepairIntent["provider"];
  datasetId: string;
  transactionId: string;
  ledgerTransactionId: string;
  priority: PlatformDatasetKernelReadPlanRepairIntent["priority"];
  governedStatus?: PlatformDatasetKernelReadPlanRepairIntent["governedStatus"];
  readPlanFailedProofStep?: PlatformDatasetKernelReadPlanRepairIntent["readPlanFailedProofStep"];
  attentionReasons: string[];
  reason: string;
  materializationJob?: PlatformMaterializationJobRecord;
}

export interface PlatformDatasetKernelRepairDispatchPlan {
  kind: "platform_dataset_kernel_repair_dispatch_plan";
  generatedAt: string;
  dispatchCount: number;
  queuedCount: number;
  manualReviewCount: number;
  dispatchStatusCounts: Partial<Record<PlatformDatasetKernelRepairDispatchStatus, number>>;
  dispatchActionCounts: Partial<Record<PlatformDatasetKernelReadPlanRepairIntent["action"], number>>;
  manualReviewDocket: PlatformDatasetKernelRepairDispatchManualReviewDocket;
  dispatches: PlatformDatasetKernelRepairDispatch[];
  execution?: PlatformDatasetKernelRepairDispatchExecutionReceipt;
}

export interface PlatformDatasetKernelRepairDispatchExecutionReceipt {
  kind: "platform_dataset_kernel_repair_dispatch_execution_receipt";
  generatedAt: string;
  namespace: string;
  dispatchCount: number;
  materializationQueuedCount: number;
  manualReviewCount: number;
  receiptStatusCounts: Partial<Record<PlatformDatasetKernelRepairDispatchReceipt["status"], number>>;
  receipts: PlatformDatasetKernelRepairDispatchReceipt[];
}

export interface PlatformDatasetKernelRepairDispatchOptions extends PlatformTenantScope {
  namespace?: string;
  actor?: string;
  generatedAt?: string;
}

export interface PlatformDatasetKernelRepairDispatchWriteOptions
  extends PlatformDatasetKernelRepairDispatchOptions {
  materializations?: Pick<PlatformMaterializationPersistence, "upsertMaterializationJob">;
  receiptStore?: Pick<PlatformPersistenceService, "upsertRecord">;
}

export async function dispatchPlatformDatasetKernelRepairIntents(
  intents: PlatformDatasetKernelReadPlanRepairIntent[],
  options: PlatformDatasetKernelRepairDispatchWriteOptions = {}
): Promise<PlatformDatasetKernelRepairDispatchPlan> {
  const plan = platformDatasetKernelRepairDispatchPlan(intents, options);
  if (!options.materializations) return plan;
  const tenant = platformDatasetKernelRepairDispatchTenant(options);
  const namespace = options.namespace ?? "foundry";
  const materializations = options.materializations;
  const receipts = await mapWithConcurrency(
    plan.dispatches,
    PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY,
    async (dispatch) => {
      if (!dispatch.materializationJob) return platformDatasetKernelRepairDispatchReceipt(dispatch);
      await materializations.upsertMaterializationJob(namespace, dispatch.materializationJob, tenant);
      return platformDatasetKernelRepairDispatchReceipt(dispatch);
    }
  );
  const receiptStore = options.receiptStore;
  if (receiptStore) {
    await mapWithConcurrency(
      receipts,
      PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY,
      (receipt) =>
        receiptStore.upsertRecord(
          platformDatasetKernelRepairDispatchReceiptRecord(receipt, plan.generatedAt, namespace, tenant)
        )
    );
  }
  return {
    ...plan,
    execution: {
      kind: "platform_dataset_kernel_repair_dispatch_execution_receipt",
      generatedAt: plan.generatedAt,
      namespace,
      dispatchCount: receipts.length,
      materializationQueuedCount: receipts.filter((receipt) => receipt.status === "materialization_queued").length,
      manualReviewCount: receipts.filter((receipt) => receipt.status === "manual_review").length,
      receiptStatusCounts: platformDatasetKernelRepairReceiptStatusCounts(receipts),
      receipts
    }
  };
}

export function platformDatasetKernelRepairDispatchPlan(
  intents: PlatformDatasetKernelReadPlanRepairIntent[],
  options: PlatformDatasetKernelRepairDispatchOptions = {}
): PlatformDatasetKernelRepairDispatchPlan {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const dispatches = intents.map((intent) =>
    platformDatasetKernelRepairDispatch(intent, generatedAt, options)
  );
  const manualReviewItems = dispatches
    .filter((dispatch) => dispatch.status === "manual_review")
    .map(platformDatasetKernelRepairDispatchManualReviewDocketItem);
  return {
    kind: "platform_dataset_kernel_repair_dispatch_plan",
    generatedAt,
    dispatchCount: dispatches.length,
    queuedCount: dispatches.filter((dispatch) => dispatch.status === "queued").length,
    manualReviewCount: manualReviewItems.length,
    dispatchStatusCounts: platformDatasetKernelRepairDispatchStatusCounts(dispatches),
    dispatchActionCounts: platformDatasetKernelRepairDispatchActionCounts(dispatches),
    manualReviewDocket: platformDatasetKernelRepairDispatchManualReviewDocket(manualReviewItems),
    dispatches
  };
}

function platformDatasetKernelRepairDispatch(
  intent: PlatformDatasetKernelReadPlanRepairIntent,
  generatedAt: string,
  options: PlatformDatasetKernelRepairDispatchOptions
): PlatformDatasetKernelRepairDispatch {
  const materializationJob = platformDatasetKernelMaterializationRepairJob(intent, generatedAt, options);
  const dispatchId = `dataset-kernel-repair:${intent.ledgerTransactionId}:${intent.action}`;
  const base = {
    kind: "platform_dataset_kernel_repair_dispatch" as const,
    dispatchId,
    target: intent.target,
    action: intent.action,
    provider: intent.provider,
    datasetId: intent.dataset.datasetId,
    transactionId: intent.transactionId,
    ledgerTransactionId: intent.ledgerTransactionId,
    priority: intent.priority,
    ...(intent.governedStatus ? { governedStatus: intent.governedStatus } : {}),
    ...(intent.readPlanFailedProofStep ? { readPlanFailedProofStep: intent.readPlanFailedProofStep } : {}),
    attentionReasons: intent.attentionReasons
  };
  if (!materializationJob) {
    return {
      ...base,
      status: "manual_review",
      reason: platformDatasetKernelManualRepairReason(intent)
    };
  }
  return {
    ...base,
    status: "queued",
    reason: intent.action === "repair_projection"
      ? "queued projection rebuild from DatasetKernel read-plan repair intent"
      : "queued materialization refresh from DatasetKernel read-plan repair intent",
    materializationJob
  };
}

function platformDatasetKernelManualRepairReason(intent: PlatformDatasetKernelReadPlanRepairIntent): string {
  if (intent.target === "governance") return "schema or lineage governance repair requires review";
  if (intent.target === "ledger") return "projection ledger repair requires inspection";
  if (intent.target === "projection") return "projection repair requires provider-specific execution";
  return "no automatic materialization repair handler is registered for this provider";
}

function platformDatasetKernelRepairDispatchStatusCounts(
  dispatches: PlatformDatasetKernelRepairDispatch[]
): PlatformDatasetKernelRepairDispatchPlan["dispatchStatusCounts"] {
  return dispatches.reduce((counts, dispatch) => {
    counts[dispatch.status] = (counts[dispatch.status] ?? 0) + 1;
    return counts;
  }, {} as PlatformDatasetKernelRepairDispatchPlan["dispatchStatusCounts"]);
}

function platformDatasetKernelRepairDispatchActionCounts(
  dispatches: PlatformDatasetKernelRepairDispatch[]
): PlatformDatasetKernelRepairDispatchPlan["dispatchActionCounts"] {
  return dispatches.reduce((counts, dispatch) => {
    counts[dispatch.action] = (counts[dispatch.action] ?? 0) + 1;
    return counts;
  }, {} as PlatformDatasetKernelRepairDispatchPlan["dispatchActionCounts"]);
}

function platformDatasetKernelRepairReceiptStatusCounts(
  receipts: PlatformDatasetKernelRepairDispatchReceipt[]
): PlatformDatasetKernelRepairDispatchExecutionReceipt["receiptStatusCounts"] {
  return receipts.reduce((counts, receipt) => {
    counts[receipt.status] = (counts[receipt.status] ?? 0) + 1;
    return counts;
  }, {} as PlatformDatasetKernelRepairDispatchExecutionReceipt["receiptStatusCounts"]);
}

function platformDatasetKernelRepairDispatchTenant(
  options: PlatformDatasetKernelRepairDispatchOptions
): PlatformTenantScope {
  return {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  };
}
