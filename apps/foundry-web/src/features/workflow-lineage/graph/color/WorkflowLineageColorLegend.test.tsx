// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { WorkflowLineageColorLegend } from "./WorkflowLineageColorLegend";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active: _active,
    alignText: _alignText,
    children,
    fill: _fill,
    icon: _icon,
    minimal: _minimal,
    outlined: _outlined,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    alignText?: string;
    fill?: boolean;
    icon?: string;
    minimal?: boolean;
    outlined?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => <button type="button" {...props}>{children ?? text}</button>,
  Icon: ({ icon }: { icon: string }) => <i data-icon={icon} />,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuDivider: ({ title }: { title?: ReactNode }) => <strong>{title}</strong>,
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
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageColorLegend", () => {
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

  it("uses the official color-mode selector as the panel header and renders actual node kinds", () => {
    const onColorModeChange = vi.fn();
    act(() => root.render(
      <WorkflowLineageColorLegend
        actionRuleAvailable
        aipUsageAvailable={false}
        availableMetadataColorModes={new Set()}
        colorMode="nodeType"
        colorModeLabel="Node type"
        i18n={createI18n("en-US")}
        items={[
          { count: 3, icon: "cube", label: "Ontology", value: "ontology" },
          { count: 2, icon: "build", label: "Action", value: "action" }
        ]}
        ontologyStatusAvailable
        onAddCustomColorGroup={() => undefined}
        onColorGroupDragStart={() => undefined}
        onColorModeChange={onColorModeChange}
        onOpenSecurityAnalysis={() => undefined}
      />
    ));

    expect(container.querySelector(".workflow-lineage-color-mode-selector")?.textContent).toBe("Node type");
    expect(container.querySelector(".workflow-lineage-color-legend-body")).not.toBeNull();
    expect(container.querySelector(".workflow-lineage-color-legend-items")?.textContent).toContain("Ontology3");
    expect(container.querySelector(".workflow-lineage-color-legend-items")?.textContent).toContain("Action2");
    expect(container.textContent).not.toContain("Resource (");

    act(() => buttonByText("Custom color").click());
    expect(onColorModeChange).toHaveBeenCalledWith("custom");
  });

  it("offers the official Add action for custom color groups", () => {
    const onAddCustomColorGroup = vi.fn();
    act(() => root.render(
      <WorkflowLineageColorLegend
        actionRuleAvailable={false}
        aipUsageAvailable={false}
        availableMetadataColorModes={new Set()}
        colorMode="custom"
        colorModeLabel="Custom color"
        i18n={createI18n("en-US")}
        items={[]}
        ontologyStatusAvailable={false}
        onAddCustomColorGroup={onAddCustomColorGroup}
        onColorGroupDragStart={() => undefined}
        onColorModeChange={() => undefined}
        onOpenSecurityAnalysis={() => undefined}
      />
    ));

    act(() => buttonByText("Add").click());
    expect(onAddCustomColorGroup).toHaveBeenCalledOnce();
    expect(container.querySelector(".workflow-lineage-color-legend-add")?.parentElement)
      .toBe(container.querySelector(".workflow-lineage-color-legend-body"));
  });

  it("starts collapsed on a small canvas and can be expanded without crowding the graph", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      })
    });

    act(() => root.render(
      <WorkflowLineageColorLegend
        actionRuleAvailable={false}
        aipUsageAvailable={false}
        availableMetadataColorModes={new Set()}
        colorMode="nodeType"
        colorModeLabel="Node type"
        i18n={createI18n("en-US")}
        items={[{ count: 3, icon: "cube", label: "Ontology", value: "ontology" }]}
        ontologyStatusAvailable
        onAddCustomColorGroup={() => undefined}
        onColorGroupDragStart={() => undefined}
        onColorModeChange={() => undefined}
        onOpenSecurityAnalysis={() => undefined}
      />
    ));

    expect(container.querySelector(".workflow-lineage-color-legend-body")).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Expand resources"]')?.click());
    expect(container.querySelector(".workflow-lineage-color-legend-body")).not.toBeNull();

    Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
  });

  it("keeps the legend at the compact official width across responsive layouts", () => {
    const appRoot = basename(process.cwd()) === "foundry-web"
      ? process.cwd()
      : resolve(process.cwd(), "apps/foundry-web");
    const graphStyles = readFileSync(
      resolve(appRoot, "src/features/workflow-lineage/official/WorkflowLineageLegendSecurity.css"),
      "utf8"
    );
    const responsiveStyles = readFileSync(
      resolve(appRoot, "src/features/workflow-lineage/official/WorkflowLineageOfficialResponsive.css"),
      "utf8"
    );

    expect(graphStyles).toContain(
      "width: min(360px, calc(100% - var(--workflow-lineage-right-inset, 56px) - 28px));"
    );
    expect(graphStyles).not.toContain("width: min(500px");
    expect(responsiveStyles).not.toContain("width: min(420px");
    expect(responsiveStyles).toContain("@media (max-width: 720px)");
    expect(responsiveStyles).toContain(".workflow-lineage-official .workflow-lineage-graph-toolbar");
    expect(responsiveStyles).toContain("min-height: 30px;");
    expect(graphStyles).toContain("grid-template-columns: 18px minmax(0, 1fr) auto;");
    expect(graphStyles).toMatch(
      /\.workflow-lineage-color-legend-items\.workflow-lineage-color-legend\s*\{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/s
    );
    expect(graphStyles).toContain(".workflow-lineage-color-legend-header");
    expect(graphStyles).toContain("border: 1px solid #cbd3dc;");
    expect(responsiveStyles).toContain("width: min(248px, calc(100% - 84px));");
  });

  function buttonByText(text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === text);
    if (!button) throw new Error(`button not found: ${text}`);
    return button;
  }
});
