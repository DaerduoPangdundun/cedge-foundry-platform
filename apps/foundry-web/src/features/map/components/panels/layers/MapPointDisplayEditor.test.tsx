// @vitest-environment happy-dom

import { act, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapPointDisplay
} from "../../../model/shared/mapTypes";
import { MapPointDisplayEditor } from "./MapPointDisplayEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children }: { children?: ReactNode }) => <button>{children}</button>,
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({
    fill: _fill,
    children,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
    <select {...props}>{children}</select>
  ),
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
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

describe("MapPointDisplayEditor", () => {
  it("shows the official icon source, marker shape, and rotation controls", () => {
    const onChange = vi.fn<(patch: Partial<MapPointDisplay>) => void>();
    const container = renderEditor({
      ...iconDisplay(),
      iconSource: { type: "fixed", icon: "ship" },
      shape: "pin",
      rotation: { mode: "fixed", degrees: 90 }
    }, onChange);

    expect(selectForLabel(container, "Icon").value).toBe("fixed");
    expect(selectForLabel(container, "Fixed icon").value).toBe("ship");
    expect(selectForLabel(container, "Marker shape").value).toBe("pin");
    expect(selectForLabel(container, "Rotation value from").value).toBe("fixed");
    expect(inputForLabel(container, "Rotation (degrees)").value).toBe("90");
  });

  it("binds property icon selection to an Ontology property", () => {
    const onChange = vi.fn<(patch: Partial<MapPointDisplay>) => void>();
    const container = renderEditor(iconDisplay(), onChange);
    const source = selectForLabel(container, "Icon");
    act(() => {
      source.value = "property";
      source.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({
      iconSource: { type: "property", propertyId: "markerIcon" }
    });
  });

  it("binds track geometry and exposes official automatic rotation", () => {
    const onChange = vi.fn<(patch: Partial<MapPointDisplay>) => void>();
    const container = renderEditor(iconDisplay(), onChange);
    const source = selectForLabel(container, "Geometry source");
    act(() => {
      source.value = "track:track";
      source.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      geometrySource: {
        type: "track",
        bindingId: "track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      },
      rotation: { mode: "automatic" }
    }));

    const trackContainer = renderEditor({
      ...iconDisplay(),
      geometrySource: {
        type: "track",
        bindingId: "track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      },
      rotation: { mode: "automatic" }
    }, vi.fn());
    expect(selectForLabel(trackContainer, "Rotation value from").value).toBe("automatic");
    expect(selectForLabel(trackContainer, "Interpolation mode").value).toBe("linear");
  });

  it("exposes Auto, Tile, and Object loading without overriding the selection", () => {
    const onChange = vi.fn<(patch: Partial<MapPointDisplay>) => void>();
    const container = renderEditor(iconDisplay(), onChange);
    const loading = container.querySelector<HTMLSelectElement>(
      ".map-application__loading-method select"
    );
    expect(loading?.disabled).toBe(false);
    expect([...loading!.options].map((option) => option.value)).toEqual([
      "auto",
      "tile",
      "object"
    ]);
    expect(loading?.querySelector<HTMLOptionElement>('option[value="tile"]')?.disabled).toBe(true);
    expect(container.textContent).toContain(
      "Enable the Searchable render hint for this geometry in Ontology Manager."
    );
    expect(container.textContent).toContain(
      "The platform has not published an object-tile provider for this geometry."
    );
    act(() => {
      loading!.value = "object";
      loading!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ loadingMethod: "object" });
  });

  it("offers canonical number properties for point radius styling", () => {
    const container = renderEditor({
      ...iconDisplay(),
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speedSourceValue" },
        mapping: "none"
      }
    }, vi.fn());

    const property = selectForLabel(container, "Numeric property");
    expect(property.value).toBe("speedSourceValue");
  });

  it("binds point radius to a published time series and derives its domain", () => {
    const onChange = vi.fn<(patch: Partial<MapPointDisplay>) => void>();
    const seriesLayer = layer();
    seriesLayer.objectType.timeSeriesProperties = [{
      propertyId: "oxygen",
      valueType: "number"
    }];
    seriesLayer.objectType.properties.push({
      id: "oxygen",
      label: "Dissolved oxygen",
      type: "number",
      required: false
    });
    seriesLayer.records = [{
      objectTypeId: "Vessel",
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
    }];
    const container = renderEditor({
      ...iconDisplay(),
      radiusStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "speedSourceValue" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 20,
        outputMin: 3,
        outputMax: 18
      }
    }, onChange, seriesLayer);

    const source = selectForLabel(container, "Value from");
    act(() => {
      source.value = "time-series";
      source.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({
      radiusStyle: {
        mode: "value",
        valueSource: { type: "time-series", propertyId: "oxygen" },
        mapping: "scaled",
        inputMin: 5.8,
        inputMax: 7.2,
        outputMin: 3,
        outputMax: 18
      }
    });
  });
});

function renderEditor(
  display: MapPointDisplay,
  onChange: (patch: Partial<MapPointDisplay>) => void,
  editorLayer = layer()
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapPointDisplayEditor
        currentZoom={10}
        display={display}
        functionDomainResolver={async () => null}
        functionStyleCandidates={[]}
        layer={editorLayer}
        onChange={onChange}
        onRemove={vi.fn()}
        propertyDomainResolver={async () => [0, 20]}
        propertyDomains={{}}
        propertyDomainsLoading={false}
        removable
      />
    </I18nProvider>
  ));
  return container;
}

function iconDisplay(): MapPointDisplay {
  return {
    id: "icon-1",
    type: "icon",
    visible: true,
    radius: 8,
    radiusStyle: { mode: "fixed" },
    shape: "circle",
    iconSource: { type: "object-default" },
    rotation: { mode: "fixed", degrees: 0 },
    zoom: { min: 0, max: 24 },
    loadingMethod: "tile"
  };
}

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    records: [],
    points: [],
    excludedObjectIds: [],
    objectType: {
      id: "Vessel",
      icon: "ship",
      properties: [
        { id: "markerIcon", label: "Marker icon", type: "string", required: false },
        { id: "heading", label: "Heading", type: "double", required: false },
        { id: "speedSourceValue", label: "Speed source value", type: "number", required: false }
      ],
      spatial: {
        pointBindings: [{ bindingId: "position", propertyId: "position" }],
        shapeBindings: [],
        trackBindings: [{ bindingId: "track", propertyId: "track" }]
      }
    },
    style: { opacity: 1, displays: [] }
  } as unknown as MapLayerState;
}

function selectForLabel(container: HTMLDivElement, text: string): HTMLSelectElement {
  const select = labelForText(container, text)?.querySelector("select");
  expect(select).toBeTruthy();
  return select!;
}

function inputForLabel(container: HTMLDivElement, text: string): HTMLInputElement {
  const input = labelForText(container, text)?.querySelector("input");
  expect(input).toBeTruthy();
  return input!;
}

function labelForText(container: HTMLDivElement, text: string): HTMLLabelElement | undefined {
  return [...container.querySelectorAll("label")].find(
    (candidate) => candidate.querySelector(":scope > span")?.textContent === text
  );
}
