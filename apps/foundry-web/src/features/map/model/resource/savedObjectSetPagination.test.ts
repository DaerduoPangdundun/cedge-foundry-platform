import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import { describe, expect, it, vi } from "vitest";
import { collectSavedObjectSetItems } from "./savedObjectSetPagination";

describe("collectSavedObjectSetItems", () => {
  it("deduplicates complete membership pages", async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce(page(["one", "two"], true, "next"))
      .mockResolvedValueOnce(page(["two", "three"], false));

    const items = await collectSavedObjectSetItems({
      context: "Saved ObjectSet test",
      expectedObjectTypeId: "Vessel",
      itemKey: (item: string) => item,
      items: (response) => response.objectSet.objectIds,
      loadPage,
      maxItems: 5_000
    });

    expect(items).toEqual(["one", "two", "three"]);
    expect(loadPage).toHaveBeenNthCalledWith(2, "next", undefined);
  });

  it("rejects missing continuations, type drift, and item overflow", async () => {
    await expect(collectSavedObjectSetItems({
      context: "Saved ObjectSet test",
      expectedObjectTypeId: "Vessel",
      itemKey: (item: string) => item,
      items: (response) => response.objectSet.objectIds,
      loadPage: async () => page(["one"], true),
      maxItems: 5_000
    })).rejects.toThrow("pagination did not advance");

    await expect(collectSavedObjectSetItems({
      context: "Saved ObjectSet test",
      expectedObjectTypeId: "Vessel",
      itemKey: (item: string) => item,
      items: (response) => response.objectSet.objectIds,
      loadPage: async () => page(["one"], false, undefined, "Port"),
      maxItems: 5_000
    })).rejects.toThrow("object type changed");

    await expect(collectSavedObjectSetItems({
      context: "Saved ObjectSet test",
      expectedObjectTypeId: "Vessel",
      itemKey: (item: string) => item,
      items: (response) => response.objectSet.objectIds,
      loadPage: async () => page(["one", "two"], false),
      maxItems: 1
    })).rejects.toThrow("exceeded the 1-item safety limit");
  });
});

function page(
  objectIds: string[],
  objectIdsHasMore: boolean,
  nextObjectIdsCursor?: string,
  objectTypeId = "Vessel"
): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    objectSet: {
      objectSetRid: "set-one",
      name: "Set one",
      objectTypeId,
      objectIds,
      objectIdsHasMore,
      ...(nextObjectIdsCursor ? { nextObjectIdsCursor } : {})
    },
    records: []
  } as unknown as PlatformSavedObjectSetResponse;
}
