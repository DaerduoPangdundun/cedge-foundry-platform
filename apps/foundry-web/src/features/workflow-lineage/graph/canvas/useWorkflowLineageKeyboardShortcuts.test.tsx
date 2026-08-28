// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { useWorkflowLineageKeyboardShortcuts } from "./useWorkflowLineageKeyboardShortcuts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.restoreAllMocks();
});

describe("useWorkflowLineageKeyboardShortcuts", () => {
  it("toggles the Workshop split view when a graph has a Workshop app", () => {
    const setPreviewCollapsed = vi.fn();
    renderShortcuts(true, setPreviewCollapsed);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));
    });

    expect(setPreviewCollapsed).toHaveBeenCalledOnce();
  });

  it("does not claim the Workshop shortcut when no Workshop app is present", () => {
    const setPreviewCollapsed = vi.fn();
    renderShortcuts(false, setPreviewCollapsed);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));
    });

    expect(setPreviewCollapsed).not.toHaveBeenCalled();
  });
});

function renderShortcuts(
  workshopAvailable: boolean,
  setPreviewCollapsed: (updater: (current: boolean) => boolean) => void
): HookResult<null> {
  const hook = renderHook(() => {
    useWorkflowLineageKeyboardShortcuts({
      activeTab: "graph",
      applyGraphLayout: vi.fn(),
      copySelectedGraphNodes: vi.fn(async () => undefined),
      deleteTextNode: vi.fn(),
      enabled: true,
      exitPresentationMode: vi.fn(),
      fitGraphToView: vi.fn(),
      graphNodes: [],
      homeVisible: false,
      i18n: createI18n("en-US"),
      layoutSelectedGraphNodes: vi.fn(),
      navigatePresentationFrame: vi.fn(),
      onNotice: vi.fn(),
      presentationFrameCount: 0,
      presentationMode: false,
      redoGraphChange: vi.fn(),
      removeNodesFromGraph: vi.fn(),
      saveGraph: vi.fn(),
      selectDirectionalNodes: vi.fn(),
      selectedNodeIds: [],
      selectedNodes: [],
      selectedTextNodeId: null,
      setPreviewCollapsed,
      setSelectedTextNodeId: vi.fn(),
      setTextNodeContextMenu: vi.fn(),
      textNodes: [],
      undoGraphChange: vi.fn(),
      updateGraphSelection: vi.fn(),
      workshopAvailable
    });
    return null;
  });
  return hook;
}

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
