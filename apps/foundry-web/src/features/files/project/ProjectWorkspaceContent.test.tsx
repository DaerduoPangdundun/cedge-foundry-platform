// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";
import { ProjectWorkspaceContent, type ProjectWorkspaceContentText } from "./ProjectWorkspaceContent";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, disabled, onClick, text }: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      text?: ReactNode;
    }) => React.createElement("button", { disabled, onClick, type: "button" }, children ?? text),
    HTMLTable: ({ children, className }: { children?: ReactNode; className?: string }) =>
      React.createElement("table", { className }, children),
    HTMLSelect: ({ children, ...props }: { children?: ReactNode }) =>
      React.createElement("select", props, children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    InputGroup: ({ leftIcon: _leftIcon, ...props }: Record<string, unknown>) =>
      React.createElement("input", props),
    Spinner: () => React.createElement("span", { "data-testid": "spinner" }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

const text: ProjectWorkspaceContentText = {
  actions: "Actions",
  emptyFolder: "This folder is empty",
  emptyTrash: "Trash is empty",
  files: "Files",
  lastUpdated: "Last updated",
  name: "Name",
  pinned: "Pinned",
  pinnedDescription: "Important files",
  permanentlyDeleteResource: "Delete",
  restoreResource: "Restore",
  status: "Status",
  tags: "Tags",
  trash: "Trash"
};

describe("ProjectWorkspaceContent", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it("shows loading instead of a false empty-folder state while the first page is pending", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => root?.render(renderContent(true)));
    expect(container?.querySelector('[role="status"]')).not.toBeNull();
    expect(container?.textContent).not.toContain(text.emptyFolder);

    act(() => root?.render(renderContent(false)));
    expect(container?.querySelector('[role="status"]')).toBeNull();
    expect(container?.textContent).toContain(text.emptyFolder);
  });

  it("marks the updated-at column so dates stay on one line in narrow layouts", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    const file: ProjectWorkspaceFile = {
      id: "agent-1",
      name: "General CAD drawing agent",
      kind: "file",
      icon: "chat",
      lastUpdated: "2026-08-13T12:00:00.000Z"
    };

    act(() => root?.render(renderContent(false, [file])));

    const updatedCells = container.querySelectorAll(".project-file-updated-cell");
    expect(updatedCells).toHaveLength(2);
    expect(updatedCells[0]?.tagName).toBe("TH");
    expect(updatedCells[1]?.tagName).toBe("TD");
  });
});

function renderContent(resourcesLoading: boolean, projectFiles: ProjectWorkspaceFile[] = []) {
  return (
    <I18nProvider value={createI18n("en-US")}>
      <ProjectWorkspaceContent
        creatingResource={false}
        currentFolder={null}
        formatDate={(value) => value ?? ""}
        isSqlStudioProject={false}
        newResourceAnchor="toolbar"
        newResourceOpen={false}
        projectFiles={projectFiles}
        query=""
        resourcesHasMore={false}
        resourcesLoading={resourcesLoading}
        resourcesLoadingMore={false}
        renderFileActions={() => null}
        renderInlineRenameControl={(_target, _source, value) => value}
        renderNewResourceMenu={() => null}
        selectedFileIds={new Set()}
        selectedProjectFile={null}
        sort="updated-desc"
        text={text}
        usesExactProjectFileTimestamps={false}
        onFileClick={vi.fn()}
        onFileContextMenu={vi.fn()}
        onFileOpen={vi.fn()}
        onFileSelect={vi.fn()}
        onLoadMoreResources={async () => undefined}
        onOpenFileActions={vi.fn()}
        onQueryChange={vi.fn()}
        onSortChange={vi.fn()}
        onToggleNewResourceMenu={vi.fn()}
      />
    </I18nProvider>
  );
}
