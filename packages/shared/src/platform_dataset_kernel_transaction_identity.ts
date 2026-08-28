import type {
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_VERSION
} from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelDatasetOptionalKeyBlockers as datasetOptionalKeyBlockers } from "./platform_dataset_kernel_transaction_relations.js";
import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelTransactionIdentityBlockers(
  transaction: PlatformDatasetKernelTransaction
): string[] {
  return [
    ...platformDatasetKernelVersionBlockers(transaction.kernelVersion, "transaction_kernel_version_invalid"),
    ...platformDatasetKernelPrimitiveTableBlockers(
      transaction.tableId,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      "transaction_table_id_invalid"
    ),
    ...(nonBlankString(transaction.recordId) ? [] : ["transaction_record_id_missing"]),
    ...(nonBlankString(transaction.transactionId) ? [] : ["transaction_id_missing"]),
    ...(nonBlankString(transaction.dataset.datasetId) ? [] : ["transaction_dataset_id_missing"]),
    ...datasetOptionalKeyBlockers(transaction.dataset, {
      projectId: "transaction_dataset_project_id_invalid",
      resourceId: "transaction_dataset_resource_id_invalid",
      resourceType: "transaction_dataset_resource_type_invalid",
      objectTypeId: "transaction_dataset_object_type_id_invalid"
    })
  ];
}

export function platformDatasetKernelRowEventTransactionIdBlockers(
  transaction: PlatformDatasetKernelTransaction,
  event: PlatformDatasetKernelRowEvent
): string[] {
  const eventBlockerId = platformDatasetKernelRowEventBlockerId(event);
  return [
    ...(nonBlankString(event.transactionId) ? [] : [`row_event_transaction_id_missing:${eventBlockerId}`]),
    ...(nonBlankString(event.transactionId)
      && nonBlankString(transaction.transactionId)
      && event.transactionId !== transaction.transactionId
      ? [`row_event_transaction_mismatch:${eventBlockerId}`]
      : [])
  ];
}

export function platformDatasetKernelRowEventBlockerId(event: PlatformDatasetKernelRowEvent): string {
  return nonBlankString(event.eventId) ? event.eventId : "<missing-event-id>";
}

export function platformDatasetKernelVersionBlockers(version: unknown, blocker: string): string[] {
  return version === PLATFORM_DATASET_KERNEL_VERSION ? [] : [`${blocker}:${String(version)}`];
}

export function platformDatasetKernelPrimitiveTableBlockers(
  tableId: unknown,
  expectedTableId: string,
  blocker: string
): string[] {
  return tableId === expectedTableId ? [] : [`${blocker}:${String(tableId)}`];
}
