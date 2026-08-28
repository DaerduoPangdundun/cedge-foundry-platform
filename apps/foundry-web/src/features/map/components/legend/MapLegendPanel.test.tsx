// @vitest-environment happy-dom

import {
  act,
  type HTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { MapLegendPanel } from "./MapLegendPanel";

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

describe("MapLegendPanel", () => {
  it("honors embedded initial collapse and full-size configuration", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapLegendPanel
          categoricalCountsByLayerId={{}}
          choroplethLegendsByLayerId={{}}
          functionStyleValuesByLayerId={{}}
          initiallyCollapsed
          layers={[layer()]}
          panelSize="full"
        />
      </I18nProvider>
    ));

    const panel = container.querySelector(".map-application__legend-panel");
    expect(panel?.classList.contains("is-full")).toBe(true);
    expect(panel?.classList.contains("is-collapsed")).toBe(true);
    expect(container.querySelector(".map-application__legend-content")).toBeNull();
    const expand = container.querySelector<HTMLButtonElement>('button[aria-label="Expand legend"]');
    act(() => expand?.click());
    expect(panel?.classList.contains("is-collapsed")).toBe(false);
    expect(container.querySelector(".map-application__legend-content")).not.toBeNull();
  });

  it("renders configured visible layers and supports compact collapse", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapLegendPanel
          categoricalCountsByLayerId={{}}
          choroplethLegendsByLayerId={{}}
          functionStyleValuesByLayerId={{}}
          layers={[layer()]}
        />
      </I18nProvider>
    ));

    expect(container.querySelector("aside")?.getAttribute("aria-label")).toBe("Legend");
    expect(container.textContent).toContain("Vessels");
    expect(container.textContent).toContain("Marker colored by Fixed color");

    const collapse = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse legend"]'
    );
    act(() => collapse!.click());
    expect(container.querySelector(".map-application__legend-content")).toBeNull();
    expect(container.querySelector('button[aria-label="Expand legend"]')).not.toBeNull();
  });

  it("omits layers disabled in legend settings", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapLegendPanel
          categoricalCountsByLayerId={{}}
          choroplethLegendsByLayerId={{}}
          functionStyleValuesByLayerId={{}}
          layers={[{
            ...layer(),
            style: {
              ...layer().style,
              legend: { visible: false, hiddenEntryIds: [] }
            }
          }]}
        />
      </I18nProvider>
    ));

    expect(container.querySelector("aside")).toBeNull();
  });

  it("resolves persisted Function ids through the live Function registry label", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    const valueSource = {
      type: "function" as const,
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    };
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapLegendPanel
          categoricalCountsByLayerId={{}}
          choroplethLegendsByLayerId={{}}
          functionStyleCandidates={[{
            definition: {
              id: "recommended-speed",
              title: "Recommended speed",
              version: "1.0.0"
            },
            objectInput: {
              id: "vessels",
              objectTypeId: "Vessel"
            },
            output: { id: "speedByVessel" },
            block: {
              batchCalculation: { identityPath: "objectId" }
            }
          } as MapFunctionStyleCandidate]}
          functionStyleValuesByLayerId={{}}
          layers={[{
            ...layer(),
            style: {
              ...layer().style,
              color: {
                mode: "categorical",
                valueSource,
                mapping: "automatic"
              }
            }
          }]}
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Marker colored by Recommended speed");
    expect(container.textContent).not.toContain("recommended-speed");
  });
});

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
