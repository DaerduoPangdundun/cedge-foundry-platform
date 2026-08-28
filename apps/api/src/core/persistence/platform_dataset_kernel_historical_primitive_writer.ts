import type {
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "#shared/platform-dataset-kernel";
import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";

type HistoricalPrimitive = "dataset_transaction" | "row_event" | "lineage_contract";
type HistoricalPrimitivePayload =
  | PlatformDatasetKernelTransaction
  | PlatformDatasetKernelRowEvent
  | PlatformDatasetKernelLineageContract;

export function platformDatasetKernelHistoricalPrimitiveWriteOperation(
  scope: { namespace: string; organizationId?: string; spaceId?: string },
  area: string,
  primitive: HistoricalPrimitive,
  payload: HistoricalPrimitivePayload,
  recordId: string,
  updatedAt: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: {
      ...scope,
      area,
      recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive],
      recordId,
      payload,
      createdAt: updatedAt,
      updatedAt
    }
  };
}
