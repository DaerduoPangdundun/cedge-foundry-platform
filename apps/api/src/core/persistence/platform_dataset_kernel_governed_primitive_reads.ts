import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import {
  platformDatasetKernelRowEventFromDataConnectionMirror
} from "#shared/platform-dataset-kernel";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformDatasetKernelDataConnectionRowEventReference,
  PlatformDatasetKernelStoredRowEvent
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
  provider: PlatformDatasetKernelProvider,
  expectedCount: number,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelRowEvent[]> {
  if (typeof persistence.listRecords !== "function" || expectedCount <= 0 || !query.transactionId) return [];
  const records = await listPlatformDatasetKernelPrimitiveRecordPages(
    persistence as Pick<PlatformPersistenceService, "listRecords">,
    "row_event",
    {
      ...query,
      datasetId: dataset.datasetId,
      ...datasetScopeQuery(dataset),
      provider
    },
    {
      pageSize: 500,
      maxRecords: expectedCount + 1
    }
  );
  return hydrateDatasetKernelRowEventRecords(persistence, records, query);
}

/**
 * Expand provider-specific row-event references after the generic primitive
 * scan.  Inline primitives remain untouched, which keeps legacy rows and all
 * non-Data-Connection providers backwards compatible.
 */
export async function hydrateDatasetKernelRowEventRecords(
  persistence: Partial<Pick<PlatformPersistenceService, "dataConnectionMirrorDataset">>,
  records: Array<{ namespace: string; payload: unknown }>,
  query: Pick<PlatformDatasetKernelPrimitiveRecordQuery, "namespace" | "organizationId" | "spaceId">
): Promise<PlatformDatasetKernelRowEvent[]> {
  const references: Array<{
    index: number;
    payload: PlatformDatasetKernelStoredRowEvent;
    reference: PlatformDatasetKernelDataConnectionRowEventReference;
  }> = [];
  const hydratedByIndex = new Map<number, PlatformDatasetKernelRowEvent>();

  records.forEach((record, index) => {
    const payload = record.payload as PlatformDatasetKernelStoredRowEvent;
    const reference = payload?.dataConnectionRowEventReference;
    if (!reference) {
      return;
    }
    references.push({ index, payload, reference });
  });

  if (!references.length) return records.map((record) => record.payload as PlatformDatasetKernelRowEvent);
  const datasetPersistence = persistence.dataConnectionMirrorDataset;
  if (!datasetPersistence) {
    // A compact reference without the authoritative mirror reader must never
    // be treated as an empty inline payload.  Omitting it causes the governed
    // row-event proof to fail closed with missing_row_events.
    return records
      .filter((record) => !(record.payload as PlatformDatasetKernelStoredRowEvent)?.dataConnectionRowEventReference)
      .map((record) => record.payload as PlatformDatasetKernelRowEvent);
  }

  const eventsById = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
  for (let offset = 0; offset < references.length; offset += 1000) {
    const batch = references.slice(offset, offset + 1000);
    const events = await datasetPersistence.listRowEvents(
      batch[0]?.reference.namespace ?? query.namespace ?? "default",
      batch.length,
      {
        ...(query.organizationId ? { organizationId: query.organizationId } : {}),
        ...(query.spaceId ? { spaceId: query.spaceId } : {}),
        eventIds: batch.map((item) => item.reference.eventId)
      }
    );
    for (const event of events) eventsById.set(event.eventId, event);
  }

  for (const { index, payload, reference } of references) {
    const event = eventsById.get(reference.eventId);
    if (!event || !dataConnectionRowEventReferenceMatches(payload, event)) continue;
    hydratedByIndex.set(index, platformDatasetKernelRowEventFromDataConnectionMirror(
      event,
      payload.schemaGovernance,
      payload.transactionId ?? event.runId
    ));
  }
  return records.flatMap((record, index) => {
    const payload = record.payload as PlatformDatasetKernelStoredRowEvent;
    const reference = payload?.dataConnectionRowEventReference;
    if (!reference) return [payload as PlatformDatasetKernelRowEvent];
    const hydrated = hydratedByIndex.get(index);
    return hydrated ? [hydrated] : [];
  });
}

function dataConnectionRowEventReferenceMatches(
  stored: PlatformDatasetKernelStoredRowEvent,
  event: DataConnectionMirroredDatasetRowEventRecord
): boolean {
  return stored.eventId === event.eventId
    && stored.rowId === event.rowId
    && stored.operation === event.operation
    && stored.contentDigest === event.contentDigest
    && stored.source.sourceId === event.sourceId
    && (stored.source.mirrorId ?? "") === event.mirrorId;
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
