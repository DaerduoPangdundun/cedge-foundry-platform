import { describe, expect, it, vi } from "vitest";
import { collectCursorPages } from "./cursorPagination";

interface TestPage {
  records: Array<{ id: string; revision?: number }>;
  next?: string;
}

describe("collectCursorPages", () => {
  it("collects sequential pages and de-duplicates records by stable identity", async () => {
    const loadPage = vi.fn(async (cursor?: string): Promise<TestPage> => cursor
      ? { records: [{ id: "two", revision: 2 }, { id: "three" }] }
      : { records: [{ id: "one" }, { id: "two", revision: 1 }], next: "page-two" });

    const result = await collectCursorPages({
      context: "test directory",
      cursorKey: String,
      itemKey: (record: TestPage["records"][number]) => record.id,
      items: (page) => page.records,
      loadPage,
      nextCursor: (page) => page.next
    });

    expect(result.items).toEqual([
      { id: "one" },
      { id: "two", revision: 2 },
      { id: "three" }
    ]);
    expect(result.pagesLoaded).toBe(2);
    expect(loadPage).toHaveBeenNthCalledWith(2, "page-two", undefined);
  });

  it("fails closed when a server repeats a cursor", async () => {
    await expect(collectCursorPages({
      context: "test resources",
      cursorKey: String,
      items: (page: TestPage) => page.records,
      loadPage: async () => ({ records: [], next: "same" }),
      nextCursor: (page) => page.next
    })).rejects.toThrow("test resources returned a repeated cursor");
  });

  it("enforces a page budget instead of allowing an unbounded traversal", async () => {
    let cursor = 0;
    await expect(collectCursorPages({
      context: "test resources",
      cursorKey: String,
      items: (page: TestPage) => page.records,
      loadPage: async () => ({ records: [], next: String(++cursor) }),
      maxPages: 2,
      nextCursor: (page) => page.next
    })).rejects.toThrow("test resources exceeded the 2-page safety limit");
  });

  it("enforces an item budget after de-duplication", async () => {
    await expect(collectCursorPages({
      context: "test resources",
      cursorKey: String,
      itemKey: (record: TestPage["records"][number]) => record.id,
      items: (page: TestPage) => page.records,
      loadPage: async (): Promise<TestPage> => ({ records: [{ id: "one" }, { id: "two" }] }),
      maxItems: 1,
      nextCursor: (page) => page.next
    })).rejects.toThrow("test resources exceeded the 1-item safety limit");
  });

  it("can reject duplicate stable identities for append-only evidence", async () => {
    await expect(collectCursorPages({
      context: "test evidence",
      cursorKey: String,
      duplicateItemPolicy: "reject",
      itemKey: (record: TestPage["records"][number]) => record.id,
      items: (page: TestPage) => page.records,
      loadPage: async (): Promise<TestPage> => ({ records: [{ id: "one" }, { id: "one" }] }),
      nextCursor: (page) => page.next
    })).rejects.toThrow("test evidence returned duplicate item one");
  });

  it("requires a stable item key when duplicate rejection is enabled", async () => {
    await expect(collectCursorPages({
      context: "test evidence",
      cursorKey: String,
      duplicateItemPolicy: "reject",
      items: (page: TestPage) => page.records,
      loadPage: async (): Promise<TestPage> => ({ records: [] }),
      nextCursor: (page) => page.next
    })).rejects.toThrow("test evidence requires itemKey when duplicateItemPolicy is reject");
  });

  it("propagates cancellation and never requests a later page", async () => {
    const controller = new AbortController();
    const loadPage = vi.fn(async (_cursor: string | undefined, signal: AbortSignal | undefined): Promise<TestPage> => {
      controller.abort(new DOMException("superseded", "AbortError"));
      expect(signal).toBe(controller.signal);
      return { records: [], next: "page-two" };
    });

    await expect(collectCursorPages({
      context: "test resources",
      cursorKey: String,
      items: (page: TestPage) => page.records,
      loadPage,
      nextCursor: (page) => page.next,
      signal: controller.signal
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  it("supports a domain completion condition before requesting a cursor", async () => {
    const loadPage = vi.fn(async (): Promise<TestPage> => ({ records: [{ id: "one" }], next: "unneeded" }));
    const result = await collectCursorPages({
      context: "test directory",
      cursorKey: String,
      items: (page) => page.records,
      loadPage,
      nextCursor: (page) => page.next,
      shouldStop: ({ items }) => items.length === 1
    });

    expect(result.pagesLoaded).toBe(1);
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  it("publishes bounded progress after each accepted page", async () => {
    const onPage = vi.fn();
    await collectCursorPages({
      context: "test directory",
      cursorKey: String,
      items: (page: TestPage) => page.records,
      loadPage: async (cursor): Promise<TestPage> => cursor
        ? { records: [{ id: "two" }] }
        : { records: [{ id: "one" }], next: "page-two" },
      nextCursor: (page) => page.next,
      onPage
    });

    expect(onPage).toHaveBeenNthCalledWith(1, expect.objectContaining({
      items: [{ id: "one" }],
      pagesLoaded: 1
    }));
    expect(onPage).toHaveBeenNthCalledWith(2, expect.objectContaining({
      items: [{ id: "one" }, { id: "two" }],
      pagesLoaded: 2
    }));
  });
});
