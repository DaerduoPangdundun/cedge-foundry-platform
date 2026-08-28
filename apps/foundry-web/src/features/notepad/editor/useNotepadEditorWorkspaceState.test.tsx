// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  useNotepadEditorWorkspaceState,
  type NotepadEditorWorkspaceState
} from "./useNotepadEditorWorkspaceState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<ReturnType<typeof createRoot>> = [];

afterEach(() => {
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
});

function renderWorkspaceState(documentId: string) {
  const element = document.createElement("div");
  const root = createRoot(element);
  mountedRoots.push(root);
  let current: NotepadEditorWorkspaceState | null = null;

  function Harness({ id }: { id: string }) {
    current = useNotepadEditorWorkspaceState(id);
    return null;
  }

  act(() => root.render(<Harness id={documentId} />));

  return {
    get current() {
      if (!current) throw new Error("Workspace state did not render");
      return current;
    },
    rerender(id: string) {
      act(() => root.render(<Harness id={id} />));
    }
  };
}

describe("useNotepadEditorWorkspaceState", () => {
  it("preserves view preferences but closes document-local panels on document change", () => {
    const hook = renderWorkspaceState("document-a");

    act(() => {
      hook.current.setViewMode("web");
      hook.current.setZoom(125);
      hook.current.setShowRuler(true);
      hook.current.setNavigationOpen(true);
      hook.current.setActiveReferencePanel("citation");
      hook.current.setActivePageRegionTarget({ region: "header", focusMode: "editor" });
      hook.current.setReviewOpen(true);
    });

    hook.rerender("document-b");

    expect(hook.current.viewMode).toBe("web");
    expect(hook.current.zoom).toBe(125);
    expect(hook.current.showRuler).toBe(true);
    expect(hook.current.navigationOpen).toBe(false);
    expect(hook.current.activeReferencePanel).toBeNull();
    expect(hook.current.activePageRegionTarget).toBeNull();
    expect(hook.current.reviewOpen).toBe(false);
  });

  it("drops a page-region target when leaving the Insert tab", () => {
    const hook = renderWorkspaceState("document-a");

    act(() => {
      hook.current.setRibbonTab("insert");
      hook.current.setActivePageRegionTarget({ region: "footer", focusMode: "pageNumber" });
    });
    expect(hook.current.activePageRegionTarget).not.toBeNull();

    act(() => hook.current.setRibbonTab("home"));
    expect(hook.current.activePageRegionTarget).toBeNull();
  });
});
