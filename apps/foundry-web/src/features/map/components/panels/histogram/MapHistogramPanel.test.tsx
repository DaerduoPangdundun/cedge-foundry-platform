// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { MapHistogramSection } from "../../../model/histogram/mapHistogram";
import { MapHistogramPanel } from "./MapHistogramPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    icon: _icon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
  Callout: ({ children, ...props }: { children: ReactNode }) => (
    <div {...props}>{children}</div>
  ),
  HTMLSelect: ({
    fill: _fill,
    options,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
    options?: Array<{ label: string; value: string }>;
  }) => (
    <select {...props}>
      {options?.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  ),
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
  InputGroup: ({
    leftIcon: _leftIcon,
    small: _small,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { leftIcon?: string; small?: boolean }) => (
    <input {...props} />
  ),
  Spinner: ({ size: _size }: { size?: number }) => <span data-testid="spinner" />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapHistogramPanel", () => {
  it("keeps the loading state distinct from an empty histogram", () => {
    const container = renderPanel({ loading: true });

    expect(container.querySelector('[role="status"]')?.textContent)
      .toContain("Loading histogram…");
    expect(container.textContent).not.toContain("No property values are available");
  });

  it("reports aggregation failures instead of presenting them as empty data", () => {
    const container = renderPanel({ error: "aggregation failed" });

    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain("Histogram data could not be loaded.");
    expect(container.textContent).not.toContain("No property values are available");
  });

  it("renders selected counts as a separate histogram column", () => {
    const container = renderPanel({
      sections: [{
        id: "__objectType",
        objectTypeId: "*",
        objectTypeLabel: "",
        propertyId: "__objectType",
        propertyLabel: "Object type",
        rows: [{
          id: "__objectType:string:Vessel",
          sectionId: "__objectType",
          objectTypeId: "Vessel",
          propertyId: "__objectType",
          propertyLabel: "Object type",
          valueKey: "string:Vessel",
          valueLabel: "Vessel",
          sortValue: "Vessel",
          match: { kind: "exact", valueKey: "string:Vessel" },
          count: 4,
          selectedCount: 2,
          selections: []
        }]
      }]
    });

    expect(container.textContent).toContain("Selected count");
    expect(container.textContent).toContain("Vessel");
    expect(container.textContent).toContain("4");
    expect(container.textContent).toContain("2");
  });
});

function renderPanel(overrides: {
  error?: string | null;
  loading?: boolean;
  sections?: MapHistogramSection[];
}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapHistogramPanel
        error={overrides.error ?? null}
        loading={overrides.loading ?? false}
        onBinningChange={vi.fn()}
        onFilter={vi.fn()}
        onQueryChange={vi.fn()}
        onRowsSelect={vi.fn()}
        query=""
        sections={overrides.sections ?? []}
      />
    </I18nProvider>
  ));
  return container;
}
