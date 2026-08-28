// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PipelineNodeFolder } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { PipelineFileTreePanel } from "./PipelineFileTreePanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Alert: ({
    children,
    confirmButtonText,
    isOpen,
    onConfirm
  }: {
    children?: ReactNode;
    confirmButtonText?: ReactNode;
    isOpen?: boolean;
    onConfirm?: () => void;
  }) => isOpen
    ? createElement("div", { role: "alertdialog" }, children, createElement(
        "button",
        { onClick: onConfirm, type: "button" },
        confirmButtonText
      ))
    : null,
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    onClick,
    text,
    title
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
  }) => createElement(
    "button",
    { "aria-label": ariaLabel, disabled, onClick, title, type: "button" },
    children ?? text
  ),
  HTMLSelect: ({
    children,
    onChange,
    value
  }: {
    children?: ReactNode;
    onChange?: (event: { currentTarget: HTMLSelectElement }) => void;
    value?: string;
  }) => createElement("select", { onChange, value }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({
    onChange,
    placeholder,
    value
  }: {
    onChange?: (event: { currentTarget: HTMLInputElement }) => void;
    placeholder?: string;
    value?: string;
  }) => createElement("input", { onInput: onChange, placeholder, value }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

describe("PipelineFileTreePanel", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it("creates folders and moves nodes through the first-level panel", () => {
    const onFoldersChange = vi.fn();
    renderPanel({ onFoldersChange });

    const newFolderButton = [...container!.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("New folder"));
    act(() => newFolderButton?.click());
    const input = container!.querySelector('input[placeholder="Folder name"]') as HTMLInputElement;
    act(() => {
      input.value = "Inputs";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const createButton = [...container!.querySelectorAll("button")]
      .find((button) => button.textContent === "Create");
    act(() => createButton?.click());

    expect(onFoldersChange).toHaveBeenCalledWith([
      expect.objectContaining({ name: "Inputs", nodeIds: [] })
    ]);
  });

  it("confirms and deletes contained nodes before removing the folder tree", () => {
    const onDeleteNodes = vi.fn(() => true);
    const onFoldersChange = vi.fn();
    renderPanel({
      folders: [
        { id: "root", name: "Inputs", nodeIds: ["source"] },
        { id: "child", name: "Nested", parentId: "root", nodeIds: [] }
      ],
      onCanDeleteNode: () => true,
      onDeleteNodes,
      onFoldersChange
    });

    const deleteButton = container!.querySelector('button[aria-label="Delete"]') as HTMLButtonElement;
    act(() => deleteButton.click());
    expect(container!.querySelector('[role="alertdialog"]')?.textContent).toContain("Inputs");

    const confirmButton = [...container!.querySelectorAll("button")]
      .find((button) => button.textContent === "Delete folder");
    act(() => confirmButton?.click());

    expect(onDeleteNodes).toHaveBeenCalledWith(["source"]);
    expect(onFoldersChange).toHaveBeenCalledWith([]);
  });

  function renderPanel({
    folders = [],
    onCanDeleteNode = () => false,
    onDeleteNodes = () => false,
    onFoldersChange
  }: {
    folders?: PipelineNodeFolder[];
    onCanDeleteNode?: (node: PipelineNode) => boolean;
    onDeleteNodes?: (nodeIds: string[]) => boolean;
    onFoldersChange: (folders: PipelineNodeFolder[]) => void;
  }) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <PipelineFileTreePanel
          folders={folders}
          i18n={testI18n()}
          nodes={[node("source")]}
          onBack={vi.fn()}
          onCanDeleteNode={onCanDeleteNode}
          onCenterNode={vi.fn()}
          onDeleteNodes={onDeleteNodes}
          onFoldersChange={onFoldersChange}
        />
      );
    });
  }
});

function node(id: string): PipelineNode {
  return {
    id,
    kind: "source",
    label: "Source",
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    payload: {} as PipelineNode["payload"],
    provenance: { confidence: "declared", sourceContract: "test" }
  };
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "pipeline.fileTree.title": "Pipeline file tree",
    "pipeline.fileTree.description": "Organize nodes",
    "pipeline.fileTree.newFolder": "New folder",
    "pipeline.fileTree.folderName": "Folder name",
    "pipeline.fileTree.root": "Unfiled nodes",
    "pipeline.fileTree.create": "Create",
    "pipeline.fileTree.deleteConfirmation": "Delete {folder} and {count} nodes?",
    "pipeline.fileTree.deleteFolderAndNodes": "Delete folder and nodes",
    "pipeline.fileTree.confirmDelete": "Delete folder",
    "common.delete": "Delete",
    "common.cancel": "Cancel"
  };
  return {
    locale: "en-US",
    number: (value: number) => String(value),
    t: (key: string, params?: Record<string, string | number>) => Object.entries(params ?? {}).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      labels[key] ?? key
    )
  } as I18nApi;
}
