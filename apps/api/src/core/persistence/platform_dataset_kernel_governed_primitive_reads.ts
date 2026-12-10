import { hydrateDatasetKernelRowEventRecords } from "./platform_dataset_kernel_row_event_hydration.js";
export { hydrateDatasetKernelRowEventRecords } from "./platform_dataset_kernel_row_event_hydration.js";
import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import {
  listPlatformDatasetKernelPrimitiveRecordPages,
  listPlatformDatasetKernelPrimitiveRecords
} from "./platform_dataset_kernel_primitive_reader.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
export async function readDatasetKernelDatasetTransaction(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelTransaction | undefined> {
  if (typeof persistence.listRecords !== "function" || !query.transactionId) return undefined;
  const records = await listPlatformDatasetKernelPrimitiveRecords(
    persistence as Pick<PlatformPersistenceService, "listRecords">,
    "dataset_transaction",
    {
      ...query,
      datasetId: dataset.datasetId,
      ...datasetScopeQuery(dataset),
      limit: 1
    }
  );
  return records[0]?.payload as PlatformDatasetKernelTransaction | undefined;
}

export async function readDatasetKernelSchemaGovernance(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  schemaGovernance: Pick<PlatformDatasetKernelSchemaGovernance, "recordId"> | undefined,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelSchemaGovernance | undefined> {
  if (typeof persistence.listRecords !== "function" || !schemaGovernance?.recordId) return undefined;
  const records = await listPlatformDatasetKernelPrimitiveRecords(
    persistence as Pick<PlatformPersistenceService, "listRecords">,
    "schema_governance",
    { ...query, recordId: schemaGovernance.recordId, limit: 1 }
  );
  return records[0]?.payload as PlatformDatasetKernelSchemaGovernance | undefined;
}

export async function readDatasetKernelLineageContract(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords">>,
  lineage: Pick<PlatformDatasetKernelLineageContract, "recordId"> | undefined,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelLineageContract | undefined> {
  if (typeof persistence.listRecords !== "function" || !lineage?.recordId) return undefined;
  const records = await listPlatformDatasetKernelPrimitiveRecords(
    persistence as Pick<PlatformPersistenceService, "listRecords">,
    "lineage_contract",
    { ...query, recordId: lineage.recordId, limit: 1 }
  );
  return records[0]?.payload as PlatformDatasetKernelLineageContract | undefined;
}

export async function readDatasetKernelRowEvents(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "dataConnectionMirrorDataset">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  transaction: PlatformDatasetKernelTransaction,
  expectedCount: number,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelRowEvent[]> {
  if (typeof persistence.listRecords !== "function" || expectedCount <= 0) return [];
  const records = await listPlatformDatasetKernelPrimitiveRecordPages(
    persistence as Pick<PlatformPersistenceService, "listRecords">,
    "row_event",
    {
      ...query,
      datasetId: dataset.datasetId,
      ...datasetScopeQuery(dataset),
      provider: transaction.source.provider,
      transactionId: transaction.transactionId
    },
    {
      pageSize: 500,
      maxRecords: expectedCount + 1
    }
  );
  return hydrateDatasetKernelRowEventRecords(persistence, records, query, transaction);
}

function datasetScopeQuery(
  dataset: Pick<PlatformDatasetKernelDatasetRef, "projectId" | "resourceId" | "resourceType" | "objectTypeId">
): Pick<PlatformDatasetKernelPrimitiveRecordQuery, "projectId" | "resourceId" | "resourceType" | "objectTypeId"> {
  return {
    ...(dataset.projectId ? { projectId: dataset.projectId } : {}),
    ...(dataset.resourceId ? { resourceId: dataset.resourceId } : {}),
    ...(dataset.resourceType ? { resourceType: dataset.resourceType } : {}),
    ...(dataset.objectTypeId ? { objectTypeId: dataset.objectTypeId } : {})
  };
}
