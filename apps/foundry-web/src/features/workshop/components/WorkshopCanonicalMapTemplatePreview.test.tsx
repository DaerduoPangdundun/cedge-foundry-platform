// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "#shared/projects";
import type { WorkshopDraftPayload, WorkshopWidgetInstance } from "#shared/workshop";
import type { MapAppProps } from "../../map/app/mapAppShell";
import { MAP_RESOURCE_SCHEMA_VERSION } from "../../map/model/resource/mapResource";
import { defaultMapSettings } from "../../map/model/settings/mapSettings";
import { WorkshopCanonicalMapTemplatePreview } from "./WorkshopCanonicalMapTemplatePreview";
import type { WorkshopRuntimeObjectSets } from "../workshopTypes";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";

let capturedProps: MapAppProps | undefined;
const { loadMapResource, loadMapSavedObjectSetPage } = vi.hoisted(() => ({
  loadMapResource: vi.fn(),
  loadMapSavedObjectSetPage: vi.fn()
}));

vi.mock("../../map/app/MapApp", () => ({
  MapApp: (props: MapAppProps) => {
    capturedProps = props;
    return <div data-testid="embedded-map" />;
  }
}));

vi.mock("../../map/runtime/services/mapResourceService", () => ({
  loadMapResource,
  loadMapSavedObjectSetPage
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  capturedProps = undefined;
  loadMapResource.mockReset();
  document.body.replaceChildren();
});

describe("Workshop canonical Map Template preview", () => {
  it("loads an active project template and binds its parameters into the full Map runtime", async () => {
    loadMapResource.mockResolvedValue({
      resource: {
        resourceId: "template",
        projectId: "project",
        name: "Template",
        kind: "map",
        resourceType: MAP_TEMPLATE_RESOURCE_TYPE,
        status: "active",
        icon: "map",
        createdAt: "",
        createdBy: "",
        updatedAt: "",
        updatedBy: "",
        tags: [],
        metadata: { mapTemplate: template() }
      }
    });
    const onObjectOutput = vi.fn();
    const onValueOutput = vi.fn();
    const onEvent = vi.fn();
    const onMapCreatedAction = vi.fn();
    const onDrawingChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<WorkshopCanonicalMapTemplatePreview
        module={moduleFixture()}
        onDrawingChange={onDrawingChange}
        onEvent={onEvent}
        onMapCreatedAction={onMapCreatedAction}
        onObjectOutput={onObjectOutput}
        onValueOutput={onValueOutput}
        projectId="project"
        runtimeObjectSets={runtimeObjectSetsFixture()}
        runtimeValues={{
          radius: 12.5,
          override: "saved-map",
          refresh: "v2",
          drawn: JSON.stringify({ type: "FeatureCollection", features: [] }),
          selected: JSON.stringify({ type: "FeatureCollection", features: [] }),
          viewport: JSON.stringify({ west: 103, south: 1, east: 104, north: 2 }),
          selectedTime: { __workshopTemporalTimestamp: true, timestamp: 1_700_000_000_000 },
          windowStart: { __workshopTemporalTimestamp: true, timestamp: 1_700_000_000_000 },
          windowEnd: { __workshopTemporalTimestamp: true, timestamp: 1_700_000_060_000 },
          playing: true,
          autoPause: ["2023-11-14T22:13:20.000Z", "2023-11-14T22:14:20.000Z"]
        }}
        widget={widgetFixture()}
      />);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await act(async () => vi.waitFor(() => {
      if (!capturedProps) throw new Error(`Embedded Map not rendered: ${container.textContent}`);
    }, { timeout: 10_000 }));

    expect(loadMapResource).toHaveBeenCalledWith("project", "template", expect.any(AbortSignal));
    expect(capturedProps).toMatchObject({
      embedded: true,
      preferredProjectId: "project",
      resourceBinding: {
        projectId: "project",
        resourceId: "saved-map",
        resourceType: "runtime-map"
      },
      suppliedTemplateParameterValues: {
        vessels: { kind: "object-set-rid", objectSetRid: "saved-vessels" },
        radius: 12.5
      },
      embeddedOptions: {
        showHistogram: true,
        showLegendPanel: true,
      showLayersPanel: true,
        showTimelinePanel: true,
        saving: { enabled: true, defaultResourceName: "Generated Map", defaultFolderId: "folder-ops" }
      },
      actionParameterDefaults: {
        inspect: { radius: "12.5" }
      },
      availableActionIds: ["inspect"]
    });
    expect(capturedProps?.drawingShapesInput).toContain("FeatureCollection");
    expect(capturedProps?.selectedDrawingInput).toContain("FeatureCollection");
    expect(capturedProps?.viewportBoundsInput).toEqual({ west: 103, south: 1, east: 104, north: 2 });
    expect(capturedProps?.selectedTimeInput).toBe(1_700_000_000_000);
    expect(capturedProps?.timeWindowInput).toEqual({ start: 1_700_000_000_000, end: 1_700_000_060_000 });
    expect(capturedProps?.playbackStateInput).toBe(true);
    expect(capturedProps?.autoPauseAt).toEqual([1_700_000_000_000, 1_700_000_060_000]);
    expect(capturedProps?.viewportFollowObjects).toEqual([{ objectId: "follow-1", objectTypeId: "Vessel" }]);
    expect(capturedProps?.viewportAutoZoom).toBe("objectSet");
    expect(capturedProps?.viewportAutoZoomObjects).toEqual([{ objectId: "follow-1", objectTypeId: "Vessel" }]);
    expect(capturedProps?.viewportAutoZoomOnlyWhenOutside).toBe(true);
    expect(capturedProps?.embeddedObjectFilters).toEqual([{ objectTypeId: "Vessel", objectIds: ["filter-1"] }]);
    capturedProps?.onSelectedObjectsChange?.([record("selected")]);
    capturedProps?.onVisibleObjectsChange?.([record("visible")]);
    capturedProps?.onMapCreated?.({ resourceId: "created-map" } as never);
    capturedProps?.onActionApplied?.({} as never);
    capturedProps?.onDrawingsChange?.([
      { id: "drawing-1", shape: "point", coordinates: [[103, 1]] },
      { id: "drawing-2", shape: "point", coordinates: [[104, 2]] }
    ]);
    capturedProps?.onDrawingChange?.({ id: "drawing-1", shape: "point", coordinates: [[103, 1]] });
    capturedProps?.onSelectedDrawingChange?.({ id: "drawing-1", shape: "point", coordinates: [[103, 1]] });
    capturedProps?.onSelectedDrawingChange?.(null);
    capturedProps?.onViewportBoundsChange?.({ west: 103, south: 1, east: 104, north: 2 });
    capturedProps?.onSelectedTimeChange?.(1_700_000_000_000);
    capturedProps?.onTimeWindowChange?.({ start: 1_700_000_000_000, end: 1_700_000_060_000 });
    capturedProps?.onPlaybackPositionChange?.(1_700_000_030_000);
    expect(onObjectOutput).toHaveBeenCalledWith("selected_objects", [record("selected")]);
    expect(onObjectOutput).toHaveBeenCalledWith("visible_objects", [record("visible")]);
    expect(onValueOutput).toHaveBeenCalledWith("saved_map_rid", "created-map");
    expect(onMapCreatedAction).toHaveBeenCalledWith("created-map");
    expect(onValueOutput).toHaveBeenCalledWith("drawn_shapes", expect.stringContaining("drawing-2"));
    expect(onValueOutput).toHaveBeenCalledWith("viewport_bounds", JSON.stringify({
      west: 103,
      south: 1,
      east: 104,
      north: 2
    }));
    expect(onValueOutput).toHaveBeenCalledWith("selected_time", {
      __workshopTemporalTimestamp: true,
      timestamp: 1_700_000_000_000
    });
    expect(onValueOutput).toHaveBeenCalledWith("playback_position", 1_700_000_030_000);
    expect(onDrawingChange).toHaveBeenCalledWith({
      id: "drawing-1",
      shape: "point",
      coordinates: [[103, 1]]
    });
    expect(onEvent).toHaveBeenCalledWith("drawn_shapes_change");
    expect(onEvent).toHaveBeenCalledWith("viewport_bounds_change");
    expect(onEvent).toHaveBeenCalledWith("selected_time_change");
    expect(onEvent).toHaveBeenCalledWith("time_window_change");
    expect(onEvent).toHaveBeenCalledWith("action_applied");
    expect(onEvent).toHaveBeenCalledWith("selected_shapes_change");
    expect(onValueOutput).toHaveBeenCalledWith("selected_shapes", JSON.stringify({
      type: "FeatureCollection",
      features: []
    }));
    act(() => root.unmount());
  }, 15_000);

  it("fails closed when a configured template belongs to another project", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopCanonicalMapTemplatePreview
          module={moduleFixture()}
          onObjectOutput={() => undefined}
          onValueOutput={() => undefined}
          projectId="project"
          runtimeObjectSets={{}}
          runtimeValues={{}}
          widget={{
            ...widgetFixture(),
            configuration: { ...widgetFixture().configuration, mapTemplateProjectId: "other-project" }
          }}
        />
      </I18nProvider>
    ));
    expect(container.textContent).toContain("active Workshop project");
    expect(loadMapResource).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("translates an object set filter runtime value into embedded Map predicates", async () => {
    loadMapResource.mockResolvedValue({
      resource: {
        resourceId: "template",
        projectId: "project",
        name: "Template",
        kind: "map",
        resourceType: MAP_TEMPLATE_RESOURCE_TYPE,
        status: "active",
        icon: "map",
        createdAt: "",
        createdBy: "",
        updatedAt: "",
        updatedBy: "",
        tags: [],
        metadata: { mapTemplate: template() }
      }
    });
    const module = moduleFixture();
    module.variables.push({
      id: "filter",
      name: "Filter",
      type: { kind: "object_set_filter", objectTypeIds: ["Vessel"] },
      definition: { kind: "object_set_filter", objectTypeIds: ["Vessel"] }
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<WorkshopCanonicalMapTemplatePreview
        module={module}
        onObjectOutput={() => undefined}
        onValueOutput={() => undefined}
        projectId="project"
        runtimeObjectSets={{}}
        runtimeValues={{
          filter: {
            kind: "property_presence",
            propertyIds: ["region"]
          }
        }}
        widget={{
          ...widgetFixture(),
          inputs: { ...widgetFixture().inputs, filter: { variableId: "filter" } }
        }}
      />);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await act(async () => vi.waitFor(() => {
      if (!capturedProps) throw new Error("Embedded Map not rendered");
    }, { timeout: 10_000 }));
    expect(capturedProps?.embeddedObjectFilters).toEqual([{
      objectTypeId: "Vessel",
      propertyPresence: ["region"]
    }]);
    act(() => root.unmount());
  }, 15_000);
});

function moduleFixture(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "module",
    name: "Module",
    variables: [{
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: {
        kind: "ontology_object_set",
        objectTypeIds: ["Vessel"],
        savedObjectSetId: "saved-vessels"
      }
    }, {
      id: "radius",
      name: "Radius",
      type: { kind: "numeric" },
      definition: { kind: "static", value: 12.5 }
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
      drawn_shapes: { variableId: "drawn" },
      selected_shapes: { variableId: "selected" },
      viewport_bounds: { variableId: "viewport" },
      selected_time: { variableId: "selectedTime" },
      time_window_start: { variableId: "windowStart" },
      time_window_end: { variableId: "windowEnd" },
      playback_state: { variableId: "playing" },
      filter: { variableId: "filter" },
      auto_pause_at: { variableId: "autoPause" },
      viewport_follow_objects: { variableId: "follow" }
    },
    outputs: {},
    configuration: {
      mapLayerConfigurationMode: "template",
      mapTemplateProjectId: "project",
      mapTemplateResourceId: "template",
      mapTemplateParameterBindings: { vessels: "vessels", radius: "radius" },
      mapOverrideResourceVariableId: "override",
      mapTemplateRefreshVariableId: "refresh",
      mapShowHistogram: true,
      mapShowLayersPanel: true,
      mapShowTemplateLayersPanel: true,
      mapShowSeriesPanel: true,
      mapViewportAutoZoom: "objectSet",
      mapViewportAutoZoomObjectSetVariableId: "follow",
      mapViewportAutoZoomOnlyWhenOutside: true,
      mapSavingEnabled: true,
      mapDefaultResourceName: "Generated Map",
      mapDefaultFolderId: "folder-ops",
      mapAvailableActionIds: ["inspect"],
      mapActionParameterBindings: { inspect: { radius: "radius" } },
      mapCreatedActionId: "inspect",
      mapCreatedActionSavedMapRidParameterId: "savedMapRid"
    }
  };
}

function runtimeObjectSetsFixture(): WorkshopRuntimeObjectSets {
  return {
    follow: {
      objectTypeId: "Vessel",
      records: [{
        id: "follow-1",
        objectTypeId: "Vessel",
        title: "Follow vessel",
        properties: {},
        createdAt: ""
      }],
      total: 1,
      totalMode: "exact",
      hasMore: false,
      source: { kind: "widget_materialized" }
    },
    filter: {
      objectTypeId: "Vessel",
      records: [{
        id: "filter-1",
        objectTypeId: "Vessel",
        title: "Filtered vessel",
        properties: {},
        createdAt: ""
      }],
      total: 1,
      totalMode: "exact",
      hasMore: false,
      source: { kind: "widget_materialized" }
    }
  };
}

function template() {
  return {
    schemaVersion: 1,
    mapState: {
      schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
      viewport: { latitude: 0, longitude: 0, zoom: 1 },
      layers: [{
        id: "vessels-layer",
        objectTypeId: "Vessel",
        visible: true,
        locked: false,
        color: "#137cbd",
        includedObjectIds: []
      }],
      drawings: [],
      annotations: [],
      settings: defaultMapSettings
    },
    layers: [{ layerId: "vessels-layer", objectTypeId: "Vessel", mode: "styling" }],
    parameters: [{
      id: "vessels",
      name: "Vessels",
      type: "object",
      objectTypeId: "Vessel",
      layerId: "vessels-layer",
      required: true
    }, {
      id: "radius",
      name: "Radius",
      type: "double",
      required: true
    }],
    searchArounds: [],
    interface: { flyToObjects: true, timelineOpen: false }
  };
}

function record(id: string) {
  return {
    objectId: id,
    objectTypeId: "Vessel",
    displayName: id,
    properties: {}
  };
}
