// @vitest-environment happy-dom

import { act, type SetStateAction } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultViewport, type CanvasViewport } from "../../domain/WorkflowLineageModel";
import { useWorkflowLineageViewport } from "./useWorkflowLineageViewport";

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

function viewportHarness(initialViewport: CanvasViewport) {
  let viewport = initialViewport;
  const canvas = document.createElement("div");
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    bottom: 800,
    height: 800,
    left: 0,
    right: 1000,
    top: 0,
    width: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({})
  });
  const setViewport = vi.fn((next: SetStateAction<CanvasViewport>) => {
    viewport = typeof next === "function" ? next(viewport) : next;
  });
  const hook = renderHook(() => useWorkflowLineageViewport({
    canvasRef: { current: canvas },
    codeLineageActive: false,
    graphDependencyScope: "all",
    graphMemberNodes: [],
    homeVisible: true,
    layoutResetKey: "project:test",
    nodeCount: 0,
    setViewport,
    storedLayoutHasViewport: false,
    textNodes: [],
    viewport,
    visibleNodes: []
  }));
  return {
    result: hook,
    currentViewport: () => viewport,
    setViewport
  };
}

describe("useWorkflowLineageViewport", () => {
  it("zooms around the canvas center without resetting the pan origin", () => {
    const harness = viewportHarness({ x: 20, y: 40, zoom: 0.55 });

    act(() => harness.result.current.zoomBy(1.15));

    expect(harness.currentViewport()).toEqual({
      x: expect.closeTo(-52, 1),
      y: expect.closeTo(-14, 1),
      zoom: expect.closeTo(0.6325, 4)
    });
  });

  it("marks a home graph fit by first restoring the default viewport", () => {
    const harness = viewportHarness({ x: 25, y: 50, zoom: 0.75 });

    act(() => harness.result.current.requestHomeGraphFit());

    expect(harness.currentViewport()).toEqual(defaultViewport);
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
