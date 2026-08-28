import type {
  PlatformDatasetKernelReadPlanRepairIntent,
  PlatformDatasetKernelReadPlanRepairTarget
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceRecord } from "./platform_persistence_primitives.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export const PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE =
  "platform_storage_kernel.repair_dispatch_receipt";

export type PlatformDatasetKernelRepairDispatchReceiptStatus =
  | "materialization_queued"
  | "manual_review";

export interface PlatformDatasetKernelRepairDispatchReceiptSource {
  dispatchId: string;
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
  materializationJob?: {
    jobId: string;
    materializationId: string;
  };
}

export interface PlatformDatasetKernelRepairDispatchReceipt {
  kind: "platform_dataset_kernel_repair_dispatch_receipt";
  dispatchId: string;
  status: PlatformDatasetKernelRepairDispatchReceiptStatus;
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
  materializationJobId?: string;
  materializationId?: string;
}

export function platformDatasetKernelRepairDispatchReceipt(
  dispatch: PlatformDatasetKernelRepairDispatchReceiptSource
): PlatformDatasetKernelRepairDispatchReceipt {
  return {
    kind: "platform_dataset_kernel_repair_dispatch_receipt",
    dispatchId: dispatch.dispatchId,
    status: dispatch.materializationJob ? "materialization_queued" : "manual_review",
    target: dispatch.target,
    action: dispatch.action,
    provider: dispatch.provider,
    datasetId: dispatch.datasetId,
    transactionId: dispatch.transactionId,
    ledgerTransactionId: dispatch.ledgerTransactionId,
    priority: dispatch.priority,
    ...(dispatch.governedStatus ? { governedStatus: dispatch.governedStatus } : {}),
    ...(dispatch.readPlanFailedProofStep ? { readPlanFailedProofStep: dispatch.readPlanFailedProofStep } : {}),
    attentionReasons: dispatch.attentionReasons,
    reason: dispatch.reason,
    ...(dispatch.materializationJob ? {
      materializationJobId: dispatch.materializationJob.jobId,
      materializationId: dispatch.materializationJob.materializationId
    } : {})
  };
}

export function platformDatasetKernelRepairDispatchReceiptRecord(
  receipt: PlatformDatasetKernelRepairDispatchReceipt,
  generatedAt: string,
  namespace: string,
  tenant: PlatformTenantScope
): PlatformPersistenceRecord<PlatformDatasetKernelRepairDispatchReceipt> {
  return {
    namespace,
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
    recordId: `${receipt.dispatchId}:${generatedAt}`,
    createdAt: generatedAt,
    updatedAt: generatedAt,
    ...tenant,
    payload: receipt
  };
}
