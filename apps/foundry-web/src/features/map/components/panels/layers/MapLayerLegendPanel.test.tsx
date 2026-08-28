// @vitest-environment happy-dom

import {
  act,
  type HTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapLayerStyle,
  MapLayerStyleUpdate
} from "../../../model/shared/mapTypes";
import { MapLayerLegendPanel } from "./MapLayerLegendPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon: _icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) => (
    <span {...props} />
  )
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapLayerLegendPanel", () => {
  it("controls legend title and entries without toggling the map layer", () => {
    const onStyleChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapLayerLegendPanel
          layer={layer()}
          onStyleChange={onStyleChange}
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Legend settings");
    expect(container.textContent).toContain("Show layer in legend");
    expect(container.textContent).toContain("Color");
    expect(container.textContent).toContain("Preview");
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    expect([...checkboxes].every((checkbox) => checkbox.checked)).toBe(true);

    act(() => checkboxes[0]!.click());
    const titleUpdate = onStyleChange.mock.calls[0]![1] as MapLayerStyleUpdate;
    expect(resolveUpdate(titleUpdate, layer().style)).toEqual({
      legend: { visible: false, hiddenEntryIds: [] }
    });

    act(() => checkboxes[1]!.click());
    const entryUpdate = onStyleChange.mock.calls[1]![1] as MapLayerStyleUpdate;
    expect(resolveUpdate(entryUpdate, layer().style)).toEqual({
      legend: { visible: true, hiddenEntryIds: ["color"] }
    });
    expect(onStyleChange.mock.calls.every(([layerId]) => layerId === "vessels")).toBe(true);
  });
});

function resolveUpdate(
  update: MapLayerStyleUpdate,
  current: MapLayerStyle
): Partial<MapLayerStyle> {
  return typeof update === "function" ? update(current) : update;
}

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      label: "Vessel",
      properties: []
    } as unknown as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: {
      opacity: 0.92,
      displays: [{
        id: "circle-1",
        type: "circle",
        visible: true,
        radius: 7
      }],
      color: { mode: "fixed" },
      legend: { visible: true, hiddenEntryIds: [] }
    }
  };
}
