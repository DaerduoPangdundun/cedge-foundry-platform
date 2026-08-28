// @vitest-environment happy-dom

import { act, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapLayerStyle,
  MapPointColorStyle
} from "../../../model/shared/mapTypes";
import { MapLayerColorEditor } from "./MapLayerColorEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({
    fill: _fill,
    children,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
    <select {...props}>{children}</select>
  ),
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapLayerColorEditor", () => {
  it("creates governed manual colors from exact Object Index values", () => {
    const onStyleChange = vi.fn();
    const container = renderEditor({
      mode: "categorical",
      valueSource: { type: "property", propertyId: "vesselType" },
      mapping: "automatic"
    }, onStyleChange);

    const mappingSelect = selectForLabel(container, "Color mapping");
    act(() => {
      mappingSelect.value = "manual";
      mappingSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const update = onStyleChange.mock.calls.at(-1)?.[1] as {
      color: Extract<MapPointColorStyle, { mode: "categorical" }>;
    };
    expect(update.color.mapping).toBe("manual");
    expect(Object.keys(update.color.manualColors ?? {})).toEqual(["Cargo", "Tanker"]);
    expect(Object.values(update.color.manualColors ?? {})).toEqual([
      expect.stringMatching(/^#[0-9a-f]{6}$/i),
      expect.stringMatching(/^#[0-9a-f]{6}$/i)
    ]);
  });

  it("renders editable manual rows with system counts", () => {
    const container = renderEditor({
      mode: "categorical",
      valueSource: { type: "property", propertyId: "vesselType" },
      mapping: "manual",
      manualColors: { Cargo: "#123456", Tanker: "#654321" }
    }, vi.fn());

    expect(container.textContent).toContain("Cargo12");
    expect(container.textContent).toContain("Tanker4");
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="color"]')]
      .map((input) => input.value)).toEqual(["#123456", "#654321"]);
  });

  it("includes canonical number properties in continuous color styling", () => {
    const container = renderEditor({
      mode: "continuous",
      valueSource: { type: "property", propertyId: "speedSourceValue" },
      min: 0,
      max: 20,
      startColor: "#00a396",
      endColor: "#f29d49"
    }, vi.fn(), [
      { id: "speedSourceValue", label: "Speed source value", type: "number" }
    ]);

    const property = selectForLabel(container, "Property");
    expect(property.value).toBe("speedSourceValue");
    expect([...property.options].map((option) => option.value)).toContain("speedSourceValue");
  });

  it("selects a published time series and derives its domain from loaded records", () => {
    const onStyleChange = vi.fn();
    const container = renderEditor({
      mode: "continuous",
      valueSource: { type: "property", propertyId: "area" },
      min: 0,
      max: 20,
      startColor: "#00a396",
      endColor: "#f29d49"
    }, onStyleChange, [
      { id: "area", label: "Area", type: "number" },
      { id: "oxygen", label: "Dissolved oxygen", type: "number" }
    ], [{ propertyId: "oxygen", valueType: "number" }], [{
      objectTypeId: "Pond",
      objectId: "pond-1",
      displayName: "Pond 1",
      properties: {},
      timeSeries: {
        properties: {
          oxygen: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 5.8 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 7.2 }
          ]
        }
      }
    }]);

    const source = selectForLabel(container, "Value from");
    act(() => {
      source.value = "time-series";
      source.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onStyleChange.mock.calls.at(-1)?.[1]).toMatchObject({
      color: {
        mode: "continuous",
        valueSource: { type: "time-series", propertyId: "oxygen" },
        min: 5.8,
        max: 7.2
      }
    });
  });

  it("applies official legend defaults only when switching color modes", () => {
    const onStyleChange = vi.fn();
    const fixedContainer = renderEditor({ mode: "fixed" }, onStyleChange);
    const fixedMode = selectForLabel(fixedContainer, "Color mode");
    act(() => {
      fixedMode.value = "categorical";
      fixedMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onStyleChange).toHaveBeenLastCalledWith("vessels", {
      color: {
        mode: "categorical",
        valueSource: { type: "property", propertyId: "vesselType" },
        mapping: "automatic"
      },
      legend: { visible: true, hiddenEntryIds: [] }
    });

    onStyleChange.mockClear();
    const valueContainer = renderEditor({
      mode: "continuous",
      valueSource: { type: "property", propertyId: "speed" },
      min: 0,
      max: 20,
      startColor: "#000000",
      endColor: "#ffffff"
    }, onStyleChange, [{ id: "speed", label: "Speed", type: "number" }]);
    const valueMode = selectForLabel(valueContainer, "Color mode");
    act(() => {
      valueMode.value = "fixed";
      valueMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onStyleChange).toHaveBeenLastCalledWith("vessels", {
      color: { mode: "fixed" },
      legend: { visible: true, hiddenEntryIds: ["color"] }
    });
  });

  it("lets authors explicitly include a fixed color in the existing legend model", () => {
    const onStyleChange = vi.fn();
    const container = renderEditor({ mode: "fixed" }, onStyleChange);
    const toggle = [...container.querySelectorAll("label")]
      .find((candidate) => candidate.textContent?.includes("Include in legend"))
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');

    expect(toggle).toBeTruthy();
    expect(toggle?.checked).toBe(false);
    act(() => toggle?.click());
    expect(onStyleChange).toHaveBeenLastCalledWith("vessels", {
      legend: { visible: true, hiddenEntryIds: [] }
    });
  });

  it("disables manual bounds in automatic mode and captures the inferred range when unlocked", () => {
    const onStyleChange = vi.fn();
    const container = renderEditor({
      mode: "continuous",
      valueSource: { type: "property", propertyId: "speed" },
      domainMode: "automatic",
      min: 0,
      max: 20,
      startColor: "#000000",
      endColor: "#ffffff"
    }, onStyleChange, [{ id: "speed", label: "Speed", type: "number" }]);
    const minimum = inputForLabel(container, "Minimum");
    const maximum = inputForLabel(container, "Maximum");
    const toggle = [...container.querySelectorAll("label")]
      .find((candidate) => candidate.textContent?.includes("Automatically infer range"))
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');

    expect(minimum.disabled).toBe(true);
    expect(maximum.disabled).toBe(true);
    expect(toggle?.checked).toBe(true);
    act(() => toggle?.click());
    expect(onStyleChange).toHaveBeenLastCalledWith("vessels", {
      color: expect.objectContaining({ domainMode: "manual", min: 0, max: 20 })
    });
  });
});

function inputForLabel(container: HTMLDivElement, text: string): HTMLInputElement {
  const label = [...container.querySelectorAll("label")].find(
    (candidate) => candidate.querySelector(":scope > span")?.textContent === text
  );
  const input = label?.querySelector("input");
  expect(input).toBeTruthy();
  return input!;
}

function selectForLabel(container: HTMLDivElement, text: string): HTMLSelectElement {
  const label = [...container.querySelectorAll("label")].find(
    (candidate) => candidate.querySelector(":scope > span")?.textContent === text
  );
  const select = label?.querySelector("select");
  expect(select).toBeTruthy();
  return select!;
}

function renderEditor(
  color: MapPointColorStyle,
  onStyleChange: (layerId: string, style: Partial<MapLayerStyle>) => void,
  properties = [{ id: "vesselType", label: "Vessel type", type: "string" }],
  timeSeriesProperties: Array<{ propertyId: string; valueType: string }> = [],
  records: MapLayerState["records"] = []
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  const layer = {
    id: "vessels",
    name: "Vessels",
    status: "ready",
    visible: true,
    color: "#2d72d2",
    records,
    objectType: {
      id: "Vessel",
      properties,
      timeSeriesProperties
    },
    style: {
      opacity: 1,
      displays: [],
      color,
      legend: { visible: true, hiddenEntryIds: ["color"] }
    }
  } as unknown as MapLayerState;
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapLayerColorEditor
        categoricalCounts={{ Cargo: 12, Tanker: 4 }}
        expanded
        functionDomainResolver={vi.fn()}
        functionStyleCandidates={[]}
        propertyDomains={{}}
        propertyDomainResolver={vi.fn()}
        propertyDomainsLoading={false}
        layer={layer}
        onColorChange={vi.fn()}
        onExpandedChange={vi.fn()}
        onStyleChange={onStyleChange}
      />
    </I18nProvider>
  ));
  return container;
}
