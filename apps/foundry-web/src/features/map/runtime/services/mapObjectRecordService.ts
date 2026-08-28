import type {
  PlatformObjectFilterExpression,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectRecordResponse
} from "#shared/objects";
import { apiGet, apiPost } from "../../../../shared/api";
import { collectCursorPages } from "../../../../shared/cursorPagination";
import { withProjectIdQuery } from "../../../../shared/project-query";
import { measureMapPerformance } from "./mapPerformance";

const MAX_MAP_OBJECT_RECORDS = 10_000;

export type MapProjectScope = {
  projectId?: string;
};

export function mapProjectScope(
  search: string,
  preferredProjectId?: string
): MapProjectScope {
  const query = new URLSearchParams(search);
  return {
    projectId:
      query.get("projectId")?.trim()
      || preferredProjectId?.trim()
      || undefined
  };
}

export function loadMapObjectRecord(
  objectTypeId: string,
  objectId: string,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectRecordResponse> {
  return apiGet<PlatformObjectRecordResponse>(
    withProjectIdQuery(
      `/api/objects/${encodeURIComponent(objectTypeId)}/${encodeURIComponent(objectId)}`,
      scope.projectId
    ),
    { signal }
  );
}

export function queryMapObjectRecords(
  objectTypeId: string,
  scope: MapProjectScope,
  filterExpression: PlatformObjectFilterExpression | undefined,
  signal?: AbortSignal
): Promise<PlatformObjectQueryResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  return apiPost<PlatformObjectQueryResponse>(
    `/api/objects/query${params.size ? `?${params.toString()}` : ""}`,
    {
      objectTypeId,
      limit: 100,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(filterExpression ? { filterExpression } : {})
    },
    { signal }
  );
}

export async function queryMapObjectRecordPage(
  objectTypeId: string,
  scope: MapProjectScope,
  filterExpression: PlatformObjectFilterExpression | undefined,
  options: {
    cursor?: string;
    limit?: number;
    signal?: AbortSignal;
    timeSeriesBuckets?: number;
    includeDrafts?: boolean;
  } = {}
): Promise<PlatformObjectQueryResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  if (options.includeDrafts) params.set("includeDrafts", "true");
  const bulkProjectRead = Boolean(scope.projectId);
  const maximum = bulkProjectRead ? 2_000 : 100;
  const response = await apiPost<PlatformObjectQueryResponse>(
    `${bulkProjectRead ? "/api/objects/query-page" : "/api/objects/query"}${params.size ? `?${params.toString()}` : ""}`,
    {
      objectTypeId,
      limit: Math.max(1, Math.min(options.limit ?? maximum, maximum)),
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(filterExpression ? { filterExpression } : {}),
      ...(options.timeSeriesBuckets !== undefined
        ? { timeSeriesBuckets: options.timeSeriesBuckets }
        : {})
    },
    { signal: options.signal }
  );
  return requireMapTimeSeriesProjection(
    response,
    options.timeSeriesBuckets
  );
}

export async function loadAllMapObjectRecords(
  objectTypeId: string,
  scope: MapProjectScope,
  signal?: AbortSignal,
  onProgress?: (records: readonly PlatformObjectRecord[]) => void,
  includeDrafts = false
): Promise<PlatformObjectRecord[]> {
  return loadAllMapFilteredObjectRecords(
    objectTypeId,
    scope,
    undefined,
    signal,
    onProgress,
    includeDrafts
  );
}

export async function loadAllMapFilteredObjectRecords(
  objectTypeId: string,
  scope: MapProjectScope,
  filterExpression: PlatformObjectFilterExpression | undefined,
  signal?: AbortSignal,
  onProgress?: (records: readonly PlatformObjectRecord[]) => void,
  includeDrafts = false
): Promise<PlatformObjectRecord[]> {
  return measureMapPerformance(
    "object_records",
    {
      operation: filterExpression ? "filtered_complete" : "complete",
      objectTypeId
    },
    () => drainMapObjectRecordPages(
      objectTypeId,
      scope,
      filterExpression,
      { signal, onProgress, includeDrafts }
    ),
    (records) => ({ recordCount: records.length })
  );
}

export async function loadMapLatestObjectRecords(
  objectTypeId: string,
  objectIds: readonly string[],
  scope: MapProjectScope,
  timeSeriesBuckets: number,
  signal?: AbortSignal
): Promise<PlatformObjectRecord[]> {
  const uniqueObjectIds = [...new Set(
    objectIds.map((objectId) => objectId.trim()).filter(Boolean)
  )];
  if (!uniqueObjectIds.length) return [];
  requireBoundedMapObjectIds(uniqueObjectIds);
  return measureMapPerformance(
    "object_records",
    { operation: "latest", objectTypeId, requestedCount: uniqueObjectIds.length },
    () => drainMapObjectRecordPages(
      objectTypeId,
      scope,
      {
        kind: "object_ids",
        objectIds: uniqueObjectIds
      },
      { signal, timeSeriesBuckets }
    ),
    (records) => ({ recordCount: records.length })
  );
}

/**
 * Hydrate a bounded set of object identities discovered from a rendered Map
 * Object Tile.  Tile features intentionally contain geometry and identity,
 * not an authoritative object record; callers must use this path before
 * publishing records to an embedded output.
 */
export function loadMapObjectRecordsByIds(
  objectTypeId: string,
  objectIds: readonly string[],
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectRecord[]> {
  const uniqueObjectIds = [...new Set(
    objectIds.map((objectId) => objectId.trim()).filter(Boolean)
  )];
  if (!uniqueObjectIds.length) return Promise.resolve([]);
  return measureMapPerformance(
    "object_records",
    { operation: "tile_visible", objectTypeId, requestedCount: uniqueObjectIds.length },
    async () => {
      requireBoundedMapObjectIds(uniqueObjectIds);
      const records: PlatformObjectRecord[] = [];
      for (let start = 0; start < uniqueObjectIds.length; start += 2_000) {
        if (signal?.aborted) throw new DOMException("The operation was aborted", "AbortError");
        records.push(...await drainMapObjectRecordPages(
          objectTypeId,
          scope,
          { kind: "object_ids", objectIds: uniqueObjectIds.slice(start, start + 2_000) },
          { signal }
        ));
      }
      return records;
    },
    (records) => ({ recordCount: records.length })
  );
}

async function drainMapObjectRecordPages(
  objectTypeId: string,
  scope: MapProjectScope,
  filterExpression: PlatformObjectFilterExpression | undefined,
  options: {
    signal?: AbortSignal;
    timeSeriesBuckets?: number;
    includeDrafts?: boolean;
    onProgress?: (records: readonly PlatformObjectRecord[]) => void;
  }
): Promise<PlatformObjectRecord[]> {
  const { items: records } = await collectCursorPages({
    context: "Map object query",
    cursorKey: (cursor: string) => cursor,
    itemKey: (record: PlatformObjectRecord) => `${record.objectTypeId}:${record.objectId}`,
    items: (page: PlatformObjectQueryResponse) => {
      if (page.objectTypeId && page.objectTypeId !== objectTypeId) {
        throw new Error("Map object query changed object type");
      }
      for (const record of page.items) {
        if (record.objectTypeId !== objectTypeId) {
          throw new Error("Map object query returned a record outside its object type");
        }
      }
      return page.items;
    },
    loadPage: (cursor, signal) => queryMapObjectRecordPage(
      objectTypeId,
      scope,
      filterExpression,
      {
        cursor,
        signal,
        timeSeriesBuckets: options.timeSeriesBuckets,
        includeDrafts: options.includeDrafts
      }
    ),
    maxItems: MAX_MAP_OBJECT_RECORDS,
    nextCursor: (page) => {
      const next = page.page.nextCursor?.trim();
      if (page.page.nextCursor !== null && !next) {
        throw new Error("Map object query did not return a continuation cursor");
      }
      return next;
    },
    onPage: ({ items, page }) => {
      if (page.page.nextCursor !== null) {
        options.onProgress?.(items);
      }
    },
    signal: options.signal
  });
  return records;
}

function requireBoundedMapObjectIds(objectIds: readonly string[]): void {
  if (objectIds.length > MAX_MAP_OBJECT_RECORDS) {
    throw new Error(`Map object hydration is limited to ${MAX_MAP_OBJECT_RECORDS.toLocaleString("en-US")} objects`);
  }
}

function requireMapTimeSeriesProjection(
  response: PlatformObjectQueryResponse,
  requestedBuckets: number | undefined
): PlatformObjectQueryResponse {
  if (requestedBuckets === undefined) return response;
  if (response.timeSeriesProjection?.buckets !== requestedBuckets) {
    throw new Error("Map time-series projection contract is unavailable");
  }
  return response;
}
