// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { useContourWorkspacePathController } from "./useContourWorkspacePathController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useContourWorkspacePathController", () => {
  it("creates multiple result-backed paths and selects the newest path", () => {
    const notice = vi.fn();
    const clearTableData = vi.fn();
    const hook = renderHook(() => renderPathController({ onClearTableData: clearTableData, onNotice: notice }));

    act(() => {
      hook.current.startPathFromResult();
    });

    expect(hook.current.activeAnalysisPath).toBe("resultingSet-1");
    expect(hook.current.resultingSetPaths).toEqual([
      { id: "resultingSet-1", name: "house_code result 1" }
    ]);
    expect(clearTableData).toHaveBeenCalledTimes(1);

    act(() => {
      hook.current.startPathFromResult();
    });

    expect(hook.current.activeAnalysisPath).toBe("resultingSet-2");
    expect(hook.current.resultingSetPaths.map((path) => path.name)).toEqual([
      "house_code result 1",
      "house_code result 2"
    ]);
    expect(notice).toHaveBeenLastCalledWith("Started a new path from the result set.");
  });

  it("switches and deletes result-backed paths without collapsing the remaining path", () => {
    const hook = renderHook(() => renderPathController());

    act(() => {
      hook.current.startPathFromResult();
    });
    act(() => {
      hook.current.startPathFromResult();
    });
    act(() => {
      hook.current.selectResultingSetPath("resultingSet-1");
    });

    expect(hook.current.activeAnalysisPath).toBe("resultingSet-1");
    expect(hook.current.resultingSetPathName).toBe("house_code result 1");

    act(() => {
      hook.current.deleteResultingSetPath();
    });

    expect(hook.current.activeAnalysisPath).toBe("resultingSet-2");
    expect(hook.current.resultingSetPaths).toEqual([
      { id: "resultingSet-2", name: "house_code result 2" }
    ]);

    act(() => {
      hook.current.deleteResultingSetPath();
    });

    expect(hook.current.activeAnalysisPath).toBe("source");
    expect(hook.current.resultingSetPaths).toEqual([]);
  });

  it("keeps viewing mode read-only when creating a result-backed path", () => {
    const notice = vi.fn();
    const hook = renderHook(() => renderPathController({ canEdit: false, onNotice: notice }));

    act(() => {
      hook.current.startPathFromResult();
    });

    expect(hook.current.activeAnalysisPath).toBe("source");
    expect(hook.current.resultingSetPaths).toEqual([]);
    expect(notice).toHaveBeenCalledWith("Viewing mode is read-only.");
  });

  it("does not repeat result in generated path names", () => {
    const hook = renderHook(() => renderPathController({ datasetName: "house_code result" }));

    act(() => {
      hook.current.startPathFromResult();
    });

    expect(hook.current.resultingSetPathName).toBe("house_code result 1");
  });

  it("creates a new path from a copied result-backed path", () => {
    const notice = vi.fn();
    const clearTableData = vi.fn();
    const hook = renderHook(() => renderPathController({ onClearTableData: clearTableData, onNotice: notice }));

    act(() => {
      hook.current.startPathFromResult();
    });
    act(() => {
      hook.current.stagePathCopy("copyToNewAnalysis");
    });

    expect(hook.current.copiedPathName).toBe("house_code result 1");

    act(() => {
      hook.current.createCopiedPathFromMenu();
    });

    expect(hook.current.activeAnalysisPath).toBe("resultingSet-2");
    expect(hook.current.resultingSetPaths.map((path) => path.name)).toEqual([
      "house_code result 1",
      "house_code result 1 copy"
    ]);
    expect(clearTableData).toHaveBeenCalledTimes(2);
    expect(notice).toHaveBeenLastCalledWith("Created path from copied path as house_code result 1 copy.");
  });

  it("uses a unique name when pasting the same copied path more than once", () => {
    const hook = renderHook(() => renderPathController());

    act(() => {
      hook.current.startPathFromResult();
    });
    act(() => {
      hook.current.stagePathCopy("copyToNewAnalysis");
    });
    act(() => {
      hook.current.createCopiedPathFromMenu();
    });
    act(() => {
      hook.current.createCopiedPathFromMenu();
    });

    expect(hook.current.resultingSetPaths.map((path) => path.name)).toEqual([
      "house_code result 1",
      "house_code result 1 copy",
      "house_code result 1 copy 2"
    ]);
  });

  it("adds and removes visible tags on the active result-backed path", () => {
    const hook = renderHook(() => renderPathController());

    act(() => {
      hook.current.startPathFromResult();
    });
    act(() => {
      hook.current.setPathTagDraft("Needs review");
    });
    act(() => {
      hook.current.addResultingSetPathTag();
    });
    act(() => {
      hook.current.setPathTagDraft("needs review");
    });
    act(() => {
      hook.current.addResultingSetPathTag();
    });
    act(() => {
      hook.current.setPathTagDraft("Published");
    });
    act(() => {
      hook.current.addResultingSetPathTag();
    });

    expect(hook.current.pathTagDraft).toBe("");
    expect(hook.current.resultingSetPaths).toEqual([
      { id: "resultingSet-1", name: "house_code result 1", tags: ["Needs review", "Published"] }
    ]);

    act(() => {
      hook.current.removeResultingSetPathTag("Needs review");
    });

    expect(hook.current.resultingSetPaths).toEqual([
      { id: "resultingSet-1", name: "house_code result 1", tags: ["Published"] }
    ]);

    act(() => {
      hook.current.removeResultingSetPathTag("Published");
    });

    expect(hook.current.resultingSetPaths).toEqual([
      { id: "resultingSet-1", name: "house_code result 1" }
    ]);
  });
});

function renderPathController({
  canEdit = true,
  datasetName = "house_code",
  onClearTableData = vi.fn(),
  onNotice = vi.fn()
}: {
  canEdit?: boolean;
  datasetName?: string;
  onClearTableData?: () => void;
  onNotice?: (notice: string | null) => void;
} = {}) {
  return useContourWorkspacePathController({
    canEdit,
    datasetName,
    i18n: createI18n("en-US"),
    onClearTableData,
    onCloseBoardPickers: vi.fn(),
    onCreateNewPath: vi.fn(),
    onNavigate: vi.fn(),
    onNotice,
    onResetJoinState: vi.fn(),
    onSetEditModeMenuOpen: vi.fn(),
    onSetSourceCardSelected: vi.fn()
  });
}

function renderHook<T>(useHook: () => T): HookResult<T> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T | undefined;

  function TestComponent() {
    current = useHook();
    return null;
  }

  act(() => {
    root.render(<TestComponent />);
  });

  const hook = {
    get current() {
      if (current === undefined) throw new Error("Hook result was read before render.");
      return current;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  };
  mountedHooks.push(hook);
  return hook;
}
