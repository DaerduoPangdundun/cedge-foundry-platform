// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopWidgetCatalogButton } from "./WorkshopCanonicalWorkspaceSupport";
import { WorkshopWidgetCatalogDialog } from "./WorkshopWidgetCatalog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkshopWidgetCatalogDialog", () => {
  const roots: Array<ReturnType<typeof createRoot>> = [];

  afterEach(() => {
    roots.splice(0).forEach((root) => act(() => root.unmount()));
    document.body.innerHTML = "";
  });

  it("offers the complete searchable Workshop catalog", async () => {
    const onSelect = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopWidgetCatalogDialog onClose={vi.fn()} onSelect={onSelect} />
      </I18nProvider>,
    ));

    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-modal")).toBe("true");
    expect(document.querySelectorAll(".workshop-widget-catalog-grid button")).toHaveLength(18);
    const categoryTabs = [...document.querySelectorAll<HTMLButtonElement>(".workshop-widget-catalog-tabs [role='tab']")];
    expect(categoryTabs.length).toBeGreaterThan(1);
    expect(categoryTabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(categoryTabs[0]?.tabIndex).toBe(0);
    expect(categoryTabs[1]?.tabIndex).toBe(-1);
    expect(document.querySelector(".workshop-widget-catalog-body[role='tabpanel']")?.getAttribute("aria-labelledby")).toBe(categoryTabs[0]?.id);
    expect(document.querySelector<HTMLInputElement>(".workshop-widget-catalog-search input")?.getAttribute("aria-label")).toBe("Search widgets...");

    const input = document.querySelector<HTMLInputElement>(".workshop-widget-catalog-search input");
    act(() => {
      if (!input) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "Map");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const matches = [...document.querySelectorAll<HTMLButtonElement>(".workshop-widget-catalog-grid button")];
    expect(matches).toHaveLength(1);
    act(() => matches[0]?.click());
    expect(onSelect).toHaveBeenCalledWith("map");

    await act(async () => {
      categoryTabs[0]?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const nextCategoryTabs = [...document.querySelectorAll<HTMLButtonElement>(".workshop-widget-catalog-tabs [role='tab']")];
    expect(nextCategoryTabs[0]?.getAttribute("aria-selected")).toBe("false");
    expect(nextCategoryTabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(nextCategoryTabs[1]?.tabIndex).toBe(0);
  });

  it("closes with Escape", () => {
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopWidgetCatalogDialog onClose={onClose} onSelect={vi.fn()} />
      </I18nProvider>,
    ));

    act(() => document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      key: "Escape",
    })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("returns focus to the add-widget trigger after closing or selecting", async () => {
    const onAdd = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopWidgetCatalogButton onAdd={onAdd} />
      </I18nProvider>,
    ));

    const trigger = container.querySelector<HTMLButtonElement>("button");
    expect(trigger?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
    expect(trigger?.getAttribute("aria-controls")).toBe("workshop-widget-catalog-dialog");
    expect(trigger).not.toBeNull();

    await act(async () => {
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector("#workshop-widget-catalog-dialog")).not.toBeNull();

    await act(async () => {
      document.querySelector("#workshop-widget-catalog-dialog")?.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Escape",
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector("#workshop-widget-catalog-dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await act(async () => {
      trigger?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const firstWidget = document.querySelector<HTMLButtonElement>(".workshop-widget-catalog-grid button");
    await act(async () => {
      firstWidget?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onAdd).toHaveBeenCalledOnce();
    expect(document.querySelector("#workshop-widget-catalog-dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
