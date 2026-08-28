// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  act,
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { WorkflowLineageWorkshopPanel } from "./WorkflowLineageWorkshopPanel";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    alignText: _alignText,
    children,
    fill: _fill,
    icon: _icon,
    rightIcon: _rightIcon,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    alignText?: string;
    fill?: boolean;
    icon?: string;
    rightIcon?: string;
    text?: ReactNode;
  }) => <button type="button" {...props}>{text ?? children}</button>,
  HTMLSelect: ({
    children,
    minimal: _minimal,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { minimal?: boolean }) => <select {...props}>{children}</select>,
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
  Tag: ({ children, minimal: _minimal }: { children?: ReactNode; minimal?: boolean }) => <span>{children}</span>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageWorkshopPanel", () => {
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

  it("uses real Workshop bindings to highlight backing graph nodes and switch applications", async () => {
    const onApplicationSelect = vi.fn();
    const onGraphNodesSelect = vi.fn();
    const firstWorkshop = workshopNode("workshop-one", "Operations", {
      actionTypeId: "review-order",
      variableId: "orders"
    });
    const secondWorkshop = workshopNode("workshop-two", "Exceptions");
    const objectNode = graphNode("object-type:Order", "ontology", "Order", { id: "Order" });
    const actionNode = graphNode("action-review-order", "action", "Review order", { id: "review-order" });

    await act(async () => {
      root.render(
        <WorkflowLineageWorkshopPanel
          graphNodes={[firstWorkshop, secondWorkshop, objectNode, actionNode]}
          i18n={createI18n("en-US")}
          selectedNode={firstWorkshop}
          selectedNodeIds={["object-type:Order"]}
          workshopNodes={[firstWorkshop, secondWorkshop]}
          onApplicationSelect={onApplicationSelect}
          onGraphNodesSelect={onGraphNodesSelect}
        />
      );
    });

    const componentButton = button("Inline Action Form or Table");
    expect(componentButton.disabled).toBe(false);
    expect(componentButton.getAttribute("aria-pressed")).toBe("true");
    expect(componentButton.className).toContain("is-selected");
    await act(async () => componentButton.click());
    expect(onGraphNodesSelect).toHaveBeenCalledWith(["object-type:Order", "action-review-order"]);

    const select = container.querySelector("select");
    if (!select) throw new Error("application selector not found");
    await act(async () => {
      select.value = "workshop-two";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onApplicationSelect).toHaveBeenCalledWith(secondWorkshop);
  });

  it("uses the official split-panel layout and only stacks on narrow screens", () => {
    const stylesheet = readFileSync(resolve(
      process.cwd(),
      "apps/foundry-web/src/features/workflow-lineage/graph/WorkflowLineageGraph.css"
    ), "utf8");
    const officialGraphStylesheet = readFileSync(
      resolve(process.cwd(), "apps/foundry-web/src/features/workflow-lineage/official/WorkflowLineageToolbar.css"),
      "utf8"
    );

    expect(stylesheet).toContain(".workflow-lineage-graph-pane.workshop-open");
    expect(stylesheet).toContain("grid-template-columns: minmax(0, 1fr) clamp(360px, 38vw, 620px);");
    expect(stylesheet).toContain("@media (max-width: 900px)");
    expect(stylesheet).toContain("grid-template-rows: 48px minmax(260px, 1fr) minmax(240px, 42vh);");
    expect(officialGraphStylesheet).toContain(
      ".workflow-lineage-official .workflow-lineage-graph-pane.workshop-open > .workflow-lineage-graph-toolbar"
    );
    expect(officialGraphStylesheet).toContain(
      "calc(100% - clamp(360px, 38vw, 620px) - var(--workflow-lineage-right-inset, 56px) - 388px)"
    );
  });

  function button(text: string): HTMLButtonElement {
    const result = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === text);
    if (!result) throw new Error(`button not found: ${text}`);
    return result;
  }
});

function workshopNode(
  id: string,
  label: string,
  widgetBinding: { actionTypeId?: string; variableId?: string } = {}
): WorkflowLineageNode {
  const variableId = widgetBinding.variableId;
  const hasWidget = Boolean(widgetBinding.actionTypeId || variableId);
  return graphNode(id, "workshop", label, {
    draftId: id,
    purpose: `${label} purpose`,
    payload: {
      schemaVersion: 1,
      id,
      name: label,
      description: `${label} purpose`,
      variables: variableId ? [{
        id: variableId,
        name: "Orders",
        type: { kind: "object_set", objectTypeIds: ["Order"] },
        definition: { kind: "ontology_object_set", objectTypeIds: ["Order"] }
      }] : [],
      widgets: hasWidget ? [{
        id: "action-form",
        kind: "actionForm",
        name: "Inline Action Form or Table",
        inputs: variableId ? { objects: { variableId } } : {},
        outputs: {},
        configuration: widgetBinding.actionTypeId ? { actionTypeId: widgetBinding.actionTypeId } : {}
      }] : [],
      layout: {
        pages: [{
          id: "main",
          title: "Main",
          root: {
            id: "main:root",
            kind: "container",
            direction: "columns",
            children: hasWidget ? [{ id: "action-form:slot", kind: "widget", widgetId: "action-form" }] : []
          }
        }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true }
      }
    }
  });
}

function graphNode(
  id: string,
  kind: WorkflowLineageNode["kind"],
  label: string,
  payload: unknown
): WorkflowLineageNode {
  return {
    id,
    kind,
    label,
    subtitle: kind,
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    payload,
    provenance: {
      sourceContract: "test",
      confidence: "declared",
      diagnostics: []
    }
  };
}
