import type { PlatformDatasetKernelRepairDispatchManualReviewDocket } from "./platform_dataset_kernel_repair_docket.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE
} from "./platform_dataset_kernel_repair_receipt.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
  type PlatformDatasetKernelRepairReviewExternalReferenceInventory
} from "./platform_dataset_kernel_repair_review_external_reference.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
  type PlatformDatasetKernelRepairReviewLifecycleInventory
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import type { PlatformDatasetKernelRepairReviewBacklog } from "./platform_dataset_kernel_repair_review_backlog.js";

export interface PlatformDatasetKernelRepairStorageKernelStatus {
  kind: "platform_dataset_kernel_repair_storage_kernel_status";
  namespace: string;
  area: "dataset-kernel";
  receiptRecordType: typeof PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE;
  lifecycleRecordType: typeof PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE;
  externalReferenceRecordType: typeof PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE;
  routingStatus: PlatformDatasetKernelRepairReviewBacklog["routingDecision"]["status"];
  routingOwner: PlatformDatasetKernelRepairReviewBacklog["routingDecision"]["owner"];
  controlAction: PlatformDatasetKernelRepairReviewBacklog["routingDecision"]["controlAction"];
  nextReviewCount: number;
  manualReviewCount: number;
  manualReviewProofStepCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["readPlanFailedProofStepCounts"];
  lifecycleRecordCount: number;
  lifecycleStatusCounts: PlatformDatasetKernelRepairReviewLifecycleInventory["statusCounts"];
  lifecycleRoutingStatusCounts: PlatformDatasetKernelRepairReviewLifecycleInventory["routingStatusCounts"];
  lifecycleRoutingOwnerCounts: PlatformDatasetKernelRepairReviewLifecycleInventory["routingOwnerCounts"];
  lifecycleControlActionCounts: PlatformDatasetKernelRepairReviewLifecycleInventory["controlActionCounts"];
  externalReferenceCount: number;
  externalReferenceSystemCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalSystemCounts"];
  externalReferenceStatusCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalStatusCounts"];
}

export function platformDatasetKernelRepairStorageKernelStatus(
  namespace: string,
  manualReviewDocket: PlatformDatasetKernelRepairDispatchManualReviewDocket,
  reviewLifecycleInventory: PlatformDatasetKernelRepairReviewLifecycleInventory,
  reviewExternalReferenceInventory: PlatformDatasetKernelRepairReviewExternalReferenceInventory,
  reviewBacklog: PlatformDatasetKernelRepairReviewBacklog
): PlatformDatasetKernelRepairStorageKernelStatus {
  return {
    kind: "platform_dataset_kernel_repair_storage_kernel_status",
    namespace,
    area: "dataset-kernel",
    receiptRecordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
    lifecycleRecordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
    externalReferenceRecordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
    routingStatus: reviewBacklog.routingDecision.status,
    routingOwner: reviewBacklog.routingDecision.owner,
    controlAction: reviewBacklog.routingDecision.controlAction,
    nextReviewCount: reviewBacklog.routingDecision.nextReviewCount,
    manualReviewCount: manualReviewDocket.itemCount,
    manualReviewProofStepCounts: manualReviewDocket.readPlanFailedProofStepCounts,
    lifecycleRecordCount: reviewLifecycleInventory.recordCount,
    lifecycleStatusCounts: reviewLifecycleInventory.statusCounts,
    lifecycleRoutingStatusCounts: reviewLifecycleInventory.routingStatusCounts,
    lifecycleRoutingOwnerCounts: reviewLifecycleInventory.routingOwnerCounts,
    lifecycleControlActionCounts: reviewLifecycleInventory.controlActionCounts,
    externalReferenceCount: reviewExternalReferenceInventory.referenceCount,
    externalReferenceSystemCounts: reviewExternalReferenceInventory.externalSystemCounts,
    externalReferenceStatusCounts: reviewExternalReferenceInventory.externalStatusCounts
  };
}
