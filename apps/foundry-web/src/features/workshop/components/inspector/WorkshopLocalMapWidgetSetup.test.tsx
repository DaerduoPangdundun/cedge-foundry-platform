// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, ChangeEventHandler, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { ObjectSetVariable, PlacedWidget } from "../../workshopTypes";
import { WorkshopLocalMapWidgetSetup } from "./WorkshopLocalMapWidgetSetup";
import { WorkshopMapWidgetSetup } from "./WorkshopMapWidgetSetup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, disabled, onClick }: ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement(
      "button",
      { disabled, onClick, type: "button" },
      children
    ),
    Checkbox: ({ checked, disabled, label, onChange }: InputHTMLAttributes<HTMLInputElement> & {
      label?: ReactNode;
    }) => React.createElement(
      "label",
      null,
      React.createElement("input", { checked, disabled, onChange, type: "checkbox" }),
      label
    ),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    HTMLSelect: ({ children, onChange, value }: {
      children?: ReactNode;
      onChange?: ChangeEventHandler<HTMLSelectElement>;
      value?: string;
    }) => React.createElement("select", { onChange, value }, children),
    Icon: () => React.createElement("span"),
    RangeSlider: () => React.createElement("div", { "data-testid": "zoom-range" })
  };
});

const variable: ObjectSetVariable = {
  id: "var-sites",
  name: "Sites",
  objectTypeId: "Site"
};

const widget: PlacedWidget = {
  id: "map-1",
  kind: "map",
  sectionId: "main",
  mapObjectLayers: [{
    id: "sites-layer",
    inputObjectSetVariableId: variable.id,
    displays: [{
      id: "sites-shape",
      kind: "geoshape"
    }]
  }]
};

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

function objectType(properties: Array<{ id: string; name: string; type: string }>): ObjectType {
  return {
    id: "Site",
    name: "Site",
    properties
  } as unknown as ObjectType;
}

function renderSetup(
  type: ObjectType,
  selectedWidgetInstance: PlacedWidget = widget,
  onMapChange = vi.fn()
) {
  const i18n = createI18n("en-US");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={i18n}>
        <WorkshopLocalMapWidgetSetup
          objectTypes={[type]}
          objectVariables={[variable]}
          placedWidgets={[]}
          projectId="project-one"
          publishedObjectTypes={[type]}
          selectedWidgetInstance={selectedWidgetInstance}
          onMapChange={onMapChange}
        />
      </I18nProvider>
    );
  });
  return { i18n, onMapChange };
}

function selectForLabel(label: string): HTMLSelectElement | null {
  return Array.from(container?.querySelectorAll("label") ?? [])
    .find((candidate) => candidate.querySelector(":scope > span")?.textContent === label)
    ?.querySelector("select") ?? null;
}

describe("WorkshopLocalMapWidgetSetup Geoshape capability", () => {
  it("disables Geoshape and explains the missing Ontology capability", () => {
    const { i18n } = renderSetup(objectType([
      { id: "longitude", name: "Longitude", type: "double" },
      { id: "latitude", name: "Latitude", type: "double" }
    ]));

    const geometryType = selectForLabel(i18n.t("workshop.map.geometryType"));
    const geoshapeOption = geometryType?.querySelector<HTMLOptionElement>(
      'option[value="geoshape"]'
    );
    const geoshapeProperty = selectForLabel(i18n.t("map.geometrySource"));

    expect(geoshapeOption?.disabled).toBe(true);
    expect(geoshapeProperty?.disabled).toBe(true);
    expect(geoshapeProperty?.options[0]?.textContent).toBe(
      i18n.t("workshop.map.selectGeoshapeProperty")
    );
    expect(container?.querySelector('[role="status"]')?.textContent).toBe(
      i18n.t("workshop.map.geoshapeUnavailable")
    );
  });

  it("enables Geoshape only when the bound object type publishes one", () => {
    const type = {
      ...objectType([{ id: "boundary", name: "Boundary", type: "geoshape" }]),
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "site-boundary",
          propertyId: "boundary",
          searchable: true
        }]
      }
    } as ObjectType;
    const { i18n, onMapChange } = renderSetup(type);

    const geometryType = selectForLabel(i18n.t("workshop.map.geometryType"));
    const geoshapeOption = geometryType?.querySelector<HTMLOptionElement>(
      'option[value="geoshape"]'
    );
    const geoshapeProperty = selectForLabel(i18n.t("map.geometrySource"));

    expect(geoshapeOption?.disabled).toBe(false);
    expect(geoshapeProperty?.disabled).toBe(false);
    expect(geoshapeProperty?.querySelector('option[value="site-boundary"]')?.textContent).toContain(
      "site-boundary (boundary)"
    );
    act(() => {
      if (!geoshapeProperty) return;
      geoshapeProperty.value = "site-boundary";
      geoshapeProperty.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({
      mapObjectLayers: [expect.objectContaining({
        displays: [expect.objectContaining({
          geometrySource: { type: "geoshape", bindingId: "site-boundary" },
          geoshapePropertyId: "boundary"
        })]
      })]
    });
  });

  it("exposes shape-based selection when drawing is enabled", () => {
    const onMapChange = vi.fn();
    const configuredWidget: PlacedWidget = {
      ...widget,
      mapDrawing: { enabled: true }
    };
    const { i18n } = renderSetup(
      objectType([{ id: "boundary", name: "Boundary", type: "geoshape" }]),
      configuredWidget,
      onMapChange
    );
    const label = i18n.t("workshop.map.enableShapeBasedSelection");
    const checkbox = Array.from(container?.querySelectorAll("label") ?? [])
      .find((candidate) => candidate.textContent?.includes(label))
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.checked).toBe(false);
    act(() => checkbox?.click());
    expect(onMapChange).toHaveBeenCalledWith({
      mapDrawing: { enabled: true, shapeBasedSelectionEnabled: true }
    });
  });

  it("configures clear-after-operation and governed Shape measurements", () => {
    const onMapChange = vi.fn();
    const configuredWidget: PlacedWidget = {
      ...widget,
      mapDrawing: {
        enabled: true,
        shapeBasedSelectionEnabled: true,
        measurements: {
          enabled: true,
          line: "segments",
          polygonPerimeter: "total",
          polygonArea: true
        }
      }
    };
    const { i18n } = renderSetup(
      objectType([{ id: "boundary", name: "Boundary", type: "geoshape" }]),
      configuredWidget,
      onMapChange
    );
    const clearLabel = i18n.t("workshop.map.clearShapesAfterOperation");
    const clearAfterOperation = Array.from(container?.querySelectorAll("label") ?? [])
      .find((candidate) => candidate.textContent?.includes(clearLabel))
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(clearAfterOperation?.checked).toBe(false);
    act(() => clearAfterOperation?.click());
    expect(onMapChange).toHaveBeenCalledWith({
      mapDrawing: {
        ...configuredWidget.mapDrawing,
        clearShapesAfterOperation: true
      }
    });

    const lineMeasurements = selectForLabel(i18n.t("workshop.map.lineMeasurements"));
    expect(lineMeasurements?.value).toBe("segments");
    act(() => {
      if (!lineMeasurements) return;
      lineMeasurements.value = "total";
      lineMeasurements.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({
      mapDrawing: {
        ...configuredWidget.mapDrawing,
        measurements: {
          ...configuredWidget.mapDrawing?.measurements,
          line: "total"
        }
      }
    });
  });

  it("exposes the remaining official Shape operations in the legacy inspector", () => {
    const onMapChange = vi.fn();
    const configuredWidget: PlacedWidget = {
      ...widget,
      mapDrawing: { enabled: true }
    };
    const { i18n } = renderSetup(
      objectType([{ id: "boundary", name: "Boundary", type: "geoshape" }]),
      configuredWidget,
      onMapChange
    );
    const labels = [
      "splitOnAntimeridian",
      "enableShapeEditing",
      "enableGeospatialObjectSearch",
      "enableTrackSearch",
      "enableTrackBreadcrumbFilter"
    ].map((key) => i18n.t(`workshop.map.${key}` as Parameters<typeof i18n.t>[0]));

    for (const label of labels) {
      const checkbox = Array.from(container?.querySelectorAll("label") ?? [])
        .find((candidate) => candidate.textContent?.includes(label))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(checkbox, label).toBeTruthy();
      act(() => checkbox?.click());
    }

    expect(onMapChange).toHaveBeenNthCalledWith(1, {
      mapDrawing: { enabled: true, splitOnAntimeridian: true }
    });
    expect(onMapChange).toHaveBeenNthCalledWith(2, {
      mapDrawing: { enabled: true, shapeEditingEnabled: true }
    });
    expect(onMapChange).toHaveBeenNthCalledWith(3, {
      mapDrawing: { enabled: true, geospatialObjectSearchEnabled: true }
    });
    expect(onMapChange).toHaveBeenNthCalledWith(4, {
      mapDrawing: { enabled: true, trackSearchEnabled: true }
    });
    expect(onMapChange).toHaveBeenNthCalledWith(5, {
      mapDrawing: { enabled: true, trackBreadcrumbFilterEnabled: true }
    });
  });

  it("persists local timeline controls and display settings", () => {
    const onMapChange = vi.fn();
    const configuredWidget: PlacedWidget = {
      ...widget,
      timelineEnabled: true
    };
    const { i18n } = renderSetup(
      objectType([{ id: "boundary", name: "Boundary", type: "geoshape" }]),
      configuredWidget,
      onMapChange
    );
    const openByDefault = Array.from(container?.querySelectorAll("label") ?? [])
      .find((candidate) => candidate.textContent?.includes(i18n.t("workshop.map.openTimelineByDefault")))
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(openByDefault?.checked).toBe(true);
    act(() => openByDefault?.click());
    expect(onMapChange).toHaveBeenCalledWith({ openTimelineByDefault: false });

    const timeZone = selectForLabel(i18n.t("workshop.map.timeZone"));
    act(() => {
      if (!timeZone) return;
      timeZone.value = "utc";
      timeZone.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({ timeZone: "utc" });

    const timeFormat = selectForLabel(i18n.t("workshop.map.timeFormat"));
    act(() => {
      if (!timeFormat) return;
      timeFormat.value = "24-hour";
      timeFormat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({ timeFormat: "24-hour" });
  });
});

describe("WorkshopLocalMapWidgetSetup published point binding", () => {
  it("persists the canonical binding and its derived legacy pair for runtime compatibility", () => {
    const onMapChange = vi.fn();
    const pointWidget: PlacedWidget = {
      ...widget,
      mapObjectLayers: [{
        id: "sites-layer",
        inputObjectSetVariableId: variable.id,
        displays: [{ id: "site-position", kind: "point", loadingMethod: "auto" }]
      }]
    };
    const type = {
      ...objectType([
        { id: "longitude", name: "Longitude", type: "double" },
        { id: "latitude", name: "Latitude", type: "double" }
      ]),
      spatial: {
        pointBindings: [{
          bindingId: "site-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          searchable: true
        }]
      }
    } as ObjectType;
    const { i18n } = renderSetup(type, pointWidget, onMapChange);
    const binding = selectForLabel(i18n.t("workshop.map.pointGeometryBinding"));
    act(() => {
      if (!binding) return;
      binding.value = "site-position";
      binding.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({
      mapObjectLayers: [expect.objectContaining({
        displays: [expect.objectContaining({
          geometrySource: { type: "geopoint", bindingId: "site-position" },
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        })]
      })]
    });
  });
});

describe("WorkshopMapWidgetSetup viewport auto zoom", () => {
  it("defaults old Map widgets to disabled and persists only an explicit all-objects choice", () => {
    const i18n = createI18n("en-US");
    const onMapChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <I18nProvider value={i18n}>
          <WorkshopMapWidgetSetup
            actions={[]}
            objectTypes={[objectType([])]}
            objectVariables={[variable]}
            pages={[{ id: "main", title: "Main" }]}
            placedWidgets={[widget]}
            selectedWidgetInstance={widget}
            widgetVariable={variable}
            onAddObjectSetVariable={vi.fn()}
            onMapChange={onMapChange}
            onWidgetVariableChange={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const autoZoom = selectForLabel(i18n.t("workshop.map.viewportAutoZoom"));
    expect(autoZoom?.value).toBe("disabled");
    expect(container.textContent).not.toContain(
      i18n.t("workshop.map.viewportAutoZoomOnlyWhenOutside")
    );

    act(() => {
      if (!autoZoom) return;
      autoZoom.value = "allObjects";
      autoZoom.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapChange).toHaveBeenCalledWith({ mapViewportAutoZoom: "allObjects" });
  });

  it("exposes outside-only behavior only for explicit all-objects auto zoom", () => {
    const i18n = createI18n("en-US");
    const onMapChange = vi.fn();
    const configuredWidget: PlacedWidget = {
      ...widget,
      mapViewportAutoZoom: "allObjects"
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <I18nProvider value={i18n}>
          <WorkshopMapWidgetSetup
            actions={[]}
            objectTypes={[objectType([])]}
            objectVariables={[variable]}
            pages={[{ id: "main", title: "Main" }]}
            placedWidgets={[configuredWidget]}
            selectedWidgetInstance={configuredWidget}
            widgetVariable={variable}
            onAddObjectSetVariable={vi.fn()}
            onMapChange={onMapChange}
            onWidgetVariableChange={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const outsideLabel = Array.from(container.querySelectorAll("label")).find((candidate) => (
      candidate.textContent?.includes(i18n.t("workshop.map.viewportAutoZoomOnlyWhenOutside"))
    ));
    const outsideOnly = outsideLabel?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(outsideOnly?.checked).toBe(false);
    act(() => outsideOnly?.click());
    expect(onMapChange).toHaveBeenCalledWith({
      mapViewportAutoZoomOnlyWhenOutside: true
    });
  });
});
