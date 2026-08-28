// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { usePipelineUploadCreatedHandler } from "./usePipelineUploadCreatedHandler";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("usePipelineUploadCreatedHandler", () => {
  it("marks the workspace dirty as soon as an upload is added", () => {
    const markDeploymentDirtyIfBuilt = vi.fn();
    const requestPipelineLayout = vi.fn();
    const setActiveNodeId = vi.fn();
    const setLocalUploads = vi.fn();
    const callback = renderHook(() => usePipelineUploadCreatedHandler({
      i18n: {
        number: (value: number) => String(value),
        t: () => "upload created"
      } as unknown as I18nApi,
      localUploadNodes: [],
      markDeploymentDirtyIfBuilt,
      requestPipelineLayout,
      setActionMenuOpen: vi.fn(),
      setActiveNodeId,
      setLocalUploads,
      setNodePositions: vi.fn(),
      setNotice: vi.fn(),
      setPipelineCoachVisible: vi.fn(),
      setPipelineStarted: vi.fn(),
      setPipelineStartMode: vi.fn(),
      setPreviewCollapsed: vi.fn()
    }));

    act(() => {
      callback.current({
        activeFileIndex: 5,
        pendingFileCount: 1,
        record: {
          resourceId: "official-arrivals-upload",
          resourceName: "Official arrivals upload",
          uploadedAt: "2026-07-20T06:10:00.000Z",
          files: []
        }
      });
    });

    expect(markDeploymentDirtyIfBuilt).toHaveBeenCalledOnce();
    expect(requestPipelineLayout).toHaveBeenCalledOnce();
    expect(setLocalUploads).toHaveBeenCalledOnce();
    expect(setActiveNodeId).toHaveBeenCalledWith("local-upload:official-arrivals-upload:5");
  });
});

function renderHook<T>(useHook: () => T): HookResult<T> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T;

  function HookHarness() {
    current = useHook();
    return null;
  }

  act(() => {
    root.render(<HookHarness />);
  });

  const result = {
    get current() {
      return current!;
    },
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    }
  };
  mountedHooks.push(result);
  return result;
}
