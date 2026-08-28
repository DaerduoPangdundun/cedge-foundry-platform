// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { apiGet, apiPost } from "../../../shared/api";
import type { FileExplorerRecord, PlatformProjectRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProjectFileReferences } from "./useProjectFileReferences";

vi.mock("../../../shared/api", () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  vi.mocked(apiGet).mockReset();
  vi.mocked(apiPost).mockReset();
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useProjectFileReferences", () => {
  it("loads eligible cross-project files and creates a governed reference", async () => {
    const source = resource("source-project", "dataset-one", "Dataset one");
    const created = {
      ...source,
      resourceId: "project-file-reference-aabbcc",
      projectId: "destination-project",
      placement: "reference" as const,
      reference: {
        kind: "file" as const,
        projectId: source.projectId,
        resourceId: source.resourceId
      }
    };
    vi.mocked(apiGet).mockResolvedValue({ items: [source], page: { limit: 100, nextCursor: null } });
    vi.mocked(apiPost).mockResolvedValue({ resource: created });
    const onProjectResourceChanged = vi.fn();
    const onNoticeChange = vi.fn();
    const hook = renderHook(() => useProjectFileReferences({
      activeProject: activeProject(),
      existingReferences: [],
      i18n: { t: (key: string) => key } as never,
      onProjectResourceChanged,
      onNoticeChange,
      projects: [project("destination-project"), project("source-project")]
    }));

    act(() => hook.current.openDialog());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(apiGet).toHaveBeenCalledWith(
      "/api/projects/source-project/resources?limit=100&view=directory&placement=files"
    );
    expect(hook.current.availableResources).toEqual([source]);

    act(() => hook.current.setSelectedResourceId(source.resourceId));
    await act(async () => {
      await hook.current.createReference();
    });

    expect(apiPost).toHaveBeenCalledWith("/api/projects/destination-project/resources", {
      name: source.name,
      placement: "reference",
      reference: {
        kind: "file",
        projectId: source.projectId,
        resourceId: source.resourceId
      }
    });
    expect(onProjectResourceChanged).toHaveBeenCalledWith(created);
    expect(hook.current.open).toBe(false);
  });

  it("filters folders and resources that are already referenced", async () => {
    const source = resource("source-project", "dataset-one", "Dataset one");
    const folder = { ...resource("source-project", "folder-one", "Folder one"), kind: "folder" as const };
    vi.mocked(apiGet).mockResolvedValue({ items: [source, folder], page: { limit: 100, nextCursor: null } });
    const hook = renderHook(() => useProjectFileReferences({
      activeProject: activeProject(),
      existingReferences: [{
        ...resource("destination-project", "reference-one", source.name),
        placement: "reference",
        reference: { kind: "file", projectId: source.projectId, resourceId: source.resourceId }
      }],
      i18n: { t: (key: string) => key } as never,
      onProjectResourceChanged: vi.fn(),
      onNoticeChange: vi.fn(),
      projects: [project("destination-project"), project("source-project")]
    }));

    act(() => hook.current.openDialog());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(hook.current.availableResources).toEqual([]);
  });
});

function activeProject(): FileExplorerRecord {
  return {
    id: "destination-project",
    name: "Destination project",
    kind: "project",
    role: "owner",
    portfolio: "default",
    lastViewed: "2026-07-30T00:00:00.000Z",
    icon: "folder-close",
    description: "",
    payload: {}
  };
}

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: projectId,
    portfolio: "default",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "owner",
    tags: [],
    members: []
  };
}

function resource(projectId: string, resourceId: string, name: string): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId,
    name,
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "database",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "owner",
    tags: []
  };
}

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => {
    root.render(<HookHarness render={render} result={result} />);
  });
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount
  };
  mountedHooks.push(hook);
  return hook;
}

function HookHarness<T>({ render, result }: { render: () => T; result: { current?: T } }) {
  result.current = render();
  return null;
}
