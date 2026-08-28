// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type {
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord
} from "../../../shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listLongTurnProjectResourceFiles,
  listLongTurnProjectResources
} from "../../control-panel/long-turn-memory/client";
import { useProjectKnowledgeFiles } from "./useProjectKnowledgeFiles";

vi.mock("../../control-panel/long-turn-memory/client", () => ({
  listLongTurnProjectResourceFiles: vi.fn(),
  listLongTurnProjectResources: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  vi.mocked(listLongTurnProjectResourceFiles).mockReset();
  vi.mocked(listLongTurnProjectResources).mockReset();
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useProjectKnowledgeFiles", () => {
  it("does not fan out file requests for complete manifests with unsupported file types", async () => {
    vi.mocked(listLongTurnProjectResources).mockResolvedValue(resourcePage([{
      ...resource("image-folder", 2),
      fileNames: ["photo.png", "scan.pdf"]
    }]));

    const hook = renderHook(() => useProjectKnowledgeFiles("project-one"));
    await flushEffects();

    expect(listLongTurnProjectResourceFiles).not.toHaveBeenCalled();
    expect(hook.current.loading).toBe(false);
    expect(hook.current.hasMore).toBe(false);
  });

  it("hydrates only four file resources on the first paint and defers the rest", async () => {
    vi.mocked(listLongTurnProjectResources).mockResolvedValue(resourcePage([
      resource("folder-1", 1),
      resource("folder-2", 1),
      resource("folder-3", 1),
      resource("folder-4", 1),
      resource("folder-5", 1),
      resource("folder-6", 1)
    ]));
    vi.mocked(listLongTurnProjectResourceFiles).mockImplementation(async (_projectId, resourceId) => (
      filePage([file(`${resourceId}-file`)])
    ));

    const hook = renderHook(() => useProjectKnowledgeFiles("project-one"));
    await flushEffects();

    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledTimes(4);
    expect(hook.current.resources.filter((group) => group.filesLoaded)).toHaveLength(4);
    expect(hook.current.hasMore).toBe(true);

    await act(async () => {
      await hook.current.loadMore();
    });

    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledTimes(6);
    expect(hook.current.resources.every((group) => group.filesLoaded)).toBe(true);
    expect(hook.current.hasMore).toBe(false);
  });

  it("skips resources without files and only loads the first file page initially", async () => {
    vi.mocked(listLongTurnProjectResources).mockResolvedValue(resourcePage([
      resource("dataset-one", undefined),
      resource("uploaded-folder", 250)
    ]));
    vi.mocked(listLongTurnProjectResourceFiles)
      .mockResolvedValueOnce(filePage([file("file-1")], "files-page-2"))
      .mockResolvedValueOnce(filePage([file("file-2")], "files-page-3"));

    const hook = renderHook(() => useProjectKnowledgeFiles("project-one"));
    await flushEffects();

    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledTimes(1);
    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledWith(
      "project-one",
      "uploaded-folder",
      100,
      undefined,
      expect.any(AbortSignal)
    );
    expect(hook.current.resources.find((group) => group.resource.resourceId === "dataset-one")).toMatchObject({
      files: [],
      loading: false
    });
    expect(hook.current.resources.find((group) => group.resource.resourceId === "uploaded-folder")).toMatchObject({
      files: [expect.objectContaining({ fileId: "file-1" })],
      loading: false,
      nextCursor: "files-page-2"
    });
    expect(hook.current.hasMore).toBe(true);

    await act(async () => {
      await hook.current.loadMore();
    });

    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledTimes(2);
    expect(listLongTurnProjectResourceFiles).toHaveBeenLastCalledWith(
      "project-one",
      "uploaded-folder",
      100,
      "files-page-2",
      expect.any(AbortSignal)
    );
    expect(hook.current.resources.find((group) => group.resource.resourceId === "uploaded-folder")?.files)
      .toEqual([expect.objectContaining({ fileId: "file-1" }), expect.objectContaining({ fileId: "file-2" })]);
  });

  it("loads the next resource directory page before continuing large file folders", async () => {
    vi.mocked(listLongTurnProjectResources)
      .mockResolvedValueOnce(resourcePage([resource("folder-one", 150)], "resources-page-2"))
      .mockResolvedValueOnce(resourcePage([resource("folder-two", 1)]));
    vi.mocked(listLongTurnProjectResourceFiles)
      .mockResolvedValueOnce(filePage([file("file-1")], "folder-one-page-2"))
      .mockResolvedValueOnce(filePage([file("file-2")]));

    const hook = renderHook(() => useProjectKnowledgeFiles("project-one"));
    await flushEffects();
    expect(hook.current.hasMore).toBe(true);

    await act(async () => {
      await hook.current.loadMore();
    });

    expect(listLongTurnProjectResources).toHaveBeenLastCalledWith(
      "project-one",
      20,
      "resources-page-2",
      expect.any(AbortSignal)
    );
    expect(listLongTurnProjectResourceFiles).toHaveBeenCalledTimes(2);
    expect(hook.current.resources.map((group) => group.resource.resourceId))
      .toEqual(["folder-one", "folder-two"]);
    expect(hook.current.hasMore).toBe(true);
  });
});

function resource(resourceId: string, fileCount: number | undefined): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId: "project-one",
    name: resourceId,
    kind: "file",
    resourceType: fileCount ? "upload-files" : "dataset",
    status: "active",
    icon: "document",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "owner",
    tags: [],
    ...(fileCount === undefined ? {} : { fileCount })
  };
}

function file(fileId: string): PlatformProjectResourceFileRecord {
  return {
    projectId: "project-one",
    resourceId: "uploaded-folder",
    fileId,
    fileName: `${fileId}.docx`,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    sizeBytes: 64,
    sha256: fileId.padEnd(64, "0"),
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "owner"
  };
}

function resourcePage(
  resources: PlatformProjectResourceRecord[],
  nextCursor?: string
): PlatformProjectResourceListResponse {
  return {
    ok: true,
    kind: "platform_project_resources",
    generatedAt: "2026-07-30T00:00:00.000Z",
    total: resources.length,
    items: resources,
    page: { limit: 100, nextCursor: nextCursor ?? null }
  };
}

function filePage(
  files: PlatformProjectResourceFileRecord[],
  nextCursor?: string
): PlatformProjectResourceFileListResponse {
  return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-30T00:00:00.000Z",
    total: files.length,
    items: files,
    page: { limit: 500, nextCursor: nextCursor ?? null }
};
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function renderHook<T>(factory: () => T): { current: T; unmount: () => void } {
  const container = document.createElement("div");
  const root: Root = createRoot(container);
  const result = { current: undefined as T };

  function Harness() {
    result.current = factory();
    return null;
  }

  act(() => root.render(<Harness />));
  const hook = {
    get current() {
      return result.current;
    },
    unmount: () => act(() => root.unmount())
  };
  mountedHooks.push(hook);
  return hook;
}
