import { describe, expect, it } from "vitest";
import { mergeKeyedItems } from "./mergeKeyedItems";

describe("mergeKeyedItems", () => {
  it("preserves stable order, replaces duplicates, and appends new records", () => {
    expect(mergeKeyedItems(
      [{ id: "a", version: 1 }, { id: "b", version: 1 }],
      [{ id: "b", version: 2 }, { id: "c", version: 1 }],
      (item) => item.id
    )).toEqual([
      { id: "a", version: 1 },
      { id: "b", version: 2 },
      { id: "c", version: 1 }
    ]);
  });
});
