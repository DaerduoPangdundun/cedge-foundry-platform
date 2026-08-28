// @vitest-environment happy-dom

import { act, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { MapLayerState, MapTrackDisplay } from "../../../model/shared/mapTypes";
import { MapTrackDisplayEditor } from "./MapTrackDisplayEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children }: { children?: ReactNode }) => <button>{children}</button>,
  HTMLSelect: ({
    fill: _fill,
    children,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
    <select {...props}>{children}</select>
  ),
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
  NumericInput: ({ value }: { value: number }) => <input type="number" value={value} readOnly />,
  RangeSlider: () => <input type="range" />,
  Switch: () => <input type="checkbox" />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapTrackDisplayEditor", () => {
  it("offers only published time-series properties with loaded values for coloring", () => {
    const onChange = vi.fn<(patch: Partial<MapTrackDisplay>) => void>();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapTrackDisplayEditor
          currentZoom={10}
          display={display()}
          layer={layer()}
          onChange={onChange}
          onRemove={vi.fn()}
          removable
        />
      </I18nProvider>
    ));

    const colorBy = selectForLabel(container, "Color by");
    expect([...colorBy.options].map((option) => option.value)).toEqual([
      "fixed",
      "time-series"
    ]);
    act(() => {
      colorBy.value = "time-series";
      colorBy.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({
      color: {
        mode: "time-series",
        propertyId: "speed",
        min: 5,
        max: 15,
        startColor: "#2d72d2",
        endColor: "#f29d49"
      }
    });
  });
});

function display(): MapTrackDisplay {
  return {
    id: "breadcrumbs",
    type: "track-breadcrumb",
    visible: true,
    trackBindingId: "reported-track",
    interpolationMode: "linear",
    maxTimeGapSeconds: 3600,
    width: 2,
    radius: 4,
    color: { mode: "fixed" }
  };
}

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      properties: [],
      timeSeriesProperties: [
        { propertyId: "speed", valueType: "number" },
        { propertyId: "draft", valueType: "number" }
      ],
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    } as unknown as MapLayerState["objectType"],
    records: [{
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      properties: {},
      timeSeries: {
        properties: {
          speed: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 5 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 15 }
          ]
        }
      }
    }],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: { opacity: 0.9, displays: [display()] }
  };
}

function selectForLabel(container: HTMLElement, text: string): HTMLSelectElement {
  const label = [...container.querySelectorAll("label")].find(
    (candidate) => candidate.querySelector("span")?.textContent === text
  );
  const select = label?.querySelector("select");
  if (!select) throw new Error(`Missing select for ${text}`);
  return select;
}
