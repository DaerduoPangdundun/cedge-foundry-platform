// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { ObjectDetailHeader } from "./ObjectDetailHeader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Button({
    active: _active,
    children,
    icon,
    loading: _loading,
    minimal: _minimal,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    loading?: boolean;
    minimal?: boolean;
    small?: boolean;
    text?: ReactNode;
  }) {
    return React.createElement(
      "button",
      props,
      icon ? React.createElement("span", { className: "bp6-icon", "data-icon": icon }) : null,
      React.createElement("span", { className: "bp6-button-text" }, text ?? children)
    );
  }
  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { ...props, className: "bp6-icon", "data-icon": icon });
  }
  return {
    Button,
    Icon,
    Intent: { DANGER: "danger", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" }
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ObjectDetailHeader", () => {
  it("keeps operation icons and Chinese labels in separate menu grid columns", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <ObjectDetailHeader
          apiName="SingaporeWindSpeedObservation"
          changed={false}
          deleteLabel="删除对象类型"
          displayName="Singapore wind speed observation"
          favorite={false}
          favoriteSaving={false}
          i18n={createI18n("zh-CN")}
          managerPermalink="/foundry/?section=ontology"
          objectCountLabel="对象类型 · 17 个对象"
          saving={false}
          validationStatus="validated"
          onDelete={vi.fn()}
          onEditIcon={vi.fn()}
          onOpenObjectExplorer={vi.fn()}
          onReset={vi.fn()}
          onSave={vi.fn()}
          onShowValidation={vi.fn()}
          onToggleFavorite={vi.fn()}
        />
      );
    });

    const operationMenu = container.querySelector("details .object-detail-actions-menu");
    const items = Array.from(operationMenu?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    expect(items.map((item) => item.textContent)).toEqual(["重置", "保存配置草稿", "删除对象类型"]);
    for (const item of items) {
      expect(item.querySelector(":scope > .bp6-icon")).not.toBeNull();
      expect(item.querySelector(":scope > .bp6-button-text")).not.toBeNull();
      expect(item.querySelector(".bp6-button-text .bp6-icon")).toBeNull();
    }
  });

  it("exposes working validation, favorite, delete, and open targets", () => {
    const onDelete = vi.fn();
    const onOpenObjectExplorer = vi.fn();
    const onShowValidation = vi.fn();
    const onToggleFavorite = vi.fn();
    const view = renderHeader({
      onDelete,
      onOpenObjectExplorer,
      onShowValidation,
      onToggleFavorite
    });

    clickButton(view, "Validation: Warning");
    clickButton(view, "Favorite object type");
    clickButton(view, "Discard draft");
    clickButton(view, "Object Explorer");

    expect(onShowValidation).toHaveBeenCalledOnce();
    expect(onToggleFavorite).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onOpenObjectExplorer).toHaveBeenCalledOnce();
    expect(view.querySelector<HTMLAnchorElement>('a[href="/foundry/?section=ontology&objectTypeId=Part"]')?.target)
      .toBe("_blank");
  });

  it("fails closed for Object Explorer when the object type is unpublished", () => {
    const onOpenObjectExplorer = vi.fn();
    const view = renderHeader({ objectExplorerDisabled: true, onOpenObjectExplorer });
    const button = buttonByText(view, "Object Explorer");

    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(onOpenObjectExplorer).not.toHaveBeenCalled();
  });
});

function renderHeader(overrides: Partial<Parameters<typeof ObjectDetailHeader>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(
    <ObjectDetailHeader
      apiName="Part"
      changed
      deleteLabel="Discard draft"
      displayName="Part"
      favorite={false}
      favoriteDisabled={false}
      favoriteSaving={false}
      i18n={createI18n("en-US")}
      managerPermalink="/foundry/?section=ontology&objectTypeId=Part"
      objectCountLabel="Object index unavailable"
      onDelete={vi.fn()}
      onEditIcon={vi.fn()}
      onOpenObjectExplorer={vi.fn()}
      onReset={vi.fn()}
      onSave={vi.fn()}
      onShowValidation={vi.fn()}
      onToggleFavorite={vi.fn()}
      saving={false}
      validationStatus="warning"
      {...overrides}
    />
  ));
  return container;
}

function clickButton(view: HTMLElement, label: string) {
  act(() => buttonByText(view, label).click());
}

function buttonByText(view: HTMLElement, label: string): HTMLButtonElement {
  const match = [...view.querySelectorAll("button")]
    .find((button) => button.textContent?.trim() === label || button.getAttribute("aria-label") === label);
  if (!match) throw new Error(`Button not found: ${label}`);
  return match;
}
