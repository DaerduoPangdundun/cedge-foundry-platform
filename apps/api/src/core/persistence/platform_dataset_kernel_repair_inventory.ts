import {
  platformDatasetKernelRepairDispatchManualReviewDocket,
  platformDatasetKernelRepairDispatchManualReviewDocketItem,
  type PlatformDatasetKernelRepairDispatchManualReviewDocket
} from "./platform_dataset_kernel_repair_docket.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
  type PlatformDatasetKernelRepairDispatchReceipt
} from "./platform_dataset_kernel_repair_receipt.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
  platformDatasetKernelRepairReviewExternalReferenceInventory,
  type PlatformDatasetKernelRepairReviewExternalReferenceInventory,
  type PlatformDatasetKernelRepairReviewExternalReferenceRecord
} from "./platform_dataset_kernel_repair_review_external_reference.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
  platformDatasetKernelRepairReviewLifecycleInventory,
  type PlatformDatasetKernelRepairReviewLifecycleInventory,
  type PlatformDatasetKernelRepairReviewLifecycleRecord
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import {
  platformDatasetKernelRepairReviewBacklog,
  type PlatformDatasetKernelRepairReviewBacklog
} from "./platform_dataset_kernel_repair_review_backlog.js";
import {
  platformDatasetKernelRepairStorageKernelStatus,
  type PlatformDatasetKernelRepairStorageKernelStatus
} from "./platform_dataset_kernel_repair_storage_status.js";
import { listAllPersistenceRecords } from "./platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface PlatformDatasetKernelRepairDispatchReceiptInventory {
  kind: "platform_dataset_kernel_repair_dispatch_receipt_inventory";
  generatedAt: string;
  namespace: string;
  receiptCount: number;
  materializationQueuedCount: number;
  manualReviewCount: number;
  storageKernelStatus: PlatformDatasetKernelRepairStorageKernelStatus;
  manualReviewDocket: PlatformDatasetKernelRepairDispatchManualReviewDocket;
  reviewLifecycleInventory: PlatformDatasetKernelRepairReviewLifecycleInventory;
  reviewExternalReferenceInventory: PlatformDatasetKernelRepairReviewExternalReferenceInventory;
  reviewBacklog: PlatformDatasetKernelRepairReviewBacklog;
  receipts: PlatformDatasetKernelRepairDispatchReceipt[];
}

export interface PlatformDatasetKernelRepairDispatchReceiptInventoryQuery extends PlatformTenantScope {
  namespace?: string;
  limit?: number;
}

export async function readPlatformDatasetKernelRepairDispatchReceiptInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  query: PlatformDatasetKernelRepairDispatchReceiptInventoryQuery = {}
): Promise<PlatformDatasetKernelRepairDispatchReceiptInventory> {
  const namespace = query.namespace ?? "foundry";
  const receiptLimit = boundedRepairInventoryReceiptLimit(query.limit);
  const receipts = (await listAllPersistenceRecords<PlatformDatasetKernelRepairDispatchReceipt>(persistence, {
    namespace,
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
    organizationId: query.organizationId,
    spaceId: query.spaceId
  })).map((record) => record.payload);
  const reviewLifecycleRecords = (await listAllPersistenceRecords<PlatformDatasetKernelRepairReviewLifecycleRecord>(persistence, {
    namespace,
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
    organizationId: query.organizationId,
    spaceId: query.spaceId
  })).map((record) => record.payload);
  const reviewExternalReferenceRecords =
    (await listAllPersistenceRecords<PlatformDatasetKernelRepairReviewExternalReferenceRecord>(persistence, {
      namespace,
      area: "dataset-kernel",
      recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
      organizationId: query.organizationId,
      spaceId: query.spaceId
    })).map((record) => record.payload);
  const manualReviewItems = receipts
    .filter((receipt) => receipt.status === "manual_review")
    .map(platformDatasetKernelRepairDispatchManualReviewDocketItem);
  const manualReviewDocket = platformDatasetKernelRepairDispatchManualReviewDocket(manualReviewItems);
  const reviewLifecycleInventory = platformDatasetKernelRepairReviewLifecycleInventory(reviewLifecycleRecords);
  const reviewExternalReferenceInventory =
    platformDatasetKernelRepairReviewExternalReferenceInventory(reviewExternalReferenceRecords);
  const reviewBacklog = platformDatasetKernelRepairReviewBacklog(
    manualReviewDocket,
    reviewLifecycleInventory,
    reviewExternalReferenceInventory
  );
  return {
    kind: "platform_dataset_kernel_repair_dispatch_receipt_inventory",
    generatedAt: new Date().toISOString(),
    namespace,
    receiptCount: receipts.length,
    materializationQueuedCount: receipts.filter((receipt) => receipt.status === "materialization_queued").length,
    manualReviewCount: manualReviewItems.length,
    storageKernelStatus: platformDatasetKernelRepairStorageKernelStatus(
      namespace,
      manualReviewDocket,
      reviewLifecycleInventory,
      reviewExternalReferenceInventory,
      reviewBacklog
    ),
    manualReviewDocket,
    reviewLifecycleInventory,
    reviewExternalReferenceInventory,
    reviewBacklog,
    receipts: receipts.slice(0, receiptLimit)
  };
}

function boundedRepairInventoryReceiptLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 20;
  return Math.max(1, Math.min(Math.floor(value), 500));
}
