// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkflowLineageSqlPreviewWorkspace } from "./useWorkflowLineageSqlPreviewWorkspace";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sqlStudioServiceMock = vi.hoisted(() => ({ loadSqlStudioWorkspace: vi.fn() }));

vi.mock("../../../sql-studio/services/sqlStudioService", () => sqlStudioServiceMock);

type HookResult<T> = { readonly current: T; unmount: () => void };
const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  sqlStudioServiceMock.loadSqlStudioWorkspace.mockResolvedValue({ ok: true, worksheets: [] });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useWorkflowLineageSqlPreviewWorkspace", () => {
  it("loads a project-scoped SQL workspace when preview fallback is needed", async () => {
    const hook = renderHook(() => useWorkflowLineageSqlPreviewWorkspace({
      currentProjectId: "project-1",
      enabled: true,
      sourceKey: "table-1"
    }));

    await flushEffects();

    expect(sqlStudioServiceMock.loadSqlStudioWorkspace).toHaveBeenCalledWith("/api/sql-studio?projectId=project-1");
    expect(hook.current).toMatchObject({ ok: true, worksheets: [] });
  });

  it("does not load SQL Studio when the selected lineage seed already has preview data", async () => {
    const hook = renderHook(() => useWorkflowLineageSqlPreviewWorkspace({
      currentProjectId: "project-1",
      enabled: false,
      sourceKey: "table-1"
    }));

    await flushEffects();

    expect(sqlStudioServiceMock.loadSqlStudioWorkspace).not.toHaveBeenCalled();
    expect(hook.current).toBeNull();
  });
});

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => root.render(<HookHarness render={render} result={result} />));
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

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
