/**
 * The only public cursor-pagination metadata shape.
 *
 * `nextCursor` is required and nullable so JSON responses cannot silently omit
 * pagination state. Consumers derive `hasMore` from `nextCursor !== null`;
 * carrying both values would allow contradictory responses.
 */
export interface PageInfo<TCursor = string> {
  limit: number;
  nextCursor: TCursor | null;
}

/** The only public collection envelope for cursor-paginated APIs. */
export interface PageEnvelope<TItem, TCursor = string> {
  items: TItem[];
  page: PageInfo<TCursor>;
}

export function pageEnvelope<TItem, TCursor>(
  items: TItem[],
  limit: number,
  nextCursor: TCursor | undefined | null
): PageEnvelope<TItem, TCursor> {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new TypeError("page limit must be a positive safe integer");
  }
  return {
    items,
    page: {
      limit,
      nextCursor: nextCursor ?? null
    }
  };
}
