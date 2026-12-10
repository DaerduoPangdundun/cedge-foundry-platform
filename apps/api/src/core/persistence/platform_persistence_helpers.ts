import { ACCOUNT_PROJECT_FILE_QUOTA_BYTES, PROJECT_FILE_STORAGE_QUOTA_EXCEEDED } from "#shared/projects";
import type {
  PlatformPersistenceEventCursor,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordCursor,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceStoredEvent,
  PlatformPersistenceValueCursor,
  PlatformPersistenceValueRecord
} from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

const CURSOR_RE = /^[A-Za-z0-9_-]{1,2048}$/;
export const PLATFORM_PERSISTENCE_LIST_ALL_MAX_RECORDS = 10_000;
export const persistenceRecordCursorTimestamp = Symbol("persistenceRecordCursorTimestamp");

export class PlatformPersistenceConflictError extends Error {
  readonly status = 409;

  constructor(message = "persistence record changed before write") {
    super(message);
  }
}

export class PlatformProjectFileQuotaError extends Error {
  readonly status = 413;
  readonly code = PROJECT_FILE_STORAGE_QUOTA_EXCEEDED;
  readonly details: { code: string; limitBytes: number };

  constructor(limitBytes = ACCOUNT_PROJECT_FILE_QUOTA_BYTES) {
    super(`Project file storage limit (${limitBytes / 1_000_000} MB) exceeded. Remove project files you uploaded before adding more.`);
    this.details = { code: this.code, limitBytes };
  }
}

export class PlatformConfiguredPersistenceError extends Error {
  readonly status = 503;

  constructor(message: string, readonly publicMessage: string) {
    super(message);
  }
}

export async function listAllPersistenceRecords<T>(
  persistence: Pick<PlatformPersistenceService, "listRecords">,
  query: PlatformPersistenceRecordQuery,
  pageSize = 500,
  maxRecords = PLATFORM_PERSISTENCE_LIST_ALL_MAX_RECORDS
): Promise<PlatformPersistenceRecord<T>[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) {
    throw new Error("persistence full-scan page size must be a positive integer");
  }
  if (!Number.isSafeInteger(maxRecords) || maxRecords <= 0) {
    throw new Error("persistence full-scan record budget must be a positive integer");
  }
  const boundedPageSize = Math.min(pageSize, 500);
  const records: PlatformPersistenceRecord<T>[] = [];
  let cursor = query.cursor;
  const seenCursors = new Set(cursor ? [cursor] : []);
  const baseQuery: PlatformPersistenceRecordQuery = {
    namespace: query.namespace,
    area: query.area,
    recordType: query.recordType,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    ...(query.payloadTextFilters ? { payloadTextFilters: query.payloadTextFilters } : {})
  };

  for (;;) {
    const page = await persistence.listRecords<T>({
      ...baseQuery,
      limit: boundedPageSize,
      ...(cursor ? { cursor } : {})
    });
    if (!page.length) break;
    if (page.length >= boundedPageSize) {
      cursor = encodePersistenceRecordCursor(page[page.length - 1]);
    } else {
      cursor = undefined;
    }
    if (cursor && seenCursors.has(cursor)) {
      throw new Error("persistence full-scan cursor did not advance");
    }
    if (records.length + page.length > maxRecords) {
      throw new Error(`persistence full scan exceeds ${maxRecords} records`);
    }
    records.push(...page);
    if (!cursor) break;
    seenCursors.add(cursor);
  }

  return records;
}

export function encodePersistenceRecordCursor(
  record: Pick<PlatformPersistenceRecord, "updatedAt" | "recordId"> & { [persistenceRecordCursorTimestamp]?: string }
): string {
  const updatedAt = record[persistenceRecordCursorTimestamp] ?? record.updatedAt;
  return Buffer.from(JSON.stringify({ updatedAt, recordId: record.recordId }), "utf8").toString("base64url");
}

export function decodePersistenceRecordCursor(cursor: string | undefined): PlatformPersistenceRecordCursor | null {
  if (!cursor) return null;
  try {
    if (!CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<PlatformPersistenceRecordCursor>;
    if (
      typeof parsed.updatedAt !== "string" ||
      !parsed.updatedAt.trim() ||
      typeof parsed.recordId !== "string" ||
      !parsed.recordId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return { updatedAt: parsed.updatedAt, recordId: parsed.recordId };
  } catch {
    throw new Error("invalid persistence record cursor");
  }
}

export function persistenceRecordAfterCursor(
  record: Pick<PlatformPersistenceRecord, "updatedAt" | "recordId">,
  cursor: PlatformPersistenceRecordCursor
): boolean {
  return record.updatedAt < cursor.updatedAt || (record.updatedAt === cursor.updatedAt && record.recordId < cursor.recordId);
}

export function comparePersistenceCursorTextDescending(left: string, right: string): number {
  if (left === right) return 0;
  return left > right ? -1 : 1;
}

export function encodePersistenceValueCursor(value: Pick<PlatformPersistenceValueRecord, "updatedAt" | "key">): string {
  return Buffer.from(JSON.stringify({ updatedAt: value.updatedAt, key: value.key }), "utf8").toString("base64url");
}

export function decodePersistenceValueCursor(cursor: string | undefined): PlatformPersistenceValueCursor | null {
  if (!cursor) return null;
  try {
    if (!CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<PlatformPersistenceValueCursor>;
    if (
      typeof parsed.updatedAt !== "string" ||
      !parsed.updatedAt.trim() ||
      typeof parsed.key !== "string" ||
      !parsed.key.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    return { updatedAt: parsed.updatedAt, key: parsed.key };
  } catch {
    throw new Error("invalid persistence value cursor");
  }
}

export function persistenceValueAfterCursor(
  value: Pick<PlatformPersistenceValueRecord, "updatedAt" | "key">,
  cursor: PlatformPersistenceValueCursor
): boolean {
  return value.updatedAt < cursor.updatedAt || (value.updatedAt === cursor.updatedAt && value.key < cursor.key);
}

export function encodePersistenceEventCursor(
  event: Pick<PlatformPersistenceStoredEvent, "createdAt" | "eventId"> & { [persistenceRecordCursorTimestamp]?: string }
): string {
  const createdAt = event[persistenceRecordCursorTimestamp] ?? event.createdAt;
  return Buffer.from(JSON.stringify({ createdAt, eventId: event.eventId }), "utf8").toString("base64url");
}

export function decodePersistenceEventCursor(cursor: string | undefined): PlatformPersistenceEventCursor | null {
  if (!cursor) return null;
  try {
    if (!CURSOR_RE.test(cursor)) throw new Error("invalid cursor encoding");
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<PlatformPersistenceEventCursor>;
    if (
      typeof parsed.createdAt !== "string" ||
      !parsed.createdAt.trim() ||
      Number.isNaN(new Date(parsed.createdAt).getTime()) ||
      typeof parsed.eventId !== "string" ||
      !parsed.eventId.trim()
    ) {
      throw new Error("invalid cursor payload");
    }
    const iso = new Date(parsed.createdAt).toISOString();
    const precise = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(parsed.createdAt)
      && parsed.createdAt.slice(0, 23) === iso.slice(0, 23);
    return { createdAt: precise ? parsed.createdAt : iso, eventId: parsed.eventId };
  } catch {
    throw new Error("invalid persistence event cursor");
  }
}

export function persistenceEventAfterCursor(
  event: Pick<PlatformPersistenceStoredEvent, "createdAt" | "eventId">,
  cursor: PlatformPersistenceEventCursor
): boolean {
  return event.createdAt < cursor.createdAt || (event.createdAt === cursor.createdAt && event.eventId < cursor.eventId);
}

export function persistenceNamespace(namespace?: string): string {
  return namespace?.trim() || "default";
}

export function rethrowConfiguredPersistenceError(
  persistence: PlatformPersistenceService | undefined,
  error: unknown,
  operation: string
): void {
  if (!persistence) return;
  if (error instanceof PlatformPersistenceConflictError || error instanceof PlatformProjectFileQuotaError) throw error;
  const status = persistence.status();
  const detail = error instanceof Error ? error.message : String(error);
  const safeDetail = redactPersistenceErrorDetail(detail);
  const publicMessage = /Schema baseline checksum mismatch/i.test(detail)
    ? `${operation} failed because configured ${status.backend} persistence has schema baseline checksum drift. Run npm run db:schema:status and follow the reviewed repair plan.`
    : status.state === "ready"
      ? `${operation} failed while configured ${status.backend} persistence is ready: ${safeDetail}`
      : `${operation} failed because configured ${status.backend} persistence is not ready.`;
  throw new PlatformConfiguredPersistenceError(
    `${operation} failed while ${status.backend} persistence is configured (${status.state}): ${detail}`,
    publicMessage
  );
}

function redactPersistenceErrorDetail(detail: string): string {
  return detail.replace(
    /\b(postgres(?:ql)?:\/\/[^:\s/]+):[^@\s/]+@/gi,
    "$1:<redacted>@"
  );
}
