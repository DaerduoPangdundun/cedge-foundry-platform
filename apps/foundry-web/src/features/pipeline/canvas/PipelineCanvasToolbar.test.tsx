// @vitest-environment happy-dom
import { createElement, useState, type KeyboardEvent, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type {
  PipelineActionId,
  PipelineColorGroupDefinition,
  PipelineNode,
  PipelineNodeViewState
} from "../core/pipelineTypes";
import { PipelineCanvasToolbar } from "./PipelineCanvasToolbar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Alert: ({
    cancelButtonText,
    children,
    confirmButtonText,
    isOpen,
    onCancel,
    onConfirm
  }: {
    cancelButtonText?: string;
    children?: ReactNode;
    confirmButtonText?: string;
    isOpen?: boolean;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) => isOpen
    ? createElement("div", { role: "alertdialog" },
      children,
      createElement("button", { onClick: onCancel, type: "button" }, cancelButtonText),
      createElement("button", { onClick: onConfirm, type: "button" }, confirmButtonText))
    : null,
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    onClick,
    title,
    type = "button"
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    title?: string;
    type?: "button";
  }) => createElement("button", { "aria-label": ariaLabel, disabled, onClick, title, type }, children),
  Dialog: ({
    children,
    isOpen,
    title
  }: {
    children?: ReactNode;
    isOpen?: boolean;
    title?: ReactNode;
  }) => isOpen
    ? createElement("div", { role: "dialog" }, createElement("h2", null, title), children)
    : null,
  DialogBody: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  DialogFooter: ({ actions }: { actions?: ReactNode }) => createElement("footer", null, actions),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
    createElement("label", null, label, children),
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
    className,
    inputRef,
    onChange,
    onKeyDown,
    placeholder,
    value
  }: {
    className?: string;
    inputRef?: (element: HTMLInputElement | null) => void | { current: HTMLInputElement | null };
    onChange?: (event: { currentTarget: HTMLInputElement }) => void;
    onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
    placeholder?: string;
    value?: string;
  }) => createElement("div", { className }, createElement("input", {
    onChange,
    onKeyDown,
    placeholder,
    ref: inputRef,
    value
  })),
  Menu: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  MenuItem: ({
    children,
    disabled,
    onClick,
    text
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
  }) => createElement(
    "div",
    null,
    createElement("button", { disabled, onClick, type: "button" }, text),
    children
  ),
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => createElement("div", null, children, content),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  Tooltip: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

describe("PipelineCanvasToolbar", () => {
  it("focuses the canvas search input when opened from the toolbar", () => {
    renderToolbar();

    act(() => {
      buttonByLabel("Search pipeline...").click();
    });

    const input = inputByPlaceholder("Search pipeline...");
    expect(document.activeElement).toBe(input);
  });

  it("clears and closes canvas search with Escape", () => {
    renderToolbar({ initialQuery: "CAD", initiallyOpen: true });

    act(() => {
      inputByPlaceholder("Search pipeline...").dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Escape"
      }));
    });

    expect(container?.querySelector("input[placeholder='Search pipeline...']")).toBeNull();
  });

  it("routes the parameters toolbar button through tool actions", () => {
    const onToolAction = vi.fn();
    renderToolbar({ onToolAction });

    act(() => {
      buttonByText("Parameters").click();
    });

    expect(onToolAction).toHaveBeenCalledWith("parameters");
  });

  it("opens Data Connection without replacing the current pipeline history entry", () => {
    window.history.replaceState(null, "", "/foundry/?section=pipeline&projectId=p1&resourceId=r1&resourceType=data-pipeline&resourceName=Orders");
    const pushState = vi.spyOn(window.history, "pushState");
    const onImportDataToFoundry = vi.fn();
    renderToolbar({ onImportDataToFoundry });

    act(() => {
      linkByText("Import to Foundry").click();
    });

    expect(onImportDataToFoundry).toHaveBeenCalledTimes(1);
    expect(pushState).toHaveBeenCalledWith(
      { foundryProjectId: "p1" },
      "",
      "/foundry/?section=dataConnection"
    );
    pushState.mockRestore();
  });

  it("shows the top-bar plus action for a selected transform-board sequence", () => {
    const onCreateCustomTransformFromSelection = vi.fn();
    renderToolbar({
      onCreateCustomTransformFromSelection,
      selectedTransformBoardCount: 2
    });

    act(() => {
      buttonByLabel("Create custom transform").click();
    });

    expect(onCreateCustomTransformFromSelection).toHaveBeenCalledTimes(1);
    expect(container?.textContent).toContain("2 boards selected");
  });

  it("creates a named color group through the legend", () => {
    const onColorGroupChange = vi.fn();
    renderToolbar({ onColorGroupChange });

    act(() => {
      buttonByText("Add color").click();
    });
    const dialog = container?.querySelector("[role='dialog']");
    expect(dialog).toBeInstanceOf(HTMLDivElement);
    const nameInput = dialog?.querySelector("input");
    expect(nameInput).toBeInstanceOf(HTMLInputElement);
    act(() => {
      changeInputValue(nameInput as HTMLInputElement, "Reviewed outputs");
    });
    act(() => {
      buttonByText("Save").click();
    });

    expect(onColorGroupChange).toHaveBeenCalledWith(null, {
      color: "blue",
      name: "Reviewed outputs"
    });
  });

  it("selects every node in a named color group", () => {
    const onSelectColorGroupNodes = vi.fn();
    renderToolbar({
      colorGroups: [{ color: "blue", name: "Reviewed outputs" }],
      nodes: [pipelineNode("node-1"), pipelineNode("node-2")],
      nodeViewStates: {
        "node-1": { color: "blue" },
        "node-2": { color: "blue" }
      },
      onSelectColorGroupNodes
    });

    act(() => {
      buttonByText("Reviewed outputs (2)").click();
    });

    expect(onSelectColorGroupNodes).toHaveBeenCalledWith(["node-1", "node-2"]);
  });

  it("renames, recolors, and deletes an existing color group", () => {
    const onColorGroupChange = vi.fn();
    renderToolbar({
      colorGroups: [{ color: "blue", name: "Reviewed outputs" }],
      onColorGroupChange
    });

    act(() => {
      buttonByText("Edit color").click();
    });
    const dialog = container?.querySelector("[role='dialog']");
    const nameInput = dialog?.querySelector("input");
    const colorSelect = dialog?.querySelector("select");
    expect(nameInput).toBeInstanceOf(HTMLInputElement);
    expect(colorSelect).toBeInstanceOf(HTMLSelectElement);
    act(() => {
      changeInputValue(nameInput as HTMLInputElement, "Ready to deploy");
      (colorSelect as HTMLSelectElement).value = "green";
      colorSelect?.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => {
      buttonByText("Save").click();
    });
    expect(onColorGroupChange).toHaveBeenLastCalledWith("blue", {
      color: "green",
      name: "Ready to deploy"
    });

    act(() => {
      buttonByText("Edit color").click();
    });
    act(() => {
      buttonByText("Delete color").click();
    });
    expect(container?.querySelector("[role='alertdialog']")).toBeInstanceOf(HTMLDivElement);
    act(() => {
      const deleteButtons = Array.from(container?.querySelectorAll("button") ?? [])
        .filter((button) => button.textContent?.trim() === "Delete color");
      expect(deleteButtons.length).toBe(2);
      deleteButtons[1]?.click();
    });
    expect(onColorGroupChange).toHaveBeenLastCalledWith("blue", null);
  });
});

function renderToolbar({
  initialQuery = "",
  initiallyOpen = false,
  colorGroups = [],
  nodes = [],
  nodeViewStates = {},
  onCreateCustomTransformFromSelection = vi.fn(),
  onColorGroupChange = vi.fn(),
  onImportDataToFoundry = vi.fn(),
  onSelectColorGroupNodes = vi.fn(),
  onToolAction = vi.fn(),
  selectedTransformBoardCount = 0
}: {
  initialQuery?: string;
  initiallyOpen?: boolean;
  colorGroups?: PipelineColorGroupDefinition[];
  nodes?: PipelineNode[];
  nodeViewStates?: Record<string, PipelineNodeViewState>;
  onCreateCustomTransformFromSelection?: () => void;
  onColorGroupChange?: (
    previousColor: PipelineColorGroupDefinition["color"] | null,
    nextGroup: PipelineColorGroupDefinition | null
  ) => void;
  onImportDataToFoundry?: () => void;
  onSelectColorGroupNodes?: (nodeIds: string[]) => void;
  onToolAction?: (actionId: PipelineActionId) => void;
  selectedTransformBoardCount?: number;
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  function ToolbarHarness() {
    const [canvasSearchOpen, setCanvasSearchOpen] = useState(initiallyOpen);
    const [localQuery, setLocalQuery] = useState(initialQuery);
    return (
      <PipelineCanvasToolbar
        canvasSearchOpen={canvasSearchOpen}
        colorGroups={colorGroups}
        i18n={testI18n()}
        localQuery={localQuery}
        nodes={nodes}
        nodeViewStates={nodeViewStates}
        onCreateCustomTransformFromSelection={onCreateCustomTransformFromSelection}
        onColorGroupChange={onColorGroupChange}
        onImportDataToFoundry={onImportDataToFoundry}
        onLocalQueryChange={setLocalQuery}
        onToggleCanvasSearch={() => setCanvasSearchOpen((current) => !current)}
        onToolAction={onToolAction}
        onUploadFromComputer={vi.fn()}
        onSelectColorGroupNodes={onSelectColorGroupNodes}
        selectedTransformBoardCount={selectedTransformBoardCount}
      />
    );
  }

  act(() => {
    root?.render(<ToolbarHarness />);
  });
}

function buttonByLabel(label: string): HTMLButtonElement {
  const button = container?.querySelector(`button[aria-label='${label}']`);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function buttonByText(text: string): HTMLButtonElement {
  const buttons = Array.from(container?.querySelectorAll("button") ?? []);
  const button = buttons.find((candidate) => candidate.textContent?.trim() === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function linkByText(text: string): HTMLAnchorElement {
  const links = Array.from(container?.querySelectorAll("a") ?? []);
  const link = links.find((candidate) => candidate.textContent?.trim() === text);
  expect(link).toBeInstanceOf(HTMLAnchorElement);
  return link as HTMLAnchorElement;
}

function inputByPlaceholder(placeholder: string): HTMLInputElement {
  const input = container?.querySelector(`input[placeholder='${placeholder}']`);
  expect(input).toBeInstanceOf(HTMLInputElement);
  return input as HTMLInputElement;
}

function changeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function pipelineNode(id: string): PipelineNode {
  return {
    id,
    kind: "source",
    label: id,
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    payload: {} as PipelineNode["payload"],
    provenance: {
      sourceContract: "test",
      confidence: "declared"
    }
  };
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "common.cancel": "Cancel",
    "common.clearSearch": "Clear search",
    "common.save": "Save",
    "pipeline.action.explain": "Explain",
    "pipeline.action.join": "Join",
    "pipeline.action.transform": "Transform",
    "pipeline.action.union": "Union",
    "pipeline.customFunctions.createFromSelection": "Create custom transform",
    "pipeline.customFunctions.selectedBoards": "2 boards selected",
    "pipeline.legend": "Legend",
    "pipeline.legend.addColor": "Add color",
    "pipeline.legend.collapseColor": "Collapse color",
    "pipeline.legend.color.blue": "Blue",
    "pipeline.legend.color.gray": "Gray",
    "pipeline.legend.color.green": "Green",
    "pipeline.legend.color.orange": "Orange",
    "pipeline.legend.color.purple": "Purple",
    "pipeline.legend.deleteColor": "Delete color",
    "pipeline.legend.deleteColorConfirm": "Delete this color?",
    "pipeline.legend.editColor": "Edit color",
    "pipeline.legend.expandColor": "Expand color",
    "pipeline.legend.groupColor": "Color",
    "pipeline.legend.groupName": "Name",
    "pipeline.legend.hideColor": "Hide color",
    "pipeline.legend.hideOtherColors": "Hide other colors",
    "pipeline.legend.showColor": "Show color",
    "pipeline.legend.showHiddenNodes": "Show hidden nodes",
    "pipeline.searchPlaceholder": "Search pipeline...",
    "pipeline.tool.addData": "Add data",
    "pipeline.tool.parameters": "Parameters",
    "pipeline.tools": "Tools",
    "pipeline.welcome.foundryData.title": "Foundry data",
    "pipeline.welcome.importToFoundry.title": "Import to Foundry",
    "pipeline.welcome.uploadLocal.title": "Upload local",
    "pipeline.transform.action.generate": "Generate",
    "pipeline.transform.action.trainedModel": "Apply model",
    "pipeline.transform.action.useLlm": "Use LLM",
    "pipeline.transform.split": "Split"
  };
  return {
    locale: "en-US",
    bool: (value?: boolean) => String(Boolean(value)),
    number: (value: number) => String(value),
    status: (value?: string | boolean) => String(value ?? ""),
    t: (key: string) => labels[key] ?? key
  };
}
