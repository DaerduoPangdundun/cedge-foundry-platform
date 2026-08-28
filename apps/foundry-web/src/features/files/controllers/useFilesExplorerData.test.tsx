// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadFilesProjectResourceDirectory,
  mergeProjectResourcePages,
  repositoryProjectIdForInitialLoad,
  useFilesExplorerData
} from "./useFilesExplorerData";

vi.mock("../../../shared/api", () => ({
  apiGet: vi.fn()
}));

describe("files project resource pagination", () => {
  beforeEach(() => {
    vi.mocked(apiGet).mockReset();
  });

  it("loads exactly one directory page and preserves the server cursor", async () => {
    vi.mocked(apiGet).mockResolvedValue({
      items: [resource("resource-101")],
      page: { limit: 100, nextCursor: "cursor-2" }
    });

    const result = await loadFilesProjectResourceDirectory("project/a", undefined, "cursor-1");

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith(
      "/api/projects/project%2Fa/resources?limit=100&view=directory&cursor=cursor-1&placement=files"
    );
    expect(result.page.nextCursor).toBe("cursor-2");
  });

  it("separates autosaved and reference collections at the API boundary", async () => {
    vi.mocked(apiGet).mockResolvedValue({ items: [], page: { limit: 100, nextCursor: null } });

    await loadFilesProjectResourceDirectory("project-1", undefined, undefined, "autosaved");
    await loadFilesProjectResourceDirectory("project-1", undefined, undefined, "reference", "file");
    await loadFilesProjectResourceDirectory("project-1", undefined, undefined, "reference", "external");

    expect(vi.mocked(apiGet).mock.calls.map(([url]) => url)).toEqual([
      "/api/projects/project-1/resources?limit=100&view=directory&placement=autosaved",
      "/api/projects/project-1/resources?limit=100&view=directory&placement=reference&referenceKind=file",
      "/api/projects/project-1/resources?limit=100&view=directory&placement=reference&referenceKind=external"
    ]);
  });

  it("merges later pages without duplicating resources", () => {
    const original = resource("resource-1", "Original");
    const updated = resource("resource-1", "Updated");
    const next = resource("resource-2", "Next");

    expect(mergeProjectResourcePages([original], [updated, next])).toEqual([updated, next]);
  });

  it("loads repositories only for the active visible project", () => {
    const projects = [project("project-active"), project("project-other")];

    expect(repositoryProjectIdForInitialLoad("project-active", projects)).toBe("project-active");
    expect(repositoryProjectIdForInitialLoad(null, projects)).toBeNull();
    expect(repositoryProjectIdForInitialLoad("project-missing", projects)).toBeNull();
  });
});

describe("files workspace progressive loading", () => {
  const roots: Root[] = [];
  const i18n = { t: (key: string) => key } as I18nApi;

  afterEach(() => {
    for (const root of roots.splice(0)) {
      act(() => root.unmount());
    }
  });

  it("shows active projects without waiting for secondary workspace data", async () => {
    const secondary = deferred<unknown>();
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === "/api/projects") {
        return {
          items: [project("project-fast")],
          page: { limit: 100, nextCursor: null }
        } as never;
      }
      return secondary.promise as never;
    });
    let value!: ReturnType<typeof useFilesExplorerData>;
    const host = document.createElement("div");
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(<FilesDataHook i18n={i18n} onValue={(next) => { value = next; }} />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(value.persistedProjects.map((item) => item.projectId)).toEqual(["project-fast"]);
    expect(value.loading).toBe(false);

    await act(async () => {
      secondary.resolve({ items: [], page: { limit: 100, nextCursor: null }, resourceTypes: [], repos: [], workspaces: [] });
      await Promise.resolve();
    });
  });

  it("refreshes only the active project's repositories after a repository change", async () => {
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === "/api/projects") return { items: [project("project-active")], page: { limit: 100, nextCursor: null } } as never;
      if (url.startsWith("/api/code/repos?")) return { repos: [] } as never;
      if (url === "/api/projects?status=archived") return { items: [], page: { limit: 100, nextCursor: null } } as never;
      if (url === "/api/projects/resource-types") return { resourceTypes: [] } as never;
      if (url === "/api/code/workspaces") return { workspaces: [] } as never;
      if (url.includes("/resources?")) return { items: [], page: { limit: 100, nextCursor: null } } as never;
      throw new Error(`unexpected request: ${url}`);
    });
    let value!: ReturnType<typeof useFilesExplorerData>;
    const host = document.createElement("div");
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        <FilesDataHook
          activeProjectId="project-active"
          i18n={i18n}
          onValue={(next) => { value = next; }}
        />
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(value.persistedProjects).toHaveLength(1);
    const projectCallsBefore = vi.mocked(apiGet).mock.calls.filter(([url]) => url === "/api/projects").length;
    const repositoryCallsBefore = vi.mocked(apiGet).mock.calls.filter(([url]) => url.startsWith("/api/code/repos?")).length;

    await act(async () => {
      window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(vi.mocked(apiGet).mock.calls.filter(([url]) => url === "/api/projects")).toHaveLength(projectCallsBefore);
    expect(vi.mocked(apiGet).mock.calls.filter(([url]) => url.startsWith("/api/code/repos?"))).toHaveLength(repositoryCallsBefore + 1);
  });

  it("loads archived resources one page at a time", async () => {
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === "/api/projects") return { items: [project("project-active")], page: { limit: 100, nextCursor: null } } as never;
      if (url.startsWith("/api/code/repos?")) return { repos: [] } as never;
      if (url === "/api/projects?status=archived") return { items: [], page: { limit: 100, nextCursor: null } } as never;
      if (url === "/api/projects/resource-types") return { resourceTypes: [] } as never;
      if (url === "/api/code/workspaces") return { workspaces: [] } as never;
      if (url.includes("status=archived") && url.includes("cursor=archive-cursor-2")) {
        return {
          items: [{ ...resource("archived-2"), status: "archived" }],
          page: { limit: 100, nextCursor: null }
        } as never;
      }
      if (url.includes("status=archived")) {
        return {
          items: [{ ...resource("archived-1"), status: "archived" }],
          page: { limit: 100, nextCursor: "archive-cursor-2" }
        } as never;
      }
      if (url.includes("/resources?")) return { items: [], page: { limit: 100, nextCursor: null } } as never;
      throw new Error(`unexpected request: ${url}`);
    });
    let value!: ReturnType<typeof useFilesExplorerData>;
    const host = document.createElement("div");
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        <FilesDataHook
          activeProjectId="project-active"
          i18n={i18n}
          onValue={(next) => { value = next; }}
        />
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      await value.loadArchivedProjectResources("project-active");
    });
    expect(value.archivedProjectResources["project-active"]?.map((item) => item.resourceId))
      .toEqual(["archived-1"]);
    expect(value.archivedProjectResourceNextCursor["project-active"]).toBe("archive-cursor-2");

    await act(async () => {
      await value.loadMoreArchivedProjectResources("project-active");
    });
    expect(value.archivedProjectResources["project-active"]?.map((item) => item.resourceId))
      .toEqual(["archived-1", "archived-2"]);
    expect(value.archivedProjectResourceNextCursor["project-active"]).toBeNull();
    expect(vi.mocked(apiGet).mock.calls.filter(([url]) => (
      url.includes("/resources?") && url.includes("status=archived")
    )).map(([url]) => url))
      .toEqual([
        "/api/projects/project-active/resources?limit=100&view=directory&status=archived&placement=files",
        "/api/projects/project-active/resources?limit=100&view=directory&status=archived&cursor=archive-cursor-2&placement=files"
      ]);
  });
});

function FilesDataHook({
  activeProjectId,
  i18n,
  onValue
}: {
  activeProjectId?: string;
  i18n: I18nApi;
  onValue: (value: ReturnType<typeof useFilesExplorerData>) => void;
}) {
  onValue(useFilesExplorerData({ activeProjectId, i18n }));
  return null;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function resource(resourceId: string, name = resourceId): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId: "project-1",
    kind: "file",
    resourceType: "upload-files",
    name,
    status: "active",
    icon: "document",
    metadata: {},
    files: [],
    tags: [],
    createdAt: "2026-07-29T00:00:00.000Z",
    createdBy: "user-admin",
    updatedAt: "2026-07-29T00:00:00.000Z",
    updatedBy: "user-admin"
  };
}

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: projectId,
    portfolio: "default",
    role: "owner",
    status: "active",
    icon: "briefcase",
    createdAt: "2026-07-29T00:00:00.000Z",
    createdBy: "user-admin",
    updatedAt: "2026-07-29T00:00:00.000Z",
    updatedBy: "user-admin",
    tags: [],
    members: [],
    metadata: {}
  };
}
