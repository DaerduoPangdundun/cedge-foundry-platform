// @vitest-environment happy-dom

import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkshopDraftPayload, WorkshopWidgetInstance } from "#shared/workshop";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import { WorkshopCanonicalMapPreview } from "./WorkshopCanonicalMapPreview";
import type { WorkshopMapWidget } from "./WorkshopMapWidget";

type MapProps = ComponentProps<typeof WorkshopMapWidget>;
let capturedMapProps: MapProps | undefined;

vi.mock("./WorkshopMapWidget", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    WorkshopMapWidget: (props: MapProps) => {
      capturedMapProps = props;
      return React.createElement("div", { "data-testid": "map" });
    }
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  capturedMapProps = undefined;
  document.body.replaceChildren();
});

describe("Workshop canonical Map preview", () => {
  it("binds canonical temporal variables bidirectionally into the live Map runtime", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onValueOutput = vi.fn();
    const onObjectOutput = vi.fn();
    const onEvent = vi.fn();
    const timestamp = "2026-01-01T00:01:00.000Z";
    act(() => root.render(<WorkshopCanonicalMapPreview
      module={moduleFixture()}
      onLayerObjectOutput={() => undefined}
      onObjectOutput={onObjectOutput}
      onEvent={onEvent}
      onValueOutput={onValueOutput}
      projectId="project"
      runtimeObjectSets={{
        objects: runtimeObjectSet(record()),
        follow: runtimeObjectSet(record()),
      }}
      runtimeValues={{
        drawn: { type: "FeatureCollection", features: [] },
        selectedShape: { type: "FeatureCollection", features: [] },
        viewport: { west: 103, south: 1, east: 104, north: 2 },
        selected: timestamp,
        windowStart: "2026-01-01T00:00:00.000Z",
        windowEnd: "2026-01-01T00:02:00.000Z",
        playing: true,
        pauses: [timestamp]
      }}
      widget={widgetFixture()}
    />));

    expect(capturedMapProps?.timeline).toMatchObject({
      enabled: true,
      selectedTime: Date.parse(timestamp),
      timeWindow: {
        start: Date.parse("2026-01-01T00:00:00.000Z"),
        end: Date.parse("2026-01-01T00:02:00.000Z")
      },
      playing: true,
      autoPauseAt: [Date.parse(timestamp)],
      timeSettings: { timeZone: "utc", timeFormat: "24-hour" }
    });
    expect(capturedMapProps?.viewportFollowObjects).toEqual([record()]);
    expect(JSON.parse(capturedMapProps?.drawingShapesOutput ?? "")).toMatchObject({
      type: "FeatureCollection"
    });
    expect(JSON.parse(capturedMapProps?.drawingSelectedShapeOutput ?? "")).toMatchObject({
      type: "FeatureCollection"
    });
    expect(JSON.parse(capturedMapProps?.viewportBoundsOutput ?? "")).toEqual({
      west: 103,
      south: 1,
      east: 104,
      north: 2
    });

    capturedMapProps?.timeline?.onSelectedTimeChange?.(Date.parse(timestamp));
    capturedMapProps?.timeline?.onTimeWindowChange?.({
      start: Date.parse("2026-01-01T00:00:00.000Z"),
      end: Date.parse("2026-01-01T00:02:00.000Z")
    });
    capturedMapProps?.timeline?.onTimeWindowChange?.(null);
    capturedMapProps?.timeline?.onPlayingChange?.(false);
    capturedMapProps?.timeline?.onPlaybackPositionChange?.(1234);
    capturedMapProps?.onDrawingShapesOutputChange?.("drawn-output");
    capturedMapProps?.onDrawingSelectedShapeOutputChange?.("selected-output");
    capturedMapProps?.onViewportBoundsOutputChange?.("viewport-output");
    capturedMapProps?.onDrawnShapeChange?.();
    expect(onValueOutput).toHaveBeenCalledWith("selected_time", expect.objectContaining({
      __workshopTemporalTimestamp: true,
      timestamp: Date.parse(timestamp)
    }));
    expect(onValueOutput).toHaveBeenCalledWith("playback_state", false);
    expect(onValueOutput).toHaveBeenCalledWith("playback_position", 1234);
    expect(onValueOutput).toHaveBeenCalledWith("drawn_shapes", "drawn-output");
    expect(onValueOutput).toHaveBeenCalledWith("selected_shapes", "selected-output");
    expect(onValueOutput).toHaveBeenCalledWith("viewport_bounds", "viewport-output");
    expect(onValueOutput).toHaveBeenCalledWith("time_window_start", null);
    expect(onValueOutput).toHaveBeenCalledWith("time_window_end", null);
    expect(onEvent).toHaveBeenCalledWith("drawn_shapes_change");

    capturedMapProps?.onObjectSelect("vessel", "Vessel");
    expect(onObjectOutput).toHaveBeenCalledWith("selected_objects", [
      expect.objectContaining({ objectId: "vessel", objectTypeId: "Vessel" })
    ]);
    capturedMapProps?.onObjectsSelect?.([record()]);
    capturedMapProps?.onPlatformObjectSelect?.({
      objectId: "overlay-vessel",
      objectTypeId: "Vessel",
      properties: {},
      displayName: "Overlay vessel"
    });
    expect(onEvent).toHaveBeenCalledWith("selection_change");
    expect(onObjectOutput).toHaveBeenCalledWith("selected_objects", [
      expect.objectContaining({ objectId: "overlay-vessel", objectTypeId: "Vessel" })
    ]);
    expect(capturedMapProps?.onTransitionToFullMap).toBeTypeOf("function");
    act(() => root.unmount());
  });

  it("publishes configured per-layer selections to their bound ObjectSet", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onLayerVariableOutput = vi.fn();
    const onEvent = vi.fn();
    const widget = widgetFixture();
    widget.configuration.mapObjectLayers = [{
      id: "vessels-layer",
      name: "Vessels",
      inputObjectSetVariableId: "objects",
      selectedObjectsVariableId: "layerSelected",
      displays: [{ id: "point", kind: "point" }]
    }];
    const selectedVariable = {
      id: "layerSelected",
      name: "Layer selected",
      type: { kind: "object_set" as const, objectTypeIds: ["Vessel"] },
      definition: { kind: "widget_output" as const, widgetId: "map", outputId: "selected_objects" }
    };
    const module = moduleFixture();
    module.variables.push(selectedVariable);
    act(() => root.render(<WorkshopCanonicalMapPreview
      module={module}
      onLayerObjectOutput={() => undefined}
      onLayerVariableOutput={onLayerVariableOutput}
      onEvent={onEvent}
      onObjectOutput={() => undefined}
      onValueOutput={() => undefined}
      projectId="project"
      runtimeObjectSets={{ objects: runtimeObjectSet(record()) }}
      runtimeValues={{}}
      widget={widget}
    />));

    capturedMapProps?.onLayerObjectsSelect?.("vessels-layer", [record()]);
    expect(onLayerVariableOutput).toHaveBeenCalledWith("layerSelected", [
      expect.objectContaining({ objectId: "vessel", objectTypeId: "Vessel" })
    ]);
    expect(onEvent).toHaveBeenCalledWith("selection_change");
    act(() => root.unmount());
  });

  it("passes object set filter inputs into the local Map renderer", () => {
    const module = moduleFixture();
    module.variables.push({
      id: "filter",
      name: "Filter",
      type: { kind: "object_set_filter", objectTypeIds: ["Vessel"] },
      definition: { kind: "object_set_filter", objectTypeIds: ["Vessel"] }
    });
    const widget = widgetFixture();
    widget.inputs.filter = { variableId: "filter" };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<WorkshopCanonicalMapPreview
      module={module}
      onLayerObjectOutput={() => undefined}
      onObjectOutput={() => undefined}
      onValueOutput={() => undefined}
      projectId="project"
      runtimeObjectSets={{ objects: runtimeObjectSet(record()) }}
      runtimeValues={{ filter: { kind: "property_presence", propertyIds: ["region"] } }}
      widget={widget}
    />));

    expect(capturedMapProps?.objectFilters).toEqual([{
      objectTypeId: "Vessel",
      propertyPresence: ["region"]
    }]);
    act(() => root.unmount());
  });
});

function runtimeObjectSet(runtimeRecord: WorkshopRuntimeObject) {
  return {
    objectTypeId: runtimeRecord.objectTypeId,
    records: [runtimeRecord],
    total: 1,
    totalMode: "exact" as const,
    hasMore: false,
    source: { kind: "widget_materialized" as const },
  };
}

function moduleFixture(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "module",
    name: "Module",
    variables: [{
      id: "objects",
      name: "Objects",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel"] }
    }],
    widgets: [],
    layout: { pages: [], overlays: [] },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false }
    }
  };
}

function widgetFixture(): WorkshopWidgetInstance {
  return {
    id: "map",
    kind: "map",
    name: "Map",
    inputs: {
      objects: { variableId: "objects" },
      drawn_shapes: { variableId: "drawn" },
      selected_shapes: { variableId: "selectedShape" },
      viewport_bounds: { variableId: "viewport" },
      selected_time: { variableId: "selected" },
      time_window_start: { variableId: "windowStart" },
      time_window_end: { variableId: "windowEnd" },
      playback_state: { variableId: "playing" },
      auto_pause_at: { variableId: "pauses" },
      viewport_follow_objects: { variableId: "follow" }
    },
    outputs: {
      selected_objects: { variableId: "selectedObjects" },
      drawn_shapes: { variableId: "drawn" },
      selected_shapes: { variableId: "selectedShape" },
      viewport_bounds: { variableId: "viewport" },
      playback_position: { variableId: "position" }
    },
    configuration: {
      timelineEnabled: true,
      timeZone: "utc",
      timeFormat: "24-hour",
      mapTransitionToFullMapEnabled: true
    }
  };
}

function record(): WorkshopRuntimeObject {
  return {
    id: "vessel",
    objectTypeId: "Vessel",
    title: "Vessel",
    properties: {},
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}
