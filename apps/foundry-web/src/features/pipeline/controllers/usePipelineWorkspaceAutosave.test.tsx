// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  usePipelineWorkspaceAutosave,
  type UsePipelineWorkspaceAutosaveInput
} from "./usePipelineWorkspaceAutosave";

function renderAutosave(initialProps: UsePipelineWorkspaceAutosaveInput) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let props = initialProps;
  function Probe() {
    usePipelineWorkspaceAutosave(props);
    return null;
  }
  act(() => root.render(<Probe />));
  return {
    rerender(nextProps: UsePipelineWorkspaceAutosaveInput) {
      props = nextProps;
      act(() => root.render(<Probe />));
    },
    unmount() {
      act(() => root.unmount());
      container.remove();
    }
  };
}

describe("usePipelineWorkspaceAutosave", () => {
  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("debounces dirty edits and saves the latest revision", async () => {
    const save = vi.fn().mockResolvedValue(true);
    const hook = renderAutosave({ delayMs: 500, editRevision: 1, enabled: true, save, saveState: "dirty" });

    await act(async () => vi.advanceTimersByTime(300));
    hook.rerender({ delayMs: 500, editRevision: 2, enabled: true, save, saveState: "dirty" });
    await act(async () => vi.advanceTimersByTime(499));
    expect(save).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(1));
    expect(save).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("does not autosave hydration state or protected/unready workspaces", async () => {
    const save = vi.fn().mockResolvedValue(true);
    const hook = renderAutosave({ delayMs: 100, editRevision: 0, enabled: true, save, saveState: "dirty" });

    await act(async () => vi.advanceTimersByTime(100));
    hook.rerender({ delayMs: 100, editRevision: 1, enabled: false, save, saveState: "dirty" });
    await act(async () => vi.advanceTimersByTime(100));
    expect(save).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("does not loop on a failed revision and retries after the next edit", async () => {
    const save = vi.fn().mockResolvedValue(false);
    const hook = renderAutosave({ delayMs: 100, editRevision: 3, enabled: true, save, saveState: "dirty" });

    await act(async () => vi.advanceTimersByTime(100));
    hook.rerender({ delayMs: 100, editRevision: 3, enabled: false, save, saveState: "dirty" });
    hook.rerender({ delayMs: 100, editRevision: 3, enabled: true, save, saveState: "dirty" });
    await act(async () => vi.advanceTimersByTime(100));
    expect(save).toHaveBeenCalledTimes(1);

    hook.rerender({ delayMs: 100, editRevision: 4, enabled: true, save, saveState: "dirty" });
    await act(async () => vi.advanceTimersByTime(100));
    expect(save).toHaveBeenCalledTimes(2);
    hook.unmount();
  });

  it("warns before refreshing while a revision is still dirty", () => {
    const addEventListener = vi.spyOn(window, "addEventListener");
    const removeEventListener = vi.spyOn(window, "removeEventListener");
    const hook = renderAutosave({
      editRevision: 1,
      enabled: true,
      save: vi.fn().mockResolvedValue(true),
      saveState: "dirty"
    });

    expect(addEventListener).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    hook.unmount();
    expect(removeEventListener).toHaveBeenCalledWith("beforeunload", expect.any(Function));
  });
});
