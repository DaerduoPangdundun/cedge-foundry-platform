const DEFAULT_CURSOR_PAGE_LIMIT = 1_000;

export interface CollectCursorPagesContext<TPage, TItem> {
  items: readonly TItem[];
  page: TPage;
  pagesLoaded: number;
}

export interface CollectCursorPagesOptions<TPage, TCursor, TItem> {
  context: string;
  cursorKey: (cursor: TCursor) => string;
  duplicateItemPolicy?: "reject" | "replace";
  items: (page: TPage) => readonly TItem[];
  itemKey?: (item: TItem) => string;
  loadPage: (cursor: TCursor | undefined, signal: AbortSignal | undefined) => Promise<TPage>;
  maxItems?: number;
  maxPages?: number;
  nextCursor: (page: TPage) => TCursor | null | undefined;
  onPage?: (context: CollectCursorPagesContext<TPage, TItem>) => void;
  shouldStop?: (context: CollectCursorPagesContext<TPage, TItem>) => boolean;
  signal?: AbortSignal;
}

export interface CollectedCursorPages<TPage, TItem> {
  items: TItem[];
  lastPage: TPage;
  pagesLoaded: number;
}

export async function collectCursorPages<TPage, TCursor, TItem>(
  options: CollectCursorPagesOptions<TPage, TCursor, TItem>
): Promise<CollectedCursorPages<TPage, TItem>> {
  const maxPages = options.maxPages ?? DEFAULT_CURSOR_PAGE_LIMIT;
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError(`${options.context} maxPages must be a positive integer`);
  }
  if (options.maxItems !== undefined && (!Number.isInteger(options.maxItems) || options.maxItems < 1)) {
    throw new RangeError(`${options.context} maxItems must be a positive integer`);
  }
  if (options.duplicateItemPolicy === "reject" && !options.itemKey) {
    throw new TypeError(`${options.context} requires itemKey when duplicateItemPolicy is reject`);
  }

  const collectedItems: TItem[] = [];
  const keyedItems = options.itemKey ? new Map<string, TItem>() : undefined;
  const seenCursors = new Set<string>();
  let cursor: TCursor | undefined;
  let lastPage: TPage | undefined;
  let pagesLoaded = 0;

  do {
    options.signal?.throwIfAborted();
    const page = await options.loadPage(cursor, options.signal);
    options.signal?.throwIfAborted();
    lastPage = page;
    pagesLoaded += 1;

    for (const item of options.items(page)) {
      if (keyedItems && options.itemKey) {
        const key = options.itemKey(item);
        if (options.duplicateItemPolicy === "reject" && keyedItems.has(key)) {
          throw new Error(`${options.context} returned duplicate item ${key}`);
        }
        keyedItems.set(key, item);
      } else {
        collectedItems.push(item);
      }
    }
    const items = keyedItems ? [...keyedItems.values()] : collectedItems;
    if (options.maxItems !== undefined && items.length > options.maxItems) {
      throw new Error(`${options.context} exceeded the ${options.maxItems}-item safety limit`);
    }
    const context = { items: [...items], page, pagesLoaded };
    options.onPage?.(context);
    if (options.shouldStop?.(context)) break;

    const next = options.nextCursor(page);
    if (next == null) break;
    const key = options.cursorKey(next);
    if (seenCursors.has(key)) {
      throw new Error(`${options.context} returned a repeated cursor`);
    }
    if (pagesLoaded >= maxPages) {
      throw new Error(`${options.context} exceeded the ${maxPages}-page safety limit`);
    }
    seenCursors.add(key);
    cursor = next;
  } while (cursor !== undefined);

  if (lastPage === undefined) {
    throw new Error(`${options.context} returned no page`);
  }
  return {
    items: keyedItems ? [...keyedItems.values()] : collectedItems,
    lastPage,
    pagesLoaded
  };
}
