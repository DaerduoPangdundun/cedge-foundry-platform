import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import { collectCursorPages } from "../../../../shared/cursorPagination";

export interface CollectSavedObjectSetItemsOptions<TItem> {
  context: string;
  expectedObjectTypeId: string;
  itemKey: (item: TItem) => string;
  items: (page: PlatformSavedObjectSetResponse) => readonly TItem[];
  loadPage: (cursor: string | undefined, signal: AbortSignal | undefined) => Promise<PlatformSavedObjectSetResponse>;
  maxItems: number;
  signal?: AbortSignal;
}

export async function collectSavedObjectSetItems<TItem>(
  options: CollectSavedObjectSetItemsOptions<TItem>
): Promise<TItem[]> {
  const result = await collectCursorPages({
    context: options.context,
    cursorKey: (cursor: string) => cursor,
    items: options.items,
    itemKey: options.itemKey,
    loadPage: async (cursor, signal) => {
      const page = await options.loadPage(cursor, signal);
      if (page.objectSet.objectTypeId !== options.expectedObjectTypeId) {
        throw new Error(`${options.context} object type changed`);
      }
      return page;
    },
    maxItems: options.maxItems,
    nextCursor: (page) => {
      if (!page.objectSet.objectIdsHasMore) return undefined;
      const cursor = page.objectSet.nextObjectIdsCursor?.trim();
      if (!cursor) throw new Error(`${options.context} pagination did not advance`);
      return cursor;
    },
    signal: options.signal
  });
  return result.items;
}
