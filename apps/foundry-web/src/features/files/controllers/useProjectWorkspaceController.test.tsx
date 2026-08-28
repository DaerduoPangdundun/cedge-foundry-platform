// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useProjectWorkspaceController } from "./useProjectWorkspaceController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];

afterEach(() => {
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
});

describe("useProjectWorkspaceController", () => {
  it("keeps the details panel closed until a right-side tool opens it", () => {
    let controller!: ReturnType<typeof useProjectWorkspaceController>;
    const host = document.createElement("div");
    const root = createRoot(host);
    mountedRoots.push(root);

    act(() => {
      root.render(
        <Hook
          activeProjectId="project-1"
          onValue={(value) => { controller = value; }}
        />
      );
    });
    expect(controller.projectDetailsVisible).toBe(false);

    act(() => controller.setProjectDetailsOpen(true));
    expect(controller.projectDetailsVisible).toBe(true);

    act(() => controller.setProjectDetailsOpen(false));
    expect(controller.projectDetailsVisible).toBe(false);
  });

  it("supports a real cover page view and resets it when the project changes", () => {
    let controller!: ReturnType<typeof useProjectWorkspaceController>;
    let projectId = "project-1";
    const host = document.createElement("div");
    const root = createRoot(host);
    mountedRoots.push(root);

    const render = () => {
      root.render(
        <Hook
          activeProjectId={projectId}
          onValue={(value) => { controller = value; }}
        />
      );
    };
    act(render);
    act(() => controller.setActiveWorkspaceView("cover"));
    expect(controller.activeWorkspaceView).toBe("cover");

    projectId = "project-2";
    act(render);
    expect(controller.activeWorkspaceView).toBe("files");
  });
});

function Hook({
  activeProjectId,
  onValue
}: {
  activeProjectId: string;
  onValue: (value: ReturnType<typeof useProjectWorkspaceController>) => void;
}) {
  onValue(useProjectWorkspaceController({
    activeProjectId,
    isSqlStudioProject: false
  }));
  return null;
}
