// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type {
  MapTimeBinding,
  MapViewportBounds
} from "../../model/time/mapTime";
import { MapTimeline, type MapTimelineProps } from "./MapTimeline";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      active: _active,
      icon: _icon,
      intent: _intent,
      minimal: _minimal,
      rightIcon: _rightIcon,
      small: _small,
      text,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & {
      active?: boolean;
      icon?: string;
      intent?: string;
      minimal?: boolean;
      rightIcon?: string;
      small?: boolean;
      text?: ReactNode;
    }) => <button {...props}>{text ?? props.children}</button>,
    HTMLSelect: ({
      minimal: _minimal,
      options,
      ...props
    }: SelectHTMLAttributes<HTMLSelectElement> & {
      minimal?: boolean;
      options: Array<{ label: string; value: number }>;
    }) => (
      <select {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    ),
    Icon: ({ icon }: { icon: string }) => React.createElement(
      "span",
      { "data-icon": icon }
    ),
    Popover: ({
      children,
      content,
      isOpen
    }: {
      children: ReactNode;
      content: ReactNode;
      isOpen?: boolean;
    }) => (
      <div data-popover="true">
        {children}
        {isOpen ? content : null}
      </div>
    )
  };
});

vi.mock("../../../../shared/foundry-model", () => ({
  propertyDisplayName: (property: { id: string; label?: string }) => property.label ?? property.id
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapTimeline", () => {
  it("collapses event rows while keeping timeline controls available", () => {
    const container = renderTimeline();
    expect(container.querySelectorAll(".map-application__timeline-row")).toHaveLength(1);

    const collapse = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse timeline"]'
    );
    expect(collapse).not.toBeNull();
    act(() => collapse!.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(
      container.querySelector(".map-application__timeline")?.classList.contains("is-collapsed")
    ).toBe(true);
    expect(container.querySelectorAll(".map-application__timeline-row")).toHaveLength(0);
    expect(container.querySelector(".map-application__timeline-control")).not.toBeNull();

    const expand = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand timeline"]'
    );
    expect(expand).not.toBeNull();
    act(() => expand!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelectorAll(".map-application__timeline-row")).toHaveLength(1);
  });

  it("moves the selected-time cursor with keyboard controls", () => {
    const onSelectedTimeChange = vi.fn();
    const container = renderTimeline(onSelectedTimeChange);
    const cursor = container.querySelector<HTMLElement>('[role="slider"]');
    expect(cursor).not.toBeNull();

    act(() => cursor!.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      key: "ArrowRight"
    })));
    expect(onSelectedTimeChange).toHaveBeenLastCalledWith(6_000);

    act(() => cursor!.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      key: "Home"
    })));
    expect(onSelectedTimeChange).toHaveBeenLastCalledWith(1_000);
  });

  it("renders governed aggregate density without object entries", () => {
    const container = renderTimeline();
    expect(
      container.querySelectorAll(".map-application__timeline-density-bucket")
    ).toHaveLength(1);
  });

  it("labels timeline rows with governed object-type metadata", () => {
    const container = renderTimeline();
    expect(container.textContent).toContain("Weather situation");
    expect(container.textContent).not.toContain("WeatherObservationObserved at");
  });

  it("fades spatial entries outside the current map viewport", () => {
    const container = renderTimeline(
      () => undefined,
      { west: 100, south: 0, east: 101, north: 2 }
    );
    expect(
      container.querySelector('button[aria-label^="Observation 1"]')
        ?.classList.contains("is-outside-viewport")
    ).toBe(true);
    expect(
      container.querySelector('button[aria-label^="Observation 2"]')
        ?.classList.contains("is-outside-viewport")
    ).toBe(false);
  });

  it("renders pinned Ontology time series and exposes governed controls", () => {
    const onSeriesRemove = vi.fn();
    const container = renderTimeline(
      () => undefined,
      null,
      {
        onSeriesRemove,
        onSeriesVisibilityToggle: () => undefined,
        series: [{
          id: "series-1",
          layerId: "layer-weather",
          objectTypeId: "WeatherObservation",
          objectId: "observation-1",
          propertyId: "temperature",
          label: "Temperature",
          objectLabel: "Station 1",
          color: "#2d72d2",
          visible: true,
          samples: [
            { timestamp: new Date(2_000).toISOString(), value: 20 },
            { timestamp: new Date(8_000).toISOString(), value: 24 }
          ]
        }]
      }
    );
    expect(container.querySelector("polyline")?.getAttribute("points")).toBeTruthy();
    expect(container.textContent).toContain("Temperature");
    const remove = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove from timeline"]'
    );
    act(() => remove!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSeriesRemove).toHaveBeenCalledWith("series-1");
  });

  it("supports governed playback state and publishes the playback position", () => {
    const onPlayingChange = vi.fn();
    const onPlaybackPositionChange = vi.fn();
    const container = renderTimeline(
      () => undefined,
      null,
      { playing: false, onPlayingChange, onPlaybackPositionChange }
    );

    expect(onPlaybackPositionChange).toHaveBeenLastCalledWith(5_000);
    const play = container.querySelector<HTMLButtonElement>('button[aria-label="Play timeline"]');
    act(() => play!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onPlayingChange).toHaveBeenLastCalledWith(true);
  });

  it("honors Workshop controls for selected-time editing and live mode", () => {
    const onSelectedTimeChange = vi.fn();
    const container = renderTimeline(
      onSelectedTimeChange,
      null,
      { selectedTimeChangeEnabled: false, liveModeToggleEnabled: false }
    );

    expect(container.querySelector('button[aria-label="Play timeline"]')).toHaveProperty("disabled", true);
    expect(container.textContent).not.toContain("View latest");
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[aria-label="Selected time"]'))
      .every((input) => input.disabled)).toBe(true);
    const cursor = container.querySelector<HTMLElement>('[role="slider"]');
    act(() => cursor!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Home" })));
    expect(onSelectedTimeChange).not.toHaveBeenCalled();
  });
});

function renderTimeline(
  onSelectedTimeChange: (timestamp: number) => void = () => undefined,
  viewportBounds: MapViewportBounds | null = null,
  overrides: Partial<MapTimelineProps> = {}
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  const extent = { start: 1_000, end: 11_000 };
  const binding = {
    id: "layer-weather:observed-events",
    layerId: "layer-weather",
    objectTypeId: "WeatherObservation",
    objectTypeName: "Weather situation",
    displayId: "observed-events",
    shape: "diamond",
    timeProperty: {
      id: "observedAt",
      label: "Observed at",
      type: "datetime"
    }
  } as unknown as MapTimeBinding;
  const rangeBinding = {
    id: "layer-weather:active-range",
    layerId: "layer-weather",
    objectTypeId: "WeatherObservation",
    objectTypeName: "Weather situation",
    displayId: "active-range",
    shape: "bar",
    startProperty: {
      id: "startedAt",
      label: "Started at",
      type: "datetime"
    },
    endProperty: {
      id: "endedAt",
      label: "Ended at",
      type: "datetime"
    }
  } as unknown as MapTimeBinding;
  document.body.append(container);
  mountedRoots.push({ container, root });

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapTimeline
          bindings={[binding, rangeBinding]}
          buckets={[{
            id: "bucket-1",
            bindingId: binding.id,
            layerId: binding.layerId,
            objectTypeId: binding.objectTypeId,
            start: 2_000,
            end: 3_000,
            count: 25,
            color: "#2d72d2"
          }]}
          entries={[
            {
              id: "entry-1",
              bindingId: binding.id,
              layerId: binding.layerId,
              objectTypeId: binding.objectTypeId,
              objectId: "observation-1",
              displayName: "Observation 1",
              shape: "diamond",
              timestamp: 5_000,
              endTimestamp: 5_000,
              isoTimestamp: new Date(5_000).toISOString(),
              endIsoTimestamp: new Date(5_000).toISOString(),
              color: "#2d72d2",
              coordinate: [103.8, 1.3]
            },
            {
              id: "entry-2",
              bindingId: rangeBinding.id,
              layerId: rangeBinding.layerId,
              objectTypeId: rangeBinding.objectTypeId,
              objectId: "observation-2",
              displayName: "Observation 2",
              shape: "bar",
              timestamp: 4_000,
              endTimestamp: 7_000,
              isoTimestamp: new Date(4_000).toISOString(),
              endIsoTimestamp: new Date(7_000).toISOString(),
              color: "#238551"
            }
          ]}
          extent={extent}
          filter={null}
          latest={false}
          onClose={() => undefined}
          onEntrySelect={() => undefined}
          onFilterChange={() => undefined}
          onLatest={() => undefined}
          onOpen={() => undefined}
          onRangeChange={() => undefined}
          onSelectedTimeChange={onSelectedTimeChange}
          open
          range={extent}
          selectedTime={5_000}
          timeSettings={{ timeZone: "local", timeFormat: "local" }}
          viewportBounds={viewportBounds}
          {...overrides}
        />
      </I18nProvider>
    );
  });

  return container;
}
