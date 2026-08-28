import type {
  PlatformDatasetKernelProjectionHead,
  PlatformDatasetKernelProjectionHeadPageQuery,
  PlatformDatasetKernelProjectionHeadPersistence
} from "./platform_dataset_kernel_projection_head_persistence.js";

export async function visitAllPlatformDatasetKernelProjectionHeads(
  persistence: PlatformDatasetKernelProjectionHeadPersistence,
  query: PlatformDatasetKernelProjectionHeadPageQuery,
  visit: (head: PlatformDatasetKernelProjectionHead) => Promise<void> | void
): Promise<void> {
  await visitAllPlatformDatasetKernelProjectionHeadPages(persistence, query, async (page) => {
    for (const head of page) await visit(head);
  });
}

export async function visitAllPlatformDatasetKernelProjectionHeadPages(
  persistence: PlatformDatasetKernelProjectionHeadPersistence,
  query: PlatformDatasetKernelProjectionHeadPageQuery,
  visit: (page: PlatformDatasetKernelProjectionHead[]) => Promise<void> | void
): Promise<void> {
  let cursorDatasetId = query.cursorDatasetId;
  const seenCursors = new Set<string>();
  for (;;) {
    const page = await persistence.listLatestPage({
      ...query,
      ...(cursorDatasetId ? { cursorDatasetId } : {})
    });
    await visit(page.items);
    if (!page.nextCursor) break;
    if (page.nextCursor === cursorDatasetId || seenCursors.has(page.nextCursor)) {
      throw new Error("dataset kernel projection head pagination cursor did not advance");
    }
    seenCursors.add(page.nextCursor);
    cursorDatasetId = page.nextCursor;
  }
}
