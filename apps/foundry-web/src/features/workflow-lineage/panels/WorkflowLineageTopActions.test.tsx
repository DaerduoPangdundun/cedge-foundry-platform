// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageTopActions } from "./WorkflowLineageTopActions";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    icon: _icon,
    intent: _intent,
    loading: _loading,
    minimal: _minimal,
    outlined: _outlined,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    outlined?: boolean;
    small?: boolean;
  }) => <button type="button" {...props}>{children}</button>,
  ButtonGroup: ({ children, ...props }: { children?: ReactNode; className?: string }) => (
    <div {...props}>{children}</div>
  )
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageTopActions", () => {
  const i18n = createI18n("en-US");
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

  it("keeps official history controls and Save graph in the top action row", () => {
    const onRedo = vi.fn();
    const onSaveGraph = vi.fn();
    const onUndo = vi.fn();

    act(() => root.render(
      <WorkflowLineageTopActions
        branchLabel="global branch"
        canRedo
        canUndo
        graphSaving={false}
        i18n={i18n}
        nodePositions={{}}
        selectedNode={null}
        onCenterSelectedNode={() => undefined}
        onFocusBranchResources={() => undefined}
        onOpenReview={() => undefined}
        onRedo={onRedo}
        onResetSelectedNodePosition={() => undefined}
        onSaveGraph={onSaveGraph}
        onUndo={onUndo}
      />
    ));

    const undo = buttonByLabel(i18n.t("workflowLineage.graphActions.undo"));
    const redo = buttonByLabel(i18n.t("workflowLineage.graphActions.redo"));
    const save = buttonByText(i18n.t("workflowLineage.graphActions.save"));

    expect(container.querySelector(".workflow-lineage-context-actions")?.children).toHaveLength(2);
    expect(buttonByText(i18n.t("workflowLineage.reviewNeeded")).classList.contains("workflow-lineage-review-toggle")).toBe(true);
    expect(undo.closest(".workflow-lineage-history-actions")).not.toBeNull();
    expect(redo.closest(".workflow-lineage-history-actions")).not.toBeNull();
    expect(save.classList.contains("workflow-lineage-save-graph-button")).toBe(true);
    expect(Array.from(container.querySelectorAll("button")).indexOf(save))
      .toBeGreaterThan(Array.from(container.querySelectorAll("button")).indexOf(redo));

    act(() => {
      undo.click();
      redo.click();
      save.click();
    });
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).toHaveBeenCalledOnce();
    expect(onSaveGraph).toHaveBeenCalledOnce();
  });

  it("progressively compacts shell utilities and secondary graph actions", () => {
    const shellStyles = readFileSync(resolve(
      process.cwd(),
      "apps/foundry-web/src/features/workflow-lineage/official/WorkflowLineageOfficialShell.css"
    ), "utf8");
    const topBarStyles = readFileSync(
      resolve(process.cwd(), "apps/foundry-web/src/styles/layout/ProductTopBar.css"),
      "utf8"
    );
    const responsiveStyles = readFileSync(
      resolve(process.cwd(), "apps/foundry-web/src/features/workflow-lineage/official/WorkflowLineageOfficialResponsive.css"),
      "utf8"
    );

    expect(topBarStyles).toContain("minmax(0, max-content)");
    expect(shellStyles).toContain(".product-top-bar:has(.workflow-lineage-actions) .product-top-bar__search");
    expect(shellStyles).toContain(".app-shell.workflow-lineage-shell-mode .workflow-lineage-actions");
    expect(shellStyles).toContain(".workflow-lineage-branch-toggle .bp6-button-text");
    expect(shellStyles).toContain(".workflow-lineage-save-graph-button .bp6-button-text");
    expect(shellStyles).toContain(".product-top-bar:has(.workflow-lineage-actions) .product-top-bar__context-actions");
    expect(shellStyles).toContain("flex: 0 0 max-content");
    expect(shellStyles).toContain(".product-top-bar:has(.workflow-lineage-actions) {");
    expect(shellStyles).toContain(".product-top-bar:has(.workflow-lineage-actions) .product-top-bar__context-home .product-top-bar__brand-wordmark");
    expect(responsiveStyles).toContain("--workflow-lineage-right-inset: 0px");
  });

  function buttonByLabel(label: string): HTMLButtonElement {
    const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!button) throw new Error(`button not found: ${label}`);
    return button;
  }

  function buttonByText(text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === text);
    if (!button) throw new Error(`button not found: ${text}`);
    return button;
  }
});
