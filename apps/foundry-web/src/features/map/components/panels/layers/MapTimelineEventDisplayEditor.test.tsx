// @vitest-environment happy-dom

import { act, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapTimelineEventDisplay
} from "../../../model/shared/mapTypes";
import { MapTimelineEventDisplayEditor } from "./MapTimelineEventDisplayEditor";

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
  Switch: () => <input type="checkbox" />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapTimelineEventDisplayEditor", () => {
  it("offers governed object properties for categorical timeline coloring", () => {
    const onChange = vi.fn<(patch: Partial<MapTimelineEventDisplay>) => void>();
    const container = renderEditor({
      ...display(),
      color: { mode: "categorical", propertyId: "forecast" }
    }, onChange);

    const colorMode = selectForLabel(container, "Color mode");
    expect([...colorMode.options].map((option) => option.value)).toEqual([
      "fixed",
      "categorical",
      "continuous"
    ]);
    const colorProperty = selectForLabel(container, "Property");
    expect([...colorProperty.options].map((option) => option.value)).toEqual([
      "observedAt",
      "forecast",
      "severity",
      "rainfall"
    ]);

    act(() => {
      colorProperty.value = "severity";
      colorProperty.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({
      color: { mode: "categorical", propertyId: "severity" }
    });
  });

  it("resolves the governed numeric domain before enabling continuous color", () => {
    const onChange = vi.fn<(patch: Partial<MapTimelineEventDisplay>) => void>();
    const container = renderEditor(display(), onChange);
    const colorMode = selectForLabel(container, "Color mode");

    act(() => {
      colorMode.value = "continuous";
      colorMode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onChange).toHaveBeenLastCalledWith({
      color: {
        mode: "continuous",
        propertyId: "rainfall",
        min: 0,
        max: 100,
        startColor: "#2d72d2",
        endColor: "#f29d49"
      }
    });
  });
});

function renderEditor(
  timelineDisplay: MapTimelineEventDisplay,
  onChange: (patch: Partial<MapTimelineEventDisplay>) => void
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapTimelineEventDisplayEditor
        display={timelineDisplay}
        layer={layer(timelineDisplay)}
        onChange={onChange}
        onRemove={vi.fn()}
        propertyDomains={{ ["weather\u0000rainfall"]: [0, 100] }}
        propertyDomainResolver={vi.fn(async () => [0, 100] as const)}
        propertyDomainsLoading={false}
        removable
      />
    </I18nProvider>
  ));
  return container;
}

function display(): MapTimelineEventDisplay {
  return {
    id: "weather-events",
    type: "timeline-event",
    visible: true,
    shape: "diamond",
    timePropertyId: "observedAt",
    color: { mode: "fixed" }
  };
}

function layer(timelineDisplay: MapTimelineEventDisplay): MapLayerState {
  return {
    id: "weather",
    name: "Weather observations",
    objectType: {
      id: "WeatherObservation",
      properties: [
        { id: "observedAt", label: "Observed at", type: "datetime" },
        { id: "forecast", label: "Forecast", type: "string" },
        { id: "severity", label: "Severity", type: "string" },
        { id: "rainfall", label: "Rainfall", type: "double" }
      ]
    } as unknown as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: { opacity: 0.9, displays: [timelineDisplay] }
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
