// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type ReactNode
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { WorkflowLineageCanvasToolbar } from "./WorkflowLineageCanvasToolbar";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active: _active,
    children,
    icon: _icon,
    rightIcon: _rightIcon,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    rightIcon?: string;
    small?: boolean;
  }) => <button type="button" {...props}>{children}</button>,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuDivider: ({ title }: { title?: ReactNode }) => <h3>{title}</h3>,
  MenuItem: ({
    active: _active,
    children,
    icon: _icon,
    labelElement,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    labelElement?: ReactNode;
    text?: ReactNode;
  }) => <><button type="button" {...props}>{text}{labelElement}</button>{children}</>,
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>
}));

vi.mock("../WorkflowLineageGraphToolbarSettings", () => ({
  WorkflowLineageGraphToolbarSettings: () => <button type="button" aria-label="Settings" />
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageCanvasToolbar", () => {
  const i18n = createI18n("en-US");
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("keeps primary canvas commands wired to explicit callbacks", async () => {
    const onInteractionModeChange = vi.fn();
    const onFitGraph = vi.fn();
    const onSearchToggle = vi.fn();
    await renderToolbar({
      onFitGraph,
      onInteractionModeChange,
      onSearchToggle
    });

    await act(async () => {
      button(i18n.t("workflowLineage.tool.select")).click();
      button(i18n.t("workflowLineage.zoomToFit")).click();
      button(i18n.t("workflowLineage.searchPlaceholder")).click();
    });

    expect(onInteractionModeChange).toHaveBeenCalledWith("select");
    expect(onFitGraph).toHaveBeenCalledOnce();
    expect(onSearchToggle).toHaveBeenCalledOnce();
  });

  it("keeps graph history out of the canvas toolbar and enforces text-node availability", async () => {
    await renderToolbar({
      relationshipEditingEnabled: true
    });

    expect(container.querySelector(`button[aria-label="${i18n.t("workflowLineage.graphActions.undo")}"]`)).toBeNull();
    expect(container.querySelector(`button[aria-label="${i18n.t("workflowLineage.graphActions.redo")}"]`)).toBeNull();
    expect(button(i18n.t("workflowLineage.textNode.add")).disabled).toBe(false);

    await renderToolbar({
      relationshipEditingEnabled: false
    });
    expect(button(i18n.t("workflowLineage.textNode.add")).disabled).toBe(true);
  });

  it("marks icon-and-caret controls for a non-clipping adaptive width", async () => {
    await renderToolbar();

    expect(button(i18n.t("workflowLineage.layoutMode.label", { mode: "Hierarchy" }))
      .classList.contains("workflow-lineage-toolbar-menu-button")).toBe(true);
    expect(button(i18n.t("workflowLineage.dependencyScope.label", { scope: "All dependencies" }))
      .classList.contains("workflow-lineage-toolbar-menu-button")).toBe(true);
    expect(button(i18n.t("workflowLineage.textNode.add"))
      .closest(".workflow-lineage-toolbar-text-action")).not.toBeNull();
    expect(button(i18n.t("workflowLineage.textNode.add")).textContent).toBe("");
    expect(container.querySelector(
      `button[aria-label="${i18n.t("workflowLineage.colorMode.label", { mode: "Node type" })}"]`
    )).toBeNull();

    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.indexOf(button(i18n.t("workflowLineage.textNode.add"))))
      .toBeGreaterThan(buttons.indexOf(button(i18n.t("workflowLineage.searchPlaceholder"))));
  });

  it("shows the official Automation trigger toggle only for authoritative trigger context", async () => {
    const onAutomationTriggersToggle = vi.fn();
    await renderToolbar({ automationTriggerAvailable: false, onAutomationTriggersToggle });
    expect(container.querySelector(".workflow-lineage-automation-trigger-toggle")).toBeNull();

    await renderToolbar({
      automationTriggerAvailable: true,
      automationTriggersVisible: false,
      onAutomationTriggersToggle
    });
    const show = button(i18n.t("workflowLineage.automation.showTriggers"));
    expect(show.classList.contains("workflow-lineage-automation-trigger-toggle")).toBe(true);
    await act(async () => show.click());
    expect(onAutomationTriggersToggle).toHaveBeenCalledOnce();
  });

  async function renderToolbar(
    overrides: Partial<Parameters<typeof WorkflowLineageCanvasToolbar>[0]> = {}
  ) {
    await act(async () => {
      root.render(
        <WorkflowLineageCanvasToolbar
          dependencyScope="all"
          dependencyScopeLabel="All dependencies"
          hasSelection={false}
          i18n={i18n}
          interactionMode="pan"
          layoutMode="hierarchy"
          layoutModeLabel="Hierarchy"
          relationshipEditingEnabled
          searchActive={false}
          selectedTextNodeId={null}
          settings={{
            aipUsageAvailable: false,
            aipUsagePanelOpen: false,
            previewCollapsed: true,
            onAipUsageToggle: () => undefined,
            onFocusBranchResources: () => undefined,
            onOpenHistory: () => undefined,
            onOpenResources: () => undefined,
            onResetLayout: () => undefined,
            onTogglePreview: () => undefined
          }}
          onAddTextNode={() => undefined}
          onDependencyScopeChange={() => undefined}
          onFitGraph={() => undefined}
          onInteractionModeChange={() => undefined}
          onLayoutModeChange={() => undefined}
          onSearchToggle={() => undefined}
          {...overrides}
        />
      );
    });
  }

  function button(label: string): HTMLButtonElement {
    const result = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!result) throw new Error(`button not found: ${label}`);
    return result;
  }

});
