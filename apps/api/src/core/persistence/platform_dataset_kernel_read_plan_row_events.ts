import type { PlatformDatasetKernelDatasetRef, PlatformDatasetKernelRowEvent } from "#shared/platform-dataset-kernel";
import { encodePersistenceRecordCursor } from "./platform_persistence_helpers.js";
import { listPlatformDatasetKernelPrimitiveRecordPages } from "./platform_dataset_kernel_primitive_reader.js";
import { hydrateDatasetKernelRowEventRecords } from "./platform_dataset_kernel_governed_primitive_reads.js";
import type { PlatformDatasetKernelPrimitiveRecordQuery } from "./platform_dataset_kernel_projection_model.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "./platform_dataset_kernel_read_planner.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export interface PlatformDatasetKernelReadPlanRowEventsResult {
  kind: "platform_dataset_kernel_read_plan_row_events_result";
  result: PlatformDatasetKernelReadPlanResult;
  rowEvents: PlatformDatasetKernelRowEvent[];
  page: {
    limit: number;
    returned: number;
    hasMore: boolean;
    nextCursor?: string;
  };
}

export const PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_DEFAULT = 100;
export const PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX = 500;

function governedRowEventPageLimit(value: number | undefined): number {
  const limit = value ?? PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_DEFAULT;
  if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit < 1) {
    throw new Error("dataset kernel row-event page limit must be a positive integer");
  }
  if (limit > PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX) {
    throw new Error(`dataset kernel row-event page limit must be <= ${PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX}`);
  }
  return limit;
}

export async function listPlatformDatasetKernelGovernedRowEventsViaPlan(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "dataConnectionMirrorDataset">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId" | "projectId" | "resourceId" | "resourceType" | "objectTypeId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId"> = {}
): Promise<PlatformDatasetKernelReadPlanRowEventsResult> {
  const { cursor, limit: requestedLimit, ...readPlanQuery } = query;
  const limit = governedRowEventPageLimit(requestedLimit);
  const result = await executePlatformDatasetKernelReadPlan(
    persistence,
    planPlatformDatasetKernelGovernedActiveViewRead(dataset, readPlanQuery)
  );
  const transactionId = result.read.datasetTransaction?.transactionId;
  if (result.read.status !== "ready" || !result.read.provider || !transactionId || typeof persistence.listRecords !== "function") {
    return {
      kind: "platform_dataset_kernel_read_plan_row_events_result",
      result,
      rowEvents: [],
      page: { limit, returned: 0, hasMore: false }
    };
  }
  const records = await listPlatformDatasetKernelPrimitiveRecordPages(
    { listRecords: persistence.listRecords.bind(persistence) },
    "row_event",
    {
      ...readPlanQuery,
      ...(cursor ? { cursor } : {}),
      datasetId: dataset.datasetId,
      ...(dataset.projectId ? { projectId: dataset.projectId } : {}),
      ...(dataset.resourceId ? { resourceId: dataset.resourceId } : {}),
      ...(dataset.resourceType ? { resourceType: dataset.resourceType } : {}),
      ...(dataset.objectTypeId ? { objectTypeId: dataset.objectTypeId } : {}),
      provider: result.read.provider,
      transactionId
    },
    { pageSize: limit, maxRecords: limit + 1 }
  );
  const hasMore = records.length > limit;
  const visibleRecords = hasMore ? records.slice(0, limit) : records;
  const rowEvents = await hydrateDatasetKernelRowEventRecords(persistence, visibleRecords, readPlanQuery);
  const nextCursor = hasMore && visibleRecords.length
    ? encodePersistenceRecordCursor(visibleRecords[visibleRecords.length - 1])
    : undefined;
  return {
    kind: "platform_dataset_kernel_read_plan_row_events_result",
    result,
    rowEvents,
    page: {
      limit,
      returned: rowEvents.length,
      hasMore,
      ...(nextCursor ? { nextCursor } : {})
    }
  };
}
