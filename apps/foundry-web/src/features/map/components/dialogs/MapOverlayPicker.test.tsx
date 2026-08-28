// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapOverlayDefinition } from "../../model/overlays/mapOverlays";
import { MapOverlayPicker } from "./MapOverlayPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    intent: _intent,
    loading: _loading,
    minimal: _minimal,
    icon: _icon,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
  Callout: ({ children, icon: _icon, intent: _intent, title }: {
    children?: ReactNode;
    icon?: string;
    intent?: string;
    title?: ReactNode;
  }) => <section>{title ? <h2>{title}</h2> : null}{children}</section>,
  Checkbox: ({ checked, disabled, label, onChange }: {
    checked?: boolean;
    disabled?: boolean;
    label?: ReactNode;
    onChange?: InputHTMLAttributes<HTMLInputElement>["onChange"];
  }) => <label><input checked={checked} disabled={disabled} onChange={onChange} type="checkbox" />{label}</label>,
  HTMLSelect: ({ fill: _fill, options, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
    options: Array<{ label: string; value: string }>;
  }) => <select {...props}>{options.map((option) => (
    <option key={option.value} value={option.value}>{option.label}</option>
  ))}</select>,
  InputGroup: ({ autoFocus: _autoFocus, leftIcon: _leftIcon, ...props }:
    InputHTMLAttributes<HTMLInputElement> & { leftIcon?: string }) => <input {...props} />,
  Spinner: () => <span>loading</span>,
  Tag: ({ children, icon: _icon, intent: _intent, minimal: _minimal }: {
    children?: ReactNode;
    icon?: string;
    intent?: string;
    minimal?: boolean;
  }) => <span>{children}</span>
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  mountedRoots.splice(0).forEach(({ container, root }) => {
    act(() => root.unmount());
    container.remove();
  });
});

describe("MapOverlayPicker", () => {
  it("filters factual resources by path, creator, and tags before adding selected layers", () => {
    const onAdd = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapOverlayPicker
          activeResourceIds={new Set()}
          available={overlays}
          error={null}
          loading={false}
          onAdd={onAdd}
          onClose={vi.fn()}
          projectId="project-one"
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Shipping lanes");
    expect(container.textContent).toContain("Weather radar");

    const nameSearch = container.querySelector<HTMLInputElement>('input[placeholder="Search overlays"]')!;
    setInput(nameSearch, "weather");
    expect(container.textContent).not.toContain("Shipping lanes");
    expect(container.textContent).toContain("Weather radar");
    clickButton(container, "Clear filters");
    expect(nameSearch.value).toBe("");
    expect(container.textContent).toContain("Shipping lanes");

    const path = container.querySelector<HTMLInputElement>('input[aria-label="In path"]')!;
    setInput(path, "/maritime/operations");
    expect(container.textContent).toContain("Shipping lanes");
    expect(container.textContent).not.toContain("Weather radar");

    const creator = container.querySelector<HTMLSelectElement>('select[aria-label="Created by"]')!;
    act(() => {
      creator.value = "user-one";
      creator.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const maritimeTag = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent === "Maritime (2)")
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => maritimeTag!.click());
    expect(container.textContent).toContain("Shipping lanes");
    expect(container.textContent).not.toContain("Weather radar");

    clickButton(container, "Clear filters");
    expect(path.value).toBe("");
    expect(creator.value).toBe("");
    expect(maritimeTag?.checked).toBe(false);
    expect(container.textContent).toContain("Weather radar");

    const shippingRow = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent?.includes("Shipping lanes"));
    act(() => shippingRow!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    const weatherRow = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent?.includes("Weather radar"));
    act(() => weatherRow!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    clickButton(container, "Add overlays (2)");
    expect(onAdd).toHaveBeenCalledWith(["shipping", "weather"]);
  });

  it("fails closed for resources without a path when In path is filtered", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapOverlayPicker
          activeResourceIds={new Set()}
          available={[overlays[2]!]}
          error={null}
          loading={false}
          onAdd={vi.fn()}
          onClose={vi.fn()}
          projectId="project-one"
        />
      </I18nProvider>
    ));
    setInput(
      container.querySelector<HTMLInputElement>('input[aria-label="In path"]')!,
      "restricted"
    );
    expect(container.textContent).toContain("No matching overlays");
    expect(container.textContent).not.toContain("Restricted areas");
  });
});

function setInput(input: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clickButton(container: HTMLElement, text: string): void {
  const button = Array.from(container.querySelectorAll("button"))
    .find((candidate) => candidate.textContent === text);
  act(() => button!.click());
}

const overlays: MapOverlayDefinition[] = [
  overlay("shipping", "Shipping lanes", ["Maritime", "Operations"], "user-one", "/Maritime/Operations"),
  overlay("weather", "Weather radar", ["Weather", "Operations"], "user-two", "/Maritime/Weather"),
  overlay("restricted", "Restricted areas", ["Maritime", "Safety"], "user-one")
];

function overlay(
  resourceId: string,
  name: string,
  tags: string[],
  createdBy: string,
  path?: string
): MapOverlayDefinition {
  return {
    projectId: "project-one",
    resourceId,
    name,
    tags,
    discovery: { createdBy, ...(path ? { path } : {}) },
    source: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    displays: [{
      id: `${resourceId}-display`,
      type: "line",
      color: "#137cbd",
      width: 2,
      opacity: 1,
      minZoom: 0,
      maxZoom: 24
    }]
  };
}
