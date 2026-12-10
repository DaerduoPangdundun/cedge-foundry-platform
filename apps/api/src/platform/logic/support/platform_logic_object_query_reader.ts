import type {
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectService
} from "../../../core/runtime/platform_runtime_services.js";

const DIRECT_OBJECT_QUERY_LIMIT = 1000;

export type LogicObjectQueryReadResult =
  | {
      ok: true;
      records: PlatformObjectRecord[];
    }
  | {
      ok: false;
      code:
        | "logic_object_query_incomplete_page"
        | "logic_object_query_cursor_stalled"
        | "logic_object_query_scan_limit_exceeded";
      message: string;
      details?: unknown;
    };

/**
 * Reads governed Ontology records through the read-only object-query cursor.
 * ObjectSet materialization is intentionally excluded from Logic execution:
 * evaluating a Function must never create or update a durable query resource.
 */
export async function readLogicObjectQueryRecords(
  objects: PlatformObjectService,
  request: PlatformObjectQueryRequest,
  access: PlatformObjectSetAccessRequest,
  scanLimit: number,
  signal?: AbortSignal
): Promise<LogicObjectQueryReadResult> {
  const records: PlatformObjectRecord[] = [];
  const objectKeys = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let hasMore = true;
  while (hasMore && records.length < scanLimit) {
    const pageSize = Math.min(DIRECT_OBJECT_QUERY_LIMIT, scanLimit - records.length);
    const response = await objects.query({
      ...request,
      limit: pageSize,
      ...(cursor ? { cursor } : {})
    }, access, { maximumResponseRecords: DIRECT_OBJECT_QUERY_LIMIT });
    throwIfAborted(signal);
    if (
      response.items.length > pageSize
      || (
        response.page.nextCursor === null
        && response.total > records.length + response.items.length
      )
      ||
      request.objectTypeId
      && response.items.some((record) => record.objectTypeId !== request.objectTypeId)
    ) {
      return {
        ok: false,
        code: "logic_object_query_incomplete_page",
        message: "Object query page was incomplete or returned a record outside the configured object type."
      };
    }
    for (const record of response.items) {
      const objectKey = `${record.objectTypeId}\u0000${record.objectId}`;
      if (objectKeys.has(objectKey)) {
        return {
          ok: false,
          code: "logic_object_query_cursor_stalled",
          message: "Object query pagination repeated an object identity."
        };
      }
      objectKeys.add(objectKey);
      records.push(record);
    }
    hasMore = response.page.nextCursor !== null;
    if (!hasMore) break;
    if (records.length >= scanLimit) {
      return scanLimitExceeded(scanLimit);
    }
    if (response.items.length === 0) {
      return {
        ok: false,
        code: "logic_object_query_cursor_stalled",
        message: "Object query pagination reported more results without returning a record."
      };
    }
    const nextCursor = response.page.nextCursor?.trim();
    if (!nextCursor || nextCursor === cursor || cursors.has(nextCursor)) {
      return {
        ok: false,
        code: "logic_object_query_cursor_stalled",
        message: "Object query pagination did not advance its cursor."
      };
    }
    cursors.add(nextCursor);
    cursor = nextCursor;
  }
  return hasMore
    ? scanLimitExceeded(scanLimit)
    : { ok: true, records };
}

function scanLimitExceeded(scanLimit: number): LogicObjectQueryReadResult {
  return {
    ok: false,
    code: "logic_object_query_scan_limit_exceeded",
    message: `Object query exceeds its governed scan limit of ${scanLimit}.`,
    details: { scanLimit }
  };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("logic execution aborted");
}
