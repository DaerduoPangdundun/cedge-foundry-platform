// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowLineagePresentationFrame, WorkflowLineageTextNode } from "#shared/workflow-lineage";
import { createI18n } from "../../../../i18n";
import {
  WorkflowLineagePresentationTool,
  WorkflowLineageTextNodeCard,
  WorkflowLineageTextNodeContextMenu
} from "./WorkflowLineageTextPresentation";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    alignText: _alignText,
    active: _active,
    children,
    fill: _fill,
    icon: _icon,
    intent: _intent,
    minimal: _minimal,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    alignText?: string;
    active?: boolean;
    fill?: boolean;
    icon?: ReactNode;
    intent?: string;
    minimal?: boolean;
    rightIcon?: ReactNode;
    small?: boolean;
    text?: ReactNode;
  }) => <button type="button" {...props}>{children ?? text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: () => <span />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement> & { leftIcon?: string }) => {
    const { leftIcon: _leftIcon, ...inputProps } = props;
    return <input {...inputProps} />;
  },
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageTextNodeContextMenu", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("uses the same existing and new color-group actions as regular nodes", () => {
    const i18n = createI18n("en-US");
    const onAssignColorGroup = vi.fn();
    const onCreateColorGroup = vi.fn();
    const onClearColor = vi.fn();

    act(() => root.render(
      <WorkflowLineageTextNodeContextMenu
        customColorGroups={[{
          id: "group-one",
          name: "Operational risk",
          color: "#c23030",
          nodeIds: []
        }]}
        i18n={i18n}
        left={10}
        nodeId="text-one"
        top={20}
        onAssignColorGroup={onAssignColorGroup}
        onClearColor={onClearColor}
        onCreateColorGroup={onCreateColorGroup}
        onDelete={() => undefined}
        onEdit={() => undefined}
      />
    ));

    act(() => {
      button("Operational risk").click();
      button(i18n.t("workflowLineage.customColor.createWithColor", { color: "#2d72d2" })).click();
      button(i18n.t("workflowLineage.customColor.clear")).click();
    });

    expect(onAssignColorGroup).toHaveBeenCalledWith("text-one", "group-one");
    expect(onCreateColorGroup).toHaveBeenCalledWith("text-one", "#2d72d2");
    expect(onClearColor).toHaveBeenCalledWith("text-one");
  });

  it("renders saved Markdown and starts editing on double click", () => {
    const i18n = createI18n("en-US");
    const onDoubleClick = vi.fn();

    act(() => root.render(
      <WorkflowLineageTextNodeCard
        {...textNodeCardProps(i18n)}
        node={textNode("## Operational note\n- Check **arrival**\n- Review `ETA`")}
        onDoubleClick={onDoubleClick}
      />
    ));

    expect(container.querySelector("h2")?.textContent).toBe("Operational note");
    expect(Array.from(container.querySelectorAll("li")).map((item) => item.textContent))
      .toEqual(["Check arrival", "Review ETA"]);
    expect(container.querySelector("strong")?.textContent).toBe("arrival");
    expect(container.querySelector("code")?.textContent).toBe("ETA");

    act(() => {
      container.querySelector("article")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onDoubleClick).toHaveBeenCalledOnce();
  });

  it("exposes explicit save and keyboard save while editing", () => {
    const i18n = createI18n("en-US");
    const onSave = vi.fn();

    act(() => root.render(
      <WorkflowLineageTextNodeCard
        {...textNodeCardProps(i18n)}
        draft="# Draft"
        editing
        node={textNode("# Existing")}
        onSave={onSave}
      />
    ));

    const textarea = container.querySelector("textarea");
    expect(textarea?.value).toBe("# Draft");
    act(() => {
      textarea?.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        ctrlKey: true,
        key: "Enter"
      }));
      button(i18n.t("common.save")).click();
    });
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("exposes the official bottom-left presentation control and frame navigation", () => {
    const i18n = createI18n("en-US");
    const firstFrame = presentationFrame("frame-one", "Frame (1)");
    const secondFrame = presentationFrame("frame-two", "Frame (2)");
    const onApply = vi.fn();
    const onRenameStart = vi.fn();

    act(() => root.render(
      <WorkflowLineagePresentationTool
        activeFrameId={firstFrame.id}
        busy={false}
        frameNameDraft=""
        frames={[firstFrame, secondFrame]}
        graphSaved
        i18n={i18n}
        renamingFrameId={null}
        onApply={onApply}
        onCreate={() => undefined}
        onDelete={() => undefined}
        onFrameNameDraftChange={() => undefined}
        onRenameCancel={() => undefined}
        onRenameSave={() => undefined}
        onRenameStart={onRenameStart}
      />
    ));

    act(() => button(i18n.t("workflowLineage.presentation.title")).click());
    expect(container.querySelector(".workflow-lineage-presentation-panel")).not.toBeNull();
    expect(container.textContent).toContain("Frame (1)");
    expect(button(i18n.t("workflowLineage.presentation.previous")).disabled).toBe(true);
    expect(button(i18n.t("workflowLineage.presentation.next")).disabled).toBe(false);

    act(() => {
      button(i18n.t("workflowLineage.presentation.next")).click();
      button(i18n.t("workflowLineage.presentation.renameFrame", { name: firstFrame.name })).click();
    });
    expect(onApply).toHaveBeenCalledWith(secondFrame);
    expect(onRenameStart).toHaveBeenCalledWith(firstFrame);
  });

  it("keeps frame creation unavailable until the graph is saved", () => {
    const i18n = createI18n("en-US");
    act(() => root.render(
      <WorkflowLineagePresentationTool
        activeFrameId={null}
        busy={false}
        frameNameDraft=""
        frames={[]}
        graphSaved={false}
        i18n={i18n}
        renamingFrameId={null}
        onApply={() => undefined}
        onCreate={() => undefined}
        onDelete={() => undefined}
        onFrameNameDraftChange={() => undefined}
        onRenameCancel={() => undefined}
        onRenameSave={() => undefined}
        onRenameStart={() => undefined}
      />
    ));

    act(() => button(i18n.t("workflowLineage.presentation.title")).click());
    expect(button(i18n.t("workflowLineage.presentation.saveNewFrame")).disabled).toBe(true);
    expect(container.textContent).toContain(i18n.t("workflowLineage.presentation.saveGraphFirst"));
  });

  it("provides an explicit way to leave the graph-only presentation mode", () => {
    const i18n = createI18n("en-US");
    const onExit = vi.fn();
    act(() => root.render(
      <WorkflowLineagePresentationTool
        activeFrameId={null}
        busy={false}
        frameNameDraft=""
        frames={[]}
        graphSaved
        i18n={i18n}
        presentationMode
        renamingFrameId={null}
        onApply={() => undefined}
        onCreate={() => undefined}
        onDelete={() => undefined}
        onExit={onExit}
        onFrameNameDraftChange={() => undefined}
        onRenameCancel={() => undefined}
        onRenameSave={() => undefined}
        onRenameStart={() => undefined}
      />
    ));

    act(() => button(i18n.t("workflowLineage.presentation.exit")).click());
    expect(onExit).toHaveBeenCalledOnce();
  });

  function button(label: string): HTMLButtonElement {
    const result = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label);
    if (!result) throw new Error(`button not found: ${label}`);
    return result;
  }
});

function textNode(markdown: string): WorkflowLineageTextNode {
  return {
    color: "#ffffff",
    height: 180,
    id: "text-one",
    markdown,
    width: 300,
    x: 20,
    y: 30
  };
}

function presentationFrame(id: string, name: string): WorkflowLineagePresentationFrame {
  return {
    id,
    name,
    colorMode: "nodeType",
    nodePositions: {},
    textNodes: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  };
}

function textNodeCardProps(i18n: ReturnType<typeof createI18n>) {
  return {
    draft: "",
    editing: false,
    i18n,
    node: textNode(""),
    selected: false,
    onCancel: () => undefined,
    onContextMenu: () => undefined,
    onDoubleClick: () => undefined,
    onDragOver: () => undefined,
    onDrop: () => undefined,
    onDraftChange: () => undefined,
    onPointerDown: () => undefined,
    onPointerMove: () => undefined,
    onPointerUp: () => undefined,
    onResizeCommit: () => undefined,
    onSave: () => undefined
  };
}
