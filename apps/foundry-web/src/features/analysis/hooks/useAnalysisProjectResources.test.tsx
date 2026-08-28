// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAnalysisProjectResources } from "./useAnalysisProjectResources";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadAnalysisProjectResourcesMock = vi.hoisted(() => vi.fn(
  (_projectId: string, _options?: { signal?: AbortSignal }) => new Promise<never>(() => undefined)
));

vi.mock("../services/analysisService", () => ({
  loadAnalysisProjectResources: loadAnalysisProjectResourcesMock
}));

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  loadAnalysisProjectResourcesMock.mockClear();
});

describe("useAnalysisProjectResources", () => {
  it("aborts the stale project traversal when scope changes and on unmount", () => {
    let projectId = "project-one";
    const hook = renderHook(() => useAnalysisProjectResources({ projectId }));
    const firstSignal = requestSignal(0);

    act(() => {
      projectId = "project-two";
      hook.rerender();
    });

    expect(firstSignal.aborted).toBe(true);
    const secondSignal = requestSignal(1);
    expect(secondSignal.aborted).toBe(false);

    hook.unmount();
    expect(secondSignal.aborted).toBe(true);
  });
});

function requestSignal(callIndex: number): AbortSignal {
  const options = loadAnalysisProjectResourcesMock.mock.calls[callIndex]?.[1] as { signal?: AbortSignal } | undefined;
  if (!options?.signal) throw new Error(`Request ${callIndex} did not receive an AbortSignal`);
  return options.signal;
}

function renderHook<T>(useHook: () => T): { readonly current: T; rerender: () => void; unmount: () => void } {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T | undefined;

  function HookHarness() {
    current = useHook();
    return null;
  }

  const rerender = () => {
    root.render(<HookHarness />);
  };
  act(rerender);
  let mounted = true;
  const result = {
    get current() {
      if (current === undefined) throw new Error("Hook result was read before render");
      return current;
    },
    rerender: () => act(rerender),
    unmount: () => {
      if (!mounted) return;
      mounted = false;
      act(() => root.unmount());
      container.remove();
    }
  };
  mountedHooks.push(result);
  return result;
}
