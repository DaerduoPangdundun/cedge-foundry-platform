// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { WorkflowLineageColorModeMenu } from "./WorkflowLineageColorModeMenu";

vi.mock("@blueprintjs/core", () => ({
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
  }) => <><button type="button" {...props}>{text}{labelElement}</button>{children}</>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageColorModeMenu", () => {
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

  it("keeps official groups, nested model metrics, and data-backed availability", () => {
    const onColorModeChange = vi.fn();
    renderMenu({
      aipUsageAvailable: true,
      availableMetadataColorModes: new Set(["lastModified", "project", "outOfDateFunctions"]),
      onColorModeChange
    });

    const menuText = Array.from(container.querySelectorAll("h3, button"))
      .map((element) => element.textContent)
      .filter(Boolean);

    expect(menuText).toContain(i18n.t("workflowLineage.colorMode.group.general"));
    expect(menuText).toContain(i18n.t("workflowLineage.colorMode.group.permissions"));
    expect(menuText).toContain(i18n.t("workflowLineage.colorMode.group.usage"));
    expect(menuText).toContain(i18n.t("workflowLineage.colorMode.group.organization"));
    expect(menuText).toContain(i18n.t("workflowLineage.colorMode.modelUsage"));
    expect(menuText).not.toContain(i18n.t("workflowLineage.colorMode.status"));
    expect(menuText).not.toContain(i18n.t("workflowLineage.colorMode.branch"));
    expect(buttonStartingWith(i18n.t("workflowLineage.colorMode.folder")).disabled).toBe(true);
    expect(buttonStartingWith(i18n.t("workflowLineage.colorMode.folder")).textContent)
      .toContain(i18n.t("workflowLineage.colorMode.noData"));
    expect(button(i18n.t("workflowLineage.colorMode.project")).disabled).toBe(false);

    act(() => {
      button(i18n.t("workflowLineage.colorMode.ontologyPermission")).click();
      button(i18n.t("workflowLineage.colorMode.modelRequests")).click();
      button(i18n.t("workflowLineage.colorMode.tokenUsage")).click();
    });
    expect(onColorModeChange).toHaveBeenNthCalledWith(1, "ontologyPermission");
    expect(onColorModeChange).toHaveBeenNthCalledWith(2, "modelRequests");
    expect(onColorModeChange).toHaveBeenNthCalledWith(3, "tokenUsage");
  });

  it("only enables Ontology status and Action rule with authoritative graph metadata", () => {
    renderMenu();
    expect(buttonStartingWith(i18n.t("workflowLineage.colorMode.ontologyStatus")).disabled).toBe(true);
    expect(buttonStartingWith(i18n.t("workflowLineage.colorMode.actionRule")).disabled).toBe(true);

    renderMenu({
      actionRuleAvailable: true,
      ontologyStatusAvailable: true
    });
    expect(button(i18n.t("workflowLineage.colorMode.ontologyStatus")).disabled).toBe(false);
    expect(button(i18n.t("workflowLineage.colorMode.actionRule")).disabled).toBe(false);
  });

  function renderMenu(
    overrides: Partial<Parameters<typeof WorkflowLineageColorModeMenu>[0]> = {}
  ) {
    act(() => root.render(
      <WorkflowLineageColorModeMenu
        actionRuleAvailable={false}
        aipUsageAvailable={false}
        availableMetadataColorModes={new Set()}
        colorMode="nodeType"
        i18n={i18n}
        ontologyStatusAvailable={false}
        onColorModeChange={() => undefined}
        {...overrides}
      />
    ));
  }

  function button(text: string): HTMLButtonElement {
    const result = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent === text);
    if (!result) throw new Error(`button not found: ${text}`);
    return result;
  }

  function buttonStartingWith(text: string): HTMLButtonElement {
    const result = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent?.startsWith(text));
    if (!result) throw new Error(`button not found: ${text}`);
    return result;
  }
});
