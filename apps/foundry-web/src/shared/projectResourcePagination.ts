import { apiGet } from "./api";
import { collectCursorPages } from "./cursorPagination";
import type {
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord
} from "./types";

export interface LoadAllProjectResourcesOptions {
  context: string;
  filters?: Readonly<Record<string, string>>;
  maxItems?: number;
  maxPages?: number;
  pageSize?: number;
  projectId: string;
  signal?: AbortSignal;
  stopWhen?: (
    resources: readonly PlatformProjectResourceRecord[],
    page: PlatformProjectResourceListResponse
  ) => boolean;
}

export async function loadAllProjectResources({
  context,
  filters = {},
  maxItems,
  maxPages,
  pageSize = 100,
  projectId,
  signal,
  stopWhen
}: LoadAllProjectResourcesOptions): Promise<PlatformProjectResourceRecord[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError(`${context} pageSize must be a positive integer`);
  }
  return (await collectCursorPages({
    context,
    cursorKey: String,
    itemKey: projectResourceKey,
    items: (page: PlatformProjectResourceListResponse) => page.items,
    loadPage: (cursor, requestSignal) => {
      const params = new URLSearchParams({ limit: String(pageSize) });
      for (const [key, value] of Object.entries(filters)) params.set(key, value);
      if (cursor) params.set("cursor", cursor);
      const path = `/api/projects/${encodeURIComponent(projectId)}/resources?${params.toString()}`;
      return requestSignal
        ? apiGet<PlatformProjectResourceListResponse>(path, { signal: requestSignal })
        : apiGet<PlatformProjectResourceListResponse>(path);
    },
    maxItems,
    maxPages,
    nextCursor: (page) => page.page.nextCursor,
    signal,
    shouldStop: stopWhen
      ? ({ items, page }) => stopWhen(items, page)
      : undefined
  })).items;
}

export async function loadAllProjectResourceFiles({
  context,
  maxFiles,
  pageSize = 200,
  projectId,
  resourceId,
  signal
}: {
  context: string;
  maxFiles?: number;
  pageSize?: number;
  projectId: string;
  resourceId: string;
  signal?: AbortSignal;
}): Promise<PlatformProjectResourceFileListResponse> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError(`${context} pageSize must be a positive integer`);
  }
  const result = await collectCursorPages({
    context,
    cursorKey: String,
    itemKey: projectResourceFileKey,
    items: (page: PlatformProjectResourceFileListResponse) => page.items,
    loadPage: (cursor, requestSignal) => {
      const params = new URLSearchParams({ limit: String(pageSize) });
      if (cursor) params.set("cursor", cursor);
      const path = `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files?${params.toString()}`;
      return requestSignal
        ? apiGet<PlatformProjectResourceFileListResponse>(path, { signal: requestSignal })
        : apiGet<PlatformProjectResourceFileListResponse>(path);
    },
    maxItems: maxFiles,
    nextCursor: (page) => page.page.nextCursor,
    signal
  });
  return {
    ...result.lastPage,
    items: result.items,
    page: { limit: pageSize, nextCursor: null },
    total: result.items.length,
    totalMode: "exact"
  };
}

function projectResourceKey(resource: PlatformProjectResourceRecord): string {
  return `${resource.projectId}\u0000${resource.resourceId}`;
}

function projectResourceFileKey(file: PlatformProjectResourceFileRecord): string {
  return `${file.projectId}\u0000${file.resourceId}\u0000${file.fileId}`;
}
