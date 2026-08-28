import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef
} from "#shared/platform-dataset-kernel";
import {
  readPlatformDatasetKernelDatasetActiveView as readActiveViewDatasetActiveView
} from "./platform_dataset_kernel_active_view_reader.js";
import {
  emptyPlatformDatasetKernelPrimitiveRuntimeInventory as emptyPublishPrimitiveRuntimeInventory,
  readPlatformDatasetKernelProjectionPublishInventory as readPublishProjectionPublishInventory,
  readPlatformDatasetKernelPrimitiveRuntimeInventory as readPublishPrimitiveRuntimeInventory
} from "./platform_dataset_kernel_publish_inventory_reader.js";
import {
  type PlatformDatasetKernelProjectionPublishInventory,
  type PlatformDatasetKernelPrimitiveRuntimeInventory,
  type PlatformDatasetKernelPrimitiveRuntimeInventoryQuery,
  type PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export type {
  PlatformDatasetKernelProjectionPublishInventory,
  PlatformDatasetKernelPrimitiveRuntimeInventory,
  PlatformDatasetKernelPrimitiveRuntimeInventoryQuery
};

export function emptyPlatformDatasetKernelPrimitiveRuntimeInventory(): PlatformDatasetKernelPrimitiveRuntimeInventory {
  return emptyPublishPrimitiveRuntimeInventory();
}

export async function readPlatformDatasetKernelPrimitiveRuntimeInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords" | "listTransactions">,
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery = {}
): Promise<PlatformDatasetKernelPrimitiveRuntimeInventory> {
  return readPublishPrimitiveRuntimeInventory(persistence, query);
}

export async function readPlatformDatasetKernelProjectionPublishInventory(
  persistence: Pick<PlatformPersistenceService, "listTransactions">,
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery = {}
): Promise<PlatformDatasetKernelProjectionPublishInventory> {
  return readPublishProjectionPublishInventory(persistence, {
    namespace: query.namespace,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    limit: query.publishLimit ?? 20
  });
}

export async function readPlatformDatasetKernelDatasetActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId"> = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return readActiveViewDatasetActiveView(persistence, dataset, query);
}
