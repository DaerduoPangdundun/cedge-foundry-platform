// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SectionId } from "../../../shared/types";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";
import { useProjectWorkspaceNavigation } from "./useProjectWorkspaceNavigation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
let lastSelectProjectFile = vi.fn<(file: ProjectWorkspaceFile) => void>();
let lastProjectReferenceOpen = vi.fn<(sourceProjectId: string) => void>();
let lastClearProjectFileSelection = vi.fn<() => void>();

afterEach(() => {
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
  window.history.replaceState(null, "", "/foundry/");
});

describe("useProjectWorkspaceNavigation", () => {
  it("opens a data-pipeline resource in Pipeline Builder and clears a stale SQL target", () => {
    window.history.replaceState(
      null,
      "",
      "/foundry/?section=datasetPreview&projectId=project-1&sqlTable=stale_table"
    );
    const onNavigate = vi.fn<(section: SectionId) => void>();
    const file: ProjectWorkspaceFile = {
      id: "pipeline-1",
      name: "Vessel positions",
      kind: "file",
      icon: "flow-linear",
      section: "datasetPreview",
      payload: {
        resourceId: "pipeline-1",
        projectId: "project-1",
        resourceType: "data-pipeline",
        name: "Vessel positions"
      }
    };
    let navigation!: ReturnType<typeof useProjectWorkspaceNavigation>;

    const host = document.createElement("div");
    const root = createRoot(host);
    mountedRoots.push(root);
    act(() => {
      root.render(<Hook onValue={(value) => { navigation = value; }} onNavigate={onNavigate} />);
    });
    act(() => navigation.openProjectFile(file));
    act(() => {
      root.render(
        <Hook
          activeProjectId="source-project"
          onValue={(value) => { navigation = value; }}
          onNavigate={onNavigate}
        />
      );
    });

    const url = new URL(window.location.href);
    expect(onNavigate).toHaveBeenCalledWith("pipeline");
    expect(url.searchParams.get("resourceId")).toBe("pipeline-1");
    expect(url.searchParams.get("resourceType")).toBe("data-pipeline");
    expect(url.searchParams.get("resourceName")).toBe("Vessel positions");
    expect(url.searchParams.has("sqlTable")).toBe(false);
  });

  it("opens a saved Map with an explicit project resource binding", () => {
    const onNavigate = vi.fn<(section: SectionId) => void>();
    const file: ProjectWorkspaceFile = {
      id: "map-1",
      name: "Port operations",
      kind: "file",
      icon: "map",
      section: "map",
      payload: {
        resourceId: "map-1",
        projectId: "project-1",
        resourceType: "runtime-map",
        name: "Port operations"
      }
    };
    let navigation!: ReturnType<typeof useProjectWorkspaceNavigation>;

    const host = document.createElement("div");
    const root = createRoot(host);
    mountedRoots.push(root);
    act(() => {
      root.render(<Hook onValue={(value) => { navigation = value; }} onNavigate={onNavigate} />);
    });
    act(() => navigation.openProjectFile(file));

    const url = new URL(window.location.href);
    expect(onNavigate).toHaveBeenCalledWith("map");
    expect(url.searchParams.get("projectId")).toBe("project-1");
    expect(url.searchParams.get("resourceId")).toBe("map-1");
    expect(url.searchParams.get("resourceType")).toBe("runtime-map");
    expect(url.searchParams.get("resourceName")).toBe("Port operations");
  });

  it("opens a file reference using the source project and resource binding", () => {
    const onNavigate = vi.fn<(section: SectionId) => void>();
    const file: ProjectWorkspaceFile = {
      id: "project-file-reference-1",
      name: "Upstream port map",
      kind: "file",
      icon: "map",
      section: "map",
      payload: {
        resourceId: "project-file-reference-1",
        projectId: "destination-project",
        resourceType: "runtime-map",
        name: "Upstream port map",
        placement: "reference",
        reference: {
          kind: "file",
          projectId: "source-project",
          resourceId: "source-map"
        }
      }
    };
    let navigation!: ReturnType<typeof useProjectWorkspaceNavigation>;

    const host = document.createElement("div");
    const root = createRoot(host);
    mountedRoots.push(root);
    act(() => {
      root.render(<Hook onValue={(value) => { navigation = value; }} onNavigate={onNavigate} />);
    });
    act(() => navigation.openProjectFile(file));

    const url = new URL(window.location.href);
    expect(onNavigate).toHaveBeenCalledWith("map");
    expect(lastProjectReferenceOpen).toHaveBeenCalledWith("source-project");
    expect(lastClearProjectFileSelection).toHaveBeenCalledTimes(1);
    expect(url.searchParams.get("projectId")).toBe("source-project");
    expect(url.searchParams.get("resourceId")).toBe("source-map");
    expect(url.searchParams.get("resourceType")).toBe("runtime-map");
    expect(lastSelectProjectFile).toHaveBeenCalledWith(expect.objectContaining({
      id: "source-map",
      payload: expect.objectContaining({
        projectId: "source-project",
        resourceId: "source-map"
      })
    }));
  });
});

function Hook({
  activeProjectId = "project-1",
  onNavigate,
  onValue
}: {
  activeProjectId?: string;
  onNavigate: (section: SectionId) => void;
  onValue: (value: ReturnType<typeof useProjectWorkspaceNavigation>) => void;
}) {
  if (activeProjectId === "project-1") {
    lastSelectProjectFile = vi.fn();
    lastProjectReferenceOpen = vi.fn();
    lastClearProjectFileSelection = vi.fn();
  }
  onValue(useProjectWorkspaceNavigation({
    activeProjectId,
    clearProjectFileSelection: lastClearProjectFileSelection,
    currentFolderId: null,
    onNavigate,
    onProjectReferenceOpen: lastProjectReferenceOpen,
    openProjectFolder: vi.fn(),
    projectFolderById: new Map(),
    selectProjectFile: lastSelectProjectFile,
    setCurrentFolderId: vi.fn(),
    setProjectDetailsOpen: vi.fn()
  }));
  return null;
}
