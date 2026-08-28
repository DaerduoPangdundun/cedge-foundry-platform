// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { apiPatch } from "../../../shared/api";
import type { PlatformProjectRecord } from "../../../shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProjectDiscoverability } from "./useProjectDiscoverability";

vi.mock("../../../shared/api", () => ({
  apiPatch: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  vi.mocked(apiPatch).mockReset();
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useProjectDiscoverability", () => {
  it("adds, deduplicates, saves and projects the persisted tag record", async () => {
    const project = projectRecord(["maritime"]);
    const saved = projectRecord(["maritime", "governed"]);
    const onProjectChanged = vi.fn();
    const onProjectContextChange = vi.fn();
    vi.mocked(apiPatch).mockResolvedValue({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-07-30T00:00:00.000Z",
      project: saved
    });
    const hook = renderHook(() => useProjectDiscoverability({
      project,
      onProjectChanged,
      onProjectContextChange
    }));

    act(() => {
      hook.current.setTagDraft("governed, maritime");
    });
    act(() => {
      hook.current.addDraftTags();
    });

    expect(hook.current.tags).toEqual(["maritime", "governed"]);
    expect(hook.current.dirty).toBe(true);

    await act(async () => {
      await hook.current.save();
    });

    expect(apiPatch).toHaveBeenCalledWith("/api/projects/project-one", {
      tags: ["maritime", "governed"]
    });
    expect(onProjectChanged).toHaveBeenCalledWith(saved);
    expect(onProjectContextChange).toHaveBeenCalledWith(expect.objectContaining({
      id: "project-one",
      payload: expect.objectContaining({
        tags: ["maritime", "governed"]
      })
    }));
    expect(hook.current.dirty).toBe(false);
  });

  it("keeps edited tags local when persistence fails", async () => {
    vi.mocked(apiPatch).mockRejectedValue(new Error("update denied"));
    const project = projectRecord(["maritime"]);
    const hook = renderHook(() => useProjectDiscoverability({
      project,
      onProjectChanged: vi.fn(),
      onProjectContextChange: vi.fn()
    }));

    act(() => {
      hook.current.removeTag("maritime");
    });
    await act(async () => {
      await hook.current.save();
    });

    expect(hook.current.tags).toEqual([]);
    expect(hook.current.dirty).toBe(true);
    expect(hook.current.error).toBe("update denied");
  });
});

function projectRecord(tags: string[]): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name: "Project one",
    portfolio: "portfolio-one",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-07-29T00:00:00.000Z",
    createdBy: "owner-one",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "owner-one",
    tags,
    members: []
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

function HookHarness<T>({
  render,
  result
}: {
  render: () => T;
  result: { current?: T };
}) {
  result.current = render();
  return null;
}
