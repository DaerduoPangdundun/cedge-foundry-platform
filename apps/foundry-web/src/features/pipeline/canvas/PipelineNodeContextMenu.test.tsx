// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { PipelineColorGroupDefinition, PipelineNode, PipelineSamplingStrategy } from "../core/pipelineTypes";
import { contextMenuStyleForViewport, PipelineNodeContextMenu } from "./PipelineNodeContextMenu";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    disabled,
    onClick
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
  }) => createElement("button", { disabled, onClick, type: "button" }, children),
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
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon })
  ,
  InputGroup: ({
    onChange,
    value
  }: {
    onChange?: (event: { currentTarget: HTMLInputElement }) => void;
    value?: string;
  }) => createElement("input", { onChange, value })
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

describe("PipelineNodeContextMenu", () => {
  it("opens action submenus by click and invokes child actions", () => {
    const onTransform = vi.fn();
    renderMenu({ onTransform });

    const actionsButton = buttonByText("Actions");
    expect(actionsButton.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      actionsButton.click();
    });

    expect(actionsButton.getAttribute("aria-expanded")).toBe("true");
    expect(actionsButton.closest(".pipeline-node-context-menu__item")?.classList.contains("open")).toBe(true);

    act(() => {
      buttonByText("Transform").click();
    });

    expect(onTransform).toHaveBeenCalledTimes(1);
  });

  it("keeps read mode parent clicks as submenu expansion only", () => {
    const onSetReadMode = vi.fn();
    renderMenu({ onSetReadMode });

    const readModeButton = buttonByText("Read mode");
    expect(readModeButton.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      readModeButton.click();
    });

    expect(readModeButton.getAttribute("aria-expanded")).toBe("true");
    expect(readModeButton.closest(".pipeline-node-context-menu__item")?.classList.contains("open")).toBe(true);
    expect(onSetReadMode).not.toHaveBeenCalled();

    act(() => {
      buttonByText("Incremental").click();
    });

    expect(onSetReadMode).toHaveBeenCalledWith("incremental");
  });

  it("keeps sampling parent clicks as submenu expansion only", () => {
    const onSetSamplingStrategy = vi.fn();
    renderMenu({ onSetSamplingStrategy });

    const samplingButton = buttonByText("Sampling strategy");
    expect(samplingButton.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      samplingButton.click();
    });

    expect(samplingButton.getAttribute("aria-expanded")).toBe("true");
    expect(samplingButton.closest(".pipeline-node-context-menu__item")?.classList.contains("open")).toBe(true);
    expect(onSetSamplingStrategy).not.toHaveBeenCalled();

    act(() => {
      buttonByText("First rows").click();
    });

    expect(onSetSamplingStrategy).toHaveBeenCalledWith("firstRows");
  });

  it("exposes the official hide-selected and hide-other submenu", () => {
    const onHideSelectedNodes = vi.fn();
    renderMenu({ onHideSelectedNodes, onToggleNodeHidden: undefined });

    expect(buttonByText("Hide nodes").getAttribute("aria-haspopup")).toBe("menu");

    act(() => {
      buttonByText("Hide nodes").click();
    });

    act(() => {
      buttonByText("Hide selected nodes").click();
    });

    expect(onHideSelectedNodes).toHaveBeenCalledTimes(1);
  });

  it("creates a named color group from the official node color submenu", () => {
    const onCreateColorGroup = vi.fn();
    renderMenu({ onCreateColorGroup });

    act(() => {
      buttonByText("Node color").click();
    });
    act(() => {
      buttonByText("New color").click();
    });
    const dialog = container?.querySelector("[role='dialog']");
    const nameInput = dialog?.querySelector("input");
    expect(nameInput).toBeInstanceOf(HTMLInputElement);
    act(() => {
      changeInputValue(nameInput as HTMLInputElement, "Selected inputs");
    });
    act(() => {
      buttonByText("Save").click();
    });

    expect(onCreateColorGroup).toHaveBeenCalledWith({
      color: "blue",
      name: "Selected inputs"
    });
  });

  it("keeps context menus inside the available viewport", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 300 });

    expect(contextMenuStyleForViewport(500, 500)).toEqual({
      left: "88px",
      maxHeight: "276px",
      top: "12px"
    });
  });
});

function renderMenu({
  colorGroups = [],
  onCreateColorGroup = vi.fn(),
  onSetReadMode = vi.fn(),
  onSetSamplingStrategy = vi.fn(),
  onHideSelectedNodes,
  onToggleNodeHidden = vi.fn(),
  onTransform = vi.fn()
}: {
  colorGroups?: PipelineColorGroupDefinition[];
  onCreateColorGroup?: (group: { color: "blue" | "green" | "orange" | "purple" | "gray"; name: string }) => void;
  onSetReadMode?: (mode: "snapshot" | "incremental") => void;
  onSetSamplingStrategy?: (strategy: PipelineSamplingStrategy) => void;
  onHideSelectedNodes?: () => void;
  onToggleNodeHidden?: () => void;
  onTransform?: () => void;
}) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 720 });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <PipelineNodeContextMenu
        i18n={testI18n()}
        colorGroups={colorGroups}
        node={syncNode()}
        nodeViewState={{}}
        samplingStrategy="none"
        syncReadMode="snapshot"
        x={100}
        y={100}
        onClose={vi.fn()}
        onCopyRid={vi.fn()}
        onCreateColorGroup={onCreateColorGroup}
        onJoin={vi.fn()}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onRename={vi.fn()}
        onSetNodeColor={vi.fn()}
        onSetReadMode={onSetReadMode}
        onSetSamplingStrategy={onSetSamplingStrategy}
        onHideSelectedNodes={onHideSelectedNodes}
        onToggleNodeHidden={onToggleNodeHidden}
        onTransform={onTransform}
      />
    );
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function changeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function syncNode(): PipelineNode {
  return {
    id: "sync:sync-parts",
    kind: "sync",
    label: "Windchill parts and BOM",
    syncId: "sync-parts"
  } as PipelineNode;
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "common.cancel": "Cancel",
    "common.save": "Save",
    "pipeline.action.join": "Join",
    "pipeline.action.transform": "Transform",
    "pipeline.action.union": "Union",
    "pipeline.context.actions": "Actions",
    "pipeline.context.assignJobGroup": "Assign job group",
    "pipeline.context.collapseColors": "Collapse colors",
    "pipeline.context.colorNodes": "Node color",
    "pipeline.context.copy": "Copy",
    "pipeline.context.copyRid": "Copy RID",
    "pipeline.context.duplicate": "Duplicate",
    "pipeline.context.expandColors": "Expand colors",
    "pipeline.context.hideNodes": "Hide nodes",
    "pipeline.context.hideSelectedNodes": "Hide selected nodes",
    "pipeline.context.hideOtherNodes": "Hide other nodes",
    "pipeline.context.showNode": "Show node",
    "pipeline.context.menu": "Pipeline node context menu",
    "pipeline.context.newColor": "New color",
    "pipeline.context.open": "Open",
    "pipeline.context.packaging": "Packaging",
    "pipeline.context.paste": "Paste",
    "pipeline.context.readMode": "Read mode",
    "pipeline.context.readMode.incremental": "Incremental",
    "pipeline.context.readMode.snapshot": "Snapshot",
    "pipeline.context.removeNode": "Remove node",
    "pipeline.context.rename": "Rename",
    "pipeline.context.sampling": "Sampling strategy",
    "pipeline.context.sampling.firstRows": "First rows",
    "pipeline.context.sampling.profiledRows": "Profiled rows",
    "pipeline.preview.noInputSampling": "No input sampling"
    ,
    "pipeline.legend.addColor": "Add color",
    "pipeline.legend.color.blue": "Blue",
    "pipeline.legend.color.gray": "Gray",
    "pipeline.legend.color.green": "Green",
    "pipeline.legend.color.orange": "Orange",
    "pipeline.legend.color.purple": "Purple",
    "pipeline.legend.groupColor": "Color",
    "pipeline.legend.groupName": "Name"
  };
  return {
    locale: "en-US",
    t: (key: string) => labels[key] ?? key
  } as I18nApi;
}
