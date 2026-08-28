import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import {
  readPlatformDatasetKernelDatasetActiveView
} from "./platform_dataset_kernel_projection_reader.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export function readDatasetKernelGovernedActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId">
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return readPlatformDatasetKernelDatasetActiveView(persistence, dataset, query);
}
