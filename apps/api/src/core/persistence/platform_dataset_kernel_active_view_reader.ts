import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef
} from "#shared/platform-dataset-kernel";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "#shared/platform-dataset-kernel";
import { persistenceNamespace } from "./platform_persistence_helpers.js";
import type {
  PlatformDatasetKernelActiveViewInventoryItem,
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordQuery
} from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export async function listPlatformDatasetKernelActiveViewRecords(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider"> = {}
): Promise<Array<PlatformPersistenceRecord<PlatformDatasetKernelActiveView>>> {
  return persistence.listRecords<PlatformDatasetKernelActiveView>({
    namespace: persistenceNamespace(query.namespace),
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    ...(query.cursor ? { cursor: query.cursor } : {}),
    ...(query.limit === undefined ? {} : { limit: query.limit }),
    ...activeViewPayloadFilterQuery(query)
  });
}

export async function listPlatformDatasetKernelActiveViewInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider"> = {}
): Promise<PlatformDatasetKernelActiveViewInventoryItem[]> {
  const records = await listPlatformDatasetKernelActiveViewRecords(persistence, query);
  return records.map((record) => ({
    recordId: record.recordId,
    datasetId: record.payload.dataset.datasetId,
    viewId: record.payload.viewId,
    ...(record.payload.transactionId ? { transactionId: record.payload.transactionId } : {}),
    ...(record.payload.coverage ? { coverage: record.payload.coverage } : {}),
    ...(record.payload.rowCount === undefined ? {} : { rowCount: record.payload.rowCount }),
    updatedAt: record.updatedAt
  }));
}

export async function readPlatformDatasetKernelActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider"> = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  if (typeof persistence.listRecords !== "function") return undefined;
  const readablePersistence: Pick<PlatformPersistenceService, "listRecords"> = {
    listRecords: persistence.listRecords.bind(persistence)
  };
  const records = await listPlatformDatasetKernelActiveViewRecords(readablePersistence, {
    ...query,
    limit: query.limit ?? 1
  });
  return records[0]?.payload;
}

export async function readPlatformDatasetKernelDatasetActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId"> = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return readPlatformDatasetKernelActiveView(persistence, {
    ...query,
    datasetId: dataset.datasetId,
    ...(dataset.projectId ? { projectId: dataset.projectId } : {}),
    ...(dataset.resourceId ? { resourceId: dataset.resourceId } : {}),
    ...(dataset.resourceType ? { resourceType: dataset.resourceType } : {}),
    ...(dataset.objectTypeId ? { objectTypeId: dataset.objectTypeId } : {})
  });
}

export async function readPlatformDatasetKernelConfirmedActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  writeProjection: { activeView?: PlatformDatasetKernelActiveView } | undefined,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId" | "transactionId"> = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  const activeView = writeProjection?.activeView;
  if (!activeView) return undefined;
  return readPlatformDatasetKernelActiveView(persistence, {
    ...query,
    datasetId: activeView.dataset.datasetId,
    ...(activeView.dataset.projectId ? { projectId: activeView.dataset.projectId } : {}),
    ...(activeView.dataset.resourceId ? { resourceId: activeView.dataset.resourceId } : {}),
    ...(activeView.dataset.resourceType ? { resourceType: activeView.dataset.resourceType } : {}),
    ...(activeView.dataset.objectTypeId ? { objectTypeId: activeView.dataset.objectTypeId } : {}),
    transactionId: activeView.transactionId,
    limit: query.limit ?? 1
  });
}

function activeViewPayloadFilterQuery(
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider">
): Pick<PlatformPersistenceRecordQuery, "payloadTextFilters"> {
  const payloadTextFilters: PlatformPersistenceRecordPayloadTextFilter[] = [];
  for (const [field, path] of [
    ["datasetId", ["dataset", "datasetId"]],
    ["projectId", ["dataset", "projectId"]],
    ["resourceId", ["dataset", "resourceId"]],
    ["resourceType", ["dataset", "resourceType"]],
    ["objectTypeId", ["dataset", "objectTypeId"]]
  ] as const) {
    const equals = query[field];
    if (equals) payloadTextFilters.push({ path: [...path], equals });
  }
  if (query.transactionId) {
    payloadTextFilters.push({ path: ["transactionId"], equals: query.transactionId });
  }
  if (query.recordId) {
    payloadTextFilters.push({ path: ["recordId"], equals: query.recordId });
  }
  return payloadTextFilters.length ? { payloadTextFilters } : {};
}
