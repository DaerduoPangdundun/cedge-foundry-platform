import type {
  PlatformDatasetKernelContractPrimitive
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "#shared/platform-dataset-kernel";
import {
  encodePersistenceRecordCursor,
  persistenceNamespace
} from "./platform_persistence_helpers.js";
import type {
  PlatformDatasetKernelPrimitivePayload,
  PlatformDatasetKernelPrimitiveRecord,
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordQuery
} from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export type {
  PlatformDatasetKernelPrimitivePayload,
  PlatformDatasetKernelPrimitiveRecord
} from "./platform_dataset_kernel_projection_model.js";

export async function listPlatformDatasetKernelPrimitiveRecords(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  primitive: PlatformDatasetKernelContractPrimitive,
  query: PlatformDatasetKernelPrimitiveRecordQuery = {}
): Promise<PlatformDatasetKernelPrimitiveRecord[]> {
  return persistence.listRecords<PlatformDatasetKernelPrimitivePayload>({
    namespace: persistenceNamespace(query.namespace),
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive],
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    ...(query.cursor ? { cursor: query.cursor } : {}),
    ...(query.limit === undefined ? {} : { limit: query.limit }),
    ...primitivePayloadFilterQuery(primitive, query)
  });
}

export interface PlatformDatasetKernelPrimitiveRecordPageOptions {
  pageSize?: number;
  maxRecords: number;
}

/**
 * Reads primitive records across bounded persistence pages up to an explicit
 * total-result ceiling. There is deliberately no unbounded default: callers
 * must either page at their own boundary or provide a proof-derived maximum.
 */
export async function listPlatformDatasetKernelPrimitiveRecordPages(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  primitive: PlatformDatasetKernelContractPrimitive,
  query: PlatformDatasetKernelPrimitiveRecordQuery,
  options: PlatformDatasetKernelPrimitiveRecordPageOptions
): Promise<PlatformDatasetKernelPrimitiveRecord[]> {
  const pageSize = boundedPrimitivePageSize(options.pageSize ?? query.limit);
  const maxRecords = boundedPrimitiveMaxRecords(options.maxRecords);
  const records: PlatformDatasetKernelPrimitiveRecord[] = [];
  const seenRecordIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor = query.cursor;

  for (;;) {
    const remaining = maxRecords - records.length;
    if (remaining <= 0) break;
    const page = await listPlatformDatasetKernelPrimitiveRecords(persistence, primitive, {
      ...query,
      limit: Math.min(pageSize, remaining),
      ...(cursor ? { cursor } : {})
    });
    if (!page.length) break;
    for (const record of page) {
      if (seenRecordIds.has(record.recordId)) {
        throw new Error(`dataset kernel ${primitive} pagination returned duplicate record ${record.recordId}`);
      }
      seenRecordIds.add(record.recordId);
      records.push(record);
    }
    if (page.length < Math.min(pageSize, remaining)) break;
    const nextCursor = encodePersistenceRecordCursor(page[page.length - 1]);
    if (seenCursors.has(nextCursor) || nextCursor === cursor) {
      throw new Error(`dataset kernel ${primitive} pagination cursor did not advance`);
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return records;
}

export async function readPlatformDatasetKernelPrimitiveCounts(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  primitives: PlatformDatasetKernelContractPrimitive[],
  query: PlatformDatasetKernelPrimitiveRecordQuery = {}
): Promise<Record<PlatformDatasetKernelContractPrimitive, number>> {
  const pages = await Promise.all(primitives.map((primitive) =>
    listPlatformDatasetKernelPrimitiveRecords(persistence, primitive, query)
  ));
  return Object.fromEntries(primitives.map((primitive, index) => [
    primitive,
    pages[index]?.length ?? 0
  ])) as Record<PlatformDatasetKernelContractPrimitive, number>;
}

function primitivePayloadFilterQuery(
  primitive: PlatformDatasetKernelContractPrimitive,
  query: PlatformDatasetKernelPrimitiveRecordQuery
): Pick<PlatformPersistenceRecordQuery, "payloadTextFilters"> {
  const payloadTextFilters: PlatformPersistenceRecordPayloadTextFilter[] = [];
  if (query.datasetId && primitiveHasDataset(primitive)) {
    payloadTextFilters.push({ path: ["dataset", "datasetId"], equals: query.datasetId });
  }
  if (query.projectId && primitiveHasDataset(primitive)) {
    payloadTextFilters.push({ path: ["dataset", "projectId"], equals: query.projectId });
  }
  if (query.resourceId && primitiveHasDataset(primitive)) {
    payloadTextFilters.push({ path: ["dataset", "resourceId"], equals: query.resourceId });
  }
  if (query.resourceType && primitiveHasDataset(primitive)) {
    payloadTextFilters.push({ path: ["dataset", "resourceType"], equals: query.resourceType });
  }
  if (query.objectTypeId && primitiveHasDataset(primitive)) {
    payloadTextFilters.push({ path: ["dataset", "objectTypeId"], equals: query.objectTypeId });
  }
  if (query.transactionId && primitiveHasTransactionId(primitive)) {
    payloadTextFilters.push({ path: ["transactionId"], equals: query.transactionId });
  }
  if (query.provider && primitiveHasProviderSource(primitive)) {
    payloadTextFilters.push({ path: ["source", "provider"], equals: query.provider });
  }
  if (query.recordId) {
    payloadTextFilters.push({ path: ["recordId"], equals: query.recordId });
  }
  return payloadTextFilters.length ? { payloadTextFilters } : {};
}

function primitiveHasDataset(primitive: PlatformDatasetKernelContractPrimitive): boolean {
  return primitive === "dataset_transaction" || primitive === "row_event" || primitive === "active_view";
}

function primitiveHasTransactionId(primitive: PlatformDatasetKernelContractPrimitive): boolean {
  return primitive === "dataset_transaction" || primitive === "row_event" || primitive === "active_view";
}

function primitiveHasProviderSource(primitive: PlatformDatasetKernelContractPrimitive): boolean {
  return primitive === "dataset_transaction" || primitive === "row_event";
}

function boundedPrimitivePageSize(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value!) : 500, 500));
}

function boundedPrimitiveMaxRecords(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new Error("dataset kernel primitive maxRecords must be a finite non-negative integer");
  return Math.floor(value);
}
