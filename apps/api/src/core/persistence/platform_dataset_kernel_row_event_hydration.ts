import type { PlatformDatasetKernelRowEvent, PlatformDatasetKernelTransaction } from "#shared/platform-dataset-kernel";
import {
  platformDatasetKernelRowEventFromDataConnectionMirror
} from "#shared/platform-dataset-kernel";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery,
  PlatformDatasetKernelStoredRowEvent
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  isCompactProjectFileRowEvent,
  projectFileRowEventStorageContext,
  restoreCompactProjectFileRowEvent
} from "./platform_dataset_kernel_project_file_row_event_storage.js";

interface ReferencedRowEvents {
  namespace: string;
  mirrorId: string;
  entries: Array<{ index: number; eventId: string; payload: PlatformDatasetKernelStoredRowEvent }>;
}

export async function hydrateDatasetKernelRowEventRecords(
  persistence: Partial<Pick<PlatformPersistenceService, "dataConnectionMirrorDataset">>,
  records: Array<{ namespace: string; recordId?: string; payload: unknown }>,
  query: Pick<PlatformDatasetKernelPrimitiveRecordQuery, "namespace" | "organizationId" | "spaceId">,
  transaction?: PlatformDatasetKernelTransaction
): Promise<PlatformDatasetKernelRowEvent[]> {
  const projectFiles = projectFileRowEventStorageContext(transaction);
  const inlineEvent = ({ payload, recordId }: { payload: unknown; recordId?: string }): PlatformDatasetKernelRowEvent[] => {
    if (!isCompactProjectFileRowEvent(payload)) return [payload as PlatformDatasetKernelRowEvent];
    const restored = restoreCompactProjectFileRowEvent(payload, recordId, projectFiles);
    return restored ? [restored] : [];
  };
  const datasetPersistence = persistence.dataConnectionMirrorDataset;
  if (!datasetPersistence) {
    // A compact reference without the authoritative mirror reader must never
    // be treated as an empty inline payload.  Omitting it causes the governed
    // row-event proof to fail closed with missing_row_events.
    return records
      .filter((record) => !(record.payload as PlatformDatasetKernelStoredRowEvent)?.dataConnectionRowEventReference)
      .flatMap(inlineEvent);
  }

  const referencesByMirror = new Map<string, ReferencedRowEvents>();
  records.forEach((record, index) => {
    const payload = record.payload as PlatformDatasetKernelStoredRowEvent;
    const reference = payload?.dataConnectionRowEventReference;
    const mirrorId = payload?.source?.mirrorId;
    if (reference?.kind !== "platform_dataset_kernel_data_connection_row_event_reference"
      || typeof reference.eventId !== "string" || !reference.eventId.trim()
      || typeof mirrorId !== "string" || !mirrorId.trim()) return;
    const namespace = reference.namespace ?? query.namespace ?? record.namespace;
    const key = JSON.stringify([namespace, mirrorId]);
    let group = referencesByMirror.get(key);
    if (!group) {
      group = { namespace, mirrorId, entries: [] };
      referencesByMirror.set(key, group);
    }
    group.entries.push({ index, payload, eventId: reference.eventId });
  });

  const hydratedByIndex = new Map<number, PlatformDatasetKernelRowEvent>();
  for (const { namespace, mirrorId, entries } of referencesByMirror.values()) {
    const eventIds = [...new Set(entries.map(entry => entry.eventId))];
    const eventsById = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
    const scope = { organizationId: query.organizationId, spaceId: query.spaceId, mirrorId };
    for (let offset = 0; offset < eventIds.length; offset += 1000) {
      const batch = eventIds.slice(offset, offset + 1000);
      const events = await datasetPersistence.listRowEvents(namespace, batch.length, { ...scope, eventIds: batch });
      for (const event of events) eventsById.set(event.eventId, event);
      const missingEventIds = batch.filter(eventId => !eventsById.has(eventId));
      if (missingEventIds.length && datasetPersistence.readLegacyImportedRowEvents) {
        const recovered = await datasetPersistence.readLegacyImportedRowEvents(namespace, { ...scope, eventIds: missingEventIds });
        for (const event of recovered) {
          if (!eventsById.has(event.eventId)) eventsById.set(event.eventId, event);
        }
      }
    }
    for (const { index, payload, eventId } of entries) {
      const event = eventsById.get(eventId);
      if (!event || !dataConnectionRowEventReferenceMatches(payload, event)) continue;
      hydratedByIndex.set(index, platformDatasetKernelRowEventFromDataConnectionMirror(
        event, payload.schemaGovernance, payload.transactionId ?? event.runId
      ));
    }
  }
  return records.flatMap((record, index) => {
    const payload = record.payload as PlatformDatasetKernelStoredRowEvent;
    const reference = payload?.dataConnectionRowEventReference;
    if (!reference) return inlineEvent(record);
    const hydrated = hydratedByIndex.get(index);
    return hydrated ? [hydrated] : [];
  });
}

function dataConnectionRowEventReferenceMatches(
  stored: PlatformDatasetKernelStoredRowEvent,
  event: DataConnectionMirroredDatasetRowEventRecord
): boolean {
  const { dataset, source } = stored;
  if (!dataset || source?.provider !== "data_connection_mirror") return false;
  // An event ID can occur in retained generations. Hydrate only the source run and dataset scope pinned by the proof.
  return stored.eventId === event.eventId
    && stored.rowId === event.rowId
    && stored.operation === event.operation
    && stored.contentDigest === event.contentDigest
    && stored.sourcePrimaryKey === event.sourcePrimaryKey
    && stored.committedAt === event.committedAt
    && stored.ingestedAt === (event.ingestedAt || undefined)
    && stored.deletedAt === (event.deletedAt || undefined)
    && source.sourceId === event.sourceId
    && source.sourceInstanceId === (event.sourceInstanceId || undefined)
    && source.sourceSystem === event.provenance?.sourceSystem
    && source.runId === event.runId
    && source.mirrorId === event.mirrorId
    && dataset.datasetId === (event.targetDatasetId ?? event.mirrorId)
    && dataset.projectId === (event.projectId || undefined)
    && dataset.resourceId === (event.resourceId || undefined)
    && dataset.resourceType === (event.resourceType || undefined)
    && dataset.objectTypeId === (event.targetObjectTypeId || undefined);
}
