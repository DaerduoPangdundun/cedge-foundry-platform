import type { FoundryConfigDraftRecord } from "../contracts/foundry_config_types.js";
import {
  encodeFoundryConfigPublishedDraftCursor,
  type FoundryConfigPublishedDraftListOptions
} from "../persistence/foundry_config_persistence.js";

const PUBLISHED_DRAFT_HISTORY_PAGE_SIZE = 500;

export interface FoundryConfigPublishedHistoryReader {
  listPublishedDrafts?(options: FoundryConfigPublishedDraftListOptions & { limit: number }): Promise<FoundryConfigDraftRecord[]>;
}

export interface FoundryConfigPublishedHistoryReadOptions {
  /** Fail before retaining more than this many immutable source records. */
  maxRecords?: number;
}

/** Reads the complete immutable publication stream within an explicit scope. */
export async function listFoundryConfigPublishedHistory(
  reader: FoundryConfigPublishedHistoryReader,
  options: Omit<FoundryConfigPublishedDraftListOptions, "limit" | "cursor"> = {},
  readOptions: FoundryConfigPublishedHistoryReadOptions = {}
): Promise<FoundryConfigDraftRecord[]> {
  if (!reader.listPublishedDrafts) return [];
  const maxRecords = readOptions.maxRecords === undefined
    ? undefined
    : Math.max(1, Math.floor(readOptions.maxRecords));
  const cutoff = options.publishedAtTo;
  const cutoffInstant = cutoff ? publicationInstantKey(cutoff) : undefined;
  const records: FoundryConfigDraftRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await reader.listPublishedDrafts({
      ...options,
      limit: PUBLISHED_DRAFT_HISTORY_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    if (maxRecords !== undefined && records.length + page.length > maxRecords) {
      throw new Error(
        `Foundry Config published history exceeds the configured ${maxRecords}-record read budget`
      );
    }
    records.push(...page.filter((record) => {
      if (!cutoff) return true;
      const timestamp = publishedAt(record);
      const instant = publicationInstantKey(timestamp);
      return instant !== undefined && cutoffInstant !== undefined
        ? instant <= cutoffInstant
        : timestamp <= cutoff;
    }));
    if (page.length < PUBLISHED_DRAFT_HISTORY_PAGE_SIZE) break;
    const last = page.at(-1);
    if (!last) break;
    const nextCursor = encodeFoundryConfigPublishedDraftCursor(last);
    if (seenCursors.has(nextCursor)) {
      throw new Error("Foundry Config published history pagination cursor did not advance");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return records.sort(compareFoundryConfigPublishedHistory);
}

export function compareFoundryConfigPublishedHistory(
  left: FoundryConfigDraftRecord,
  right: FoundryConfigDraftRecord
): number {
  const leftTimestamp = publishedAt(left);
  const rightTimestamp = publishedAt(right);
  return (publicationInstantKey(leftTimestamp) ?? leftTimestamp).localeCompare(
    publicationInstantKey(rightTimestamp) ?? rightTimestamp
  )
    || left.draftId.localeCompare(right.draftId)
    || (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "")
    || (((left as FoundryConfigDraftRecord & { recordId?: string }).recordId ?? "")
      .localeCompare((right as FoundryConfigDraftRecord & { recordId?: string }).recordId ?? ""));
}

export function foundryConfigPublishedAt(record: FoundryConfigDraftRecord): string {
  return new Date(publishedAt(record)).toISOString();
}

function publishedAt(record: FoundryConfigDraftRecord): string {
  return record.publishedAt ?? record.updatedAt ?? record.createdAt;
}

function publicationInstantKey(timestamp: string): string | undefined {
  const timeWithZone = /[T ]\d{2}:\d{2}(?::\d{2}(?:\.(\d+))?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/iu.exec(timestamp);
  if (!timeWithZone) return undefined;
  const instant = new Date(timestamp);
  if (Number.isNaN(instant.getTime())) return undefined;

  // Date retains milliseconds. Keep the remaining fractional digits in the UTC sort key.
  const remainder = timeWithZone[1]?.slice(3).replace(/0+$/u, "") ?? "";
  return instant.toISOString().slice(0, -1) + remainder;
}
