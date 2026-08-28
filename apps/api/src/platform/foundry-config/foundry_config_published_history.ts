import type { FoundryConfigDraftRecord } from "./foundry_config_types.js";
import {
  encodeFoundryConfigPublishedDraftCursor,
  type FoundryConfigPublishedDraftListOptions
} from "./foundry_config_persistence.js";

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
    records.push(...page.filter((record) =>
      !options.publishedAtTo || publishedAt(record) <= options.publishedAtTo
    ));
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
  return publishedAt(left).localeCompare(publishedAt(right))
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
