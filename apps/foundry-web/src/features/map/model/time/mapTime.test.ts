import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState } from "../shared/mapTypes";
import {
  clampMapSelectedTime,
  mapTimeBindingGroups,
  mapTimeAtPosition,
  mapTimeBindings,
  mapTimeExtentFromPositions,
  mapTimeExtentFromInputValues,
  mapTimeExtent,
  mapTimeFilteredObjectKeys,
  mapTimeFilteredPointKeys,
  mapPlaybackExtent,
  mapRecordTimeSpans,
  MAP_ONTOLOGY_EVENT_DISPLAY_ID,
  mapTimeSelectionForRange,
  mapTimelineEntryInViewport,
  mapTimelineEntries,
  nextMapPlaybackStep,
  nextMapPlaybackTime,
  panMapTimeExtent,
  reconcileMapSelectedTime,
  reconcileMapTimeRange,
  type MapTimeBinding,
  zoomMapTimeExtent
} from "./mapTime";

function layer(): MapLayerState {
  return {
    id: "layer-weather",
    name: "Weather observations",
    objectType: {
      id: "WeatherObservation",
      properties: [
        { id: "observedAt", label: "Observed at", type: "datetime" },
        { id: "stationName", label: "Station", type: "string" }
      ]
    } as MapLayerState["objectType"],
    records: [
      {
        objectTypeId: "WeatherObservation",
        objectId: "obs-2",
        displayName: "Second observation",
        properties: { observedAt: "2026-07-24T02:00:00.000Z" }
      },
      {
        objectTypeId: "WeatherObservation",
        objectId: "obs-1",
        properties: { observedAt: "2026-07-24T01:00:00.000Z" }
      },
      {
        objectTypeId: "WeatherObservation",
        objectId: "invalid",
        properties: { observedAt: "not-a-date" }
      }
    ],
    points: [
      {
        id: "point-1",
        objectTypeId: "WeatherObservation",
        objectId: "obs-1",
        displayName: "First observation",
        bindingId: "reported-position",
        latitude: 1.3,
        longitude: 103.8
      },
      {
        id: "point-2",
        objectTypeId: "WeatherObservation",
        objectId: "obs-2",
        displayName: "Second observation",
        bindingId: "reported-position",
        latitude: 1.31,
        longitude: 103.81
      }
    ],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: {
      ...defaultMapLayerStyle,
      displays: [
        ...defaultMapLayerStyle.displays,
        {
          id: "observed-events",
          type: "timeline-event",
          visible: true,
          timePropertyId: "observedAt",
          shape: "diamond"
        }
      ]
    }
  };
}

describe("map time model", () => {
  it("builds one timeline binding only from an explicit breadcrumb display", () => {
    const trackLayer: MapLayerState = {
      ...layer(),
      id: "layer-vessel",
      objectType: {
        id: "Vessel",
        properties: [],
        spatial: {
          pointBindings: [],
          trackBindings: [{
            bindingId: "reported-track",
            latitudeTimeSeriesPropertyId: "latitudeSeries",
            longitudeTimeSeriesPropertyId: "longitudeSeries"
          }]
        },
        timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }]
      } as unknown as MapLayerState["objectType"],
      records: [{
        objectTypeId: "Vessel",
        objectId: "vessel-1",
        displayName: "Vessel 1",
        properties: {},
        timeSeries: {
          properties: {
            latitudeSeries: [
              { timestamp: "2026-07-24T01:00:00.000Z", value: 1.3 },
              { timestamp: "2026-07-24T02:00:00.000Z", value: 1.4 }
            ],
            longitudeSeries: [
              { timestamp: "2026-07-24T01:00:00.000Z", value: 103.8 },
              { timestamp: "2026-07-24T02:00:00.000Z", value: 103.9 }
            ],
            speed: [
              { timestamp: "2026-07-24T01:00:00.000Z", value: 0 },
              { timestamp: "2026-07-24T02:00:00.000Z", value: 10 }
            ]
          }
        }
      }],
      points: [],
      style: {
        opacity: 0.9,
        displays: [
          {
            id: "track-line",
            type: "track-line",
            visible: true,
            trackBindingId: "reported-track",
            interpolationMode: "linear",
            maxTimeGapSeconds: 7200,
            width: 2,
            radius: 4
          },
          {
            id: "track-breadcrumb",
            type: "track-breadcrumb",
            visible: true,
            trackBindingId: "reported-track",
            interpolationMode: "linear",
            maxTimeGapSeconds: 7200,
            width: 2,
            radius: 4,
            color: {
              mode: "time-series",
              propertyId: "speed",
              min: 0,
              max: 10,
              startColor: "#000000",
              endColor: "#ffffff"
            }
          },
          {
            id: "track-icon",
            type: "icon",
            visible: true,
            radius: 8,
            radiusStyle: { mode: "fixed" },
            geometrySource: {
              type: "track",
              bindingId: "reported-track",
              interpolationMode: "linear",
              maxTimeGapSeconds: 7200
            },
            shape: "none",
            iconSource: { type: "object-default" },
            rotation: { mode: "automatic" },
            loadingMethod: "tile",
            label: {
              visibility: "hidden",
              presentation: "minimal",
              rows: [{ type: "display-name" }],
              enableHeader: false,
              showMissingData: false
            },
            cluster: {
              enabled: false,
              radius: 50,
              maxZoom: 14,
              aggregation: "count",
              colorByValue: false,
              radiusByValue: true
            }
          },
          {
            id: "track-heatmap",
            type: "heatmap",
            visible: true,
            intensity: 1,
            radius: 24,
            geometrySource: {
              type: "track",
              bindingId: "reported-track",
              interpolationMode: "linear",
              maxTimeGapSeconds: 7200
            }
          }
        ]
      }
    };
    const bindings = mapTimeBindings([trackLayer]);
    expect(bindings).toEqual([expect.objectContaining({
      shape: "track",
      trackBindingId: "reported-track"
    })]);
    const entries = mapTimelineEntries([trackLayer], bindings);
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.color).sort()).toEqual(["#000000", "#ffffff"]);
    expect(entries.map((entry) => entry.coordinate)).toEqual([
      [103.8, 1.3],
      [103.9, 1.4]
    ]);
    expect(mapTimeExtent(entries)).toEqual({
      start: Date.parse("2026-07-24T01:00:00.000Z"),
      end: Date.parse("2026-07-24T02:00:00.000Z")
    });
  });

  it("determines breadcrumb visibility across wrapped map bounds", () => {
    const entry = {
      id: "breadcrumb",
      bindingId: "track",
      layerId: "vessels",
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      displayName: "Vessel 1",
      shape: "diamond" as const,
      timestamp: 1,
      endTimestamp: 1,
      isoTimestamp: "2026-07-24T01:00:00.000Z",
      endIsoTimestamp: "2026-07-24T01:00:00.000Z",
      color: "#2d72d2",
      coordinate: [-175, 1] as [number, number]
    };
    expect(mapTimelineEntryInViewport(entry, {
      west: 170,
      south: 0,
      east: -170,
      north: 2
    })).toBe(true);
    expect(mapTimelineEntryInViewport(entry, {
      west: 100,
      south: 0,
      east: 110,
      north: 2
    })).toBe(false);
    expect(mapTimelineEntryInViewport(
      { ...entry, coordinate: undefined },
      { west: 100, south: 0, east: 110, north: 2 }
    )).toBe(true);
  });

  it("discovers declared datetime bindings independently of loaded samples", () => {
    const bindings = mapTimeBindings([layer()]);
    expect(bindings).toMatchObject([{
      shape: "diamond",
      timeProperty: { id: "observedAt" }
    }]);
    const entries = mapTimelineEntries([layer()], bindings);
    expect(entries.map((entry) => entry.objectId)).toEqual(["obs-1", "obs-2"]);
    expect(entries[0]?.displayName).toBe("obs-1");
    expect(mapRecordTimeSpans(layer().records[0]!, bindings)).toEqual([{
      start: Date.parse("2026-07-24T02:00:00.000Z"),
      end: Date.parse("2026-07-24T02:00:00.000Z")
    }]);
    expect(mapTimeBindings([{ ...layer(), records: [] }])).toMatchObject([{
      shape: "diamond",
      timeProperty: { id: "observedAt" }
    }]);
  });

  it("automatically projects Ontology event metadata into the timeline", () => {
    const eventLayer: MapLayerState = {
      ...layer(),
      id: "port-call-events",
      objectType: {
        ...layer().objectType,
        event: {
          startTimePropertyId: "startedAt",
          endTimePropertyId: "endedAt"
        },
        properties: [
          { id: "startedAt", label: "Started", type: "timestamp" },
          { id: "endedAt", label: "Ended", type: "timestamp" }
        ]
      },
      records: [{
        objectTypeId: "WeatherObservation",
        objectId: "event-one",
        displayName: "Event one",
        properties: {
          startedAt: "2026-07-24T01:00:00.000Z",
          endedAt: "2026-07-24T03:00:00.000Z"
        }
      }],
      points: [],
      style: {
        ...defaultMapLayerStyle,
        displays: [...defaultMapLayerStyle.displays]
      }
    };

    const bindings = mapTimeBindings([eventLayer]);
    expect(bindings).toMatchObject([{
      displayId: MAP_ONTOLOGY_EVENT_DISPLAY_ID,
      shape: "bar",
      startProperty: { id: "startedAt" },
      endProperty: { id: "endedAt" }
    }]);
    expect(mapTimelineEntries([eventLayer], bindings)).toMatchObject([{
      objectId: "event-one",
      shape: "bar",
      isoTimestamp: "2026-07-24T01:00:00.000Z",
      endIsoTimestamp: "2026-07-24T03:00:00.000Z"
    }]);
  });

  it("uses an explicit matching timeline geometry to override the automatic event layer", () => {
    const eventLayer: MapLayerState = {
      ...layer(),
      id: "port-call-events",
      objectType: {
        ...layer().objectType,
        event: {
          startTimePropertyId: "startedAt",
          endTimePropertyId: "endedAt"
        },
        properties: [
          { id: "startedAt", label: "Started", type: "datetime" },
          { id: "endedAt", label: "Ended", type: "datetime" }
        ]
      },
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          id: "configured-event-style",
          type: "timeline-event",
          visible: true,
          shape: "bar",
          startPropertyId: "startedAt",
          endPropertyId: "endedAt"
        }]
      }
    };

    const bindings = mapTimeBindings([eventLayer]);
    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toMatchObject({
      displayId: "configured-event-style",
      shape: "bar"
    });
  });

  it("renders an Ontology event without an end property as an instant", () => {
    const instantLayer: MapLayerState = {
      ...layer(),
      objectType: {
        ...layer().objectType,
        event: { startTimePropertyId: "observedAt" }
      },
      style: {
        ...defaultMapLayerStyle,
        displays: [...defaultMapLayerStyle.displays]
      }
    };
    expect(mapTimeBindings([instantLayer])).toMatchObject([{
      displayId: MAP_ONTOLOGY_EVENT_DISPLAY_ID,
      shape: "diamond",
      timeProperty: { id: "observedAt" }
    }]);
  });

  it("groups timeline bindings by object type while preserving business names and order", () => {
    const first = {
      id: "layer-1:event-1",
      layerId: "layer-1",
      objectTypeId: "WeatherObservation",
      objectTypeName: "Weather observations",
      displayId: "event-1",
      shape: "diamond",
      timeProperty: { id: "observedAt", type: "datetime" },
      color: { mode: "fixed" }
    } as MapTimeBinding;
    const second = {
      ...first,
      id: "layer-2:event-2",
      layerId: "layer-2",
      displayId: "event-2"
    } as MapTimeBinding;
    const vessel = {
      id: "layer-3:track:reported",
      layerId: "layer-3",
      objectTypeId: "Vessel",
      objectTypeName: "Active vessels",
      displayId: "track-1",
      shape: "track",
      trackBindingId: "reported"
    } as MapTimeBinding;
    expect(mapTimeBindingGroups([first, second, vessel])).toEqual([
      {
        objectTypeId: "WeatherObservation",
        objectTypeName: "Weather observations",
        bindings: [first, second]
      },
      {
        objectTypeId: "Vessel",
        objectTypeName: "Active vessels",
        bindings: [vessel]
      }
    ]);
  });

  it("does not guess timestamp fields from names or platform metadata", () => {
    const noTemporalDeclaration = {
      ...layer(),
      objectType: {
        id: "WeatherObservation",
        properties: [{ id: "timestamp", label: "Timestamp", type: "string" }]
      } as MapLayerState["objectType"]
    };
    expect(mapTimeBindings([noTemporalDeclaration])).toEqual([]);
  });

  it("requires an explicit timeline event display", () => {
    const withoutTimelineDisplay = {
      ...layer(),
      style: defaultMapLayerStyle
    };
    expect(mapTimeBindings([withoutTimelineDisplay])).toEqual([]);
  });

  it("derives and clamps the available time extent", () => {
    const bindings = mapTimeBindings([layer()]);
    const entries = mapTimelineEntries([layer()], bindings);
    const extent = mapTimeExtent(entries);
    expect(extent).not.toBeNull();
    expect(new Date(extent!.start).toISOString()).toBe("2026-07-24T01:00:00.000Z");
    expect(new Date(extent!.end).toISOString()).toBe("2026-07-24T02:00:00.000Z");
    expect(clampMapSelectedTime(0, extent!)).toBe(extent!.start);
    expect(clampMapSelectedTime(Number.MAX_SAFE_INTEGER, extent!)).toBe(extent!.end);
  });

  it("colors timeline entries from an explicitly configured object property", () => {
    const styledLayer = layer();
    styledLayer.records = styledLayer.records.map((record, index) => ({
      ...record,
      properties: {
        ...record.properties,
        forecast: index === 0 ? "Rain" : "Clear"
      }
    }));
    styledLayer.style = {
      ...styledLayer.style,
      displays: styledLayer.style.displays.map((display) => (
        display.type === "timeline-event"
          ? {
              ...display,
              color: { mode: "categorical" as const, propertyId: "forecast" }
            }
          : display
      ))
    };
    const bindings = mapTimeBindings([styledLayer]);
    const entries = mapTimelineEntries([styledLayer], bindings);
    expect(entries).toHaveLength(2);
    expect(new Set(entries.map((entry) => entry.color)).size).toBe(2);
  });

  it("colors timeline entries across a continuous numeric property domain", () => {
    const styledLayer = layer();
    styledLayer.records = styledLayer.records.map((record, index) => ({
      ...record,
      properties: {
        ...record.properties,
        rainfall: index === 0 ? 0 : 100
      }
    }));
    styledLayer.style = {
      ...styledLayer.style,
      displays: styledLayer.style.displays.map((display) => (
        display.type === "timeline-event"
          ? {
              ...display,
              color: {
                mode: "continuous" as const,
                propertyId: "rainfall",
                min: 0,
                max: 100,
                startColor: "#000000",
                endColor: "#ffffff"
              }
            }
          : display
      ))
    };
    const entries = mapTimelineEntries([styledLayer], mapTimeBindings([styledLayer]));
    expect(entries.map((entry) => entry.color)).toEqual(expect.arrayContaining([
      "#000000",
      "#ffffff"
    ]));
  });

  it("maps timeline positions and bounded zoom or pan operations", () => {
    const available = { start: 0, end: 10_000 };
    expect(mapTimeAtPosition(25, 100, available)).toBe(2_500);
    expect(mapTimeAtPosition(-10, 100, available)).toBe(0);
    expect(mapTimeAtPosition(120, 100, available)).toBe(10_000);
    expect(mapTimeExtentFromPositions(80, 20, 100, available)).toEqual({
      start: 2_000,
      end: 8_000
    });

    const zoomed = zoomMapTimeExtent(available, available, 5_000, 0.5);
    expect(zoomed).toEqual({ start: 2_500, end: 7_500 });
    expect(panMapTimeExtent(zoomed, available, 10_000)).toEqual({
      start: 5_000,
      end: 10_000
    });
    expect(zoomMapTimeExtent(zoomed, available, 5_000, 100)).toEqual(available);
  });

  it("keeps the selected time inside a manually changed time range", () => {
    const available = { start: 0, end: 10_000 };
    expect(mapTimeSelectionForRange(
      { start: 2_000, end: 6_000 },
      available,
      9_000
    )).toEqual({
      range: { start: 2_000, end: 6_000 },
      selectedTime: 6_000
    });
    expect(mapTimeSelectionForRange(
      { start: -5_000, end: 4_000 },
      available,
      null
    )).toEqual({
      range: { start: 0, end: 9_000 },
      selectedTime: 9_000
    });
  });

  it("accepts only ordered time ranges inside the available data extent", () => {
    const available = {
      start: Date.parse("2026-07-25T00:00:00.000Z"),
      end: Date.parse("2026-07-25T04:00:00.000Z")
    };
    expect(mapTimeExtentFromInputValues(
      "2026-07-25T01:00:00.000Z",
      "2026-07-25T03:00:00.000Z",
      available
    )).toEqual({
      start: Date.parse("2026-07-25T01:00:00.000Z"),
      end: Date.parse("2026-07-25T03:00:00.000Z")
    });
    expect(mapTimeExtentFromInputValues(
      "2026-07-25T03:00:00.000Z",
      "2026-07-25T01:00:00.000Z",
      available
    )).toBeNull();
    expect(mapTimeExtentFromInputValues(
      "2026-07-24T23:00:00.000Z",
      "2026-07-25T01:00:00.000Z",
      available
    )).toBeNull();
  });

  it("advances and loops timeline playback inside the visible time range", () => {
    const extent = { start: 1_000, end: 11_000 };
    expect(nextMapPlaybackTime(2_000, 1_000, 2, extent)).toBe(4_000);
    expect(nextMapPlaybackTime(10_000, 1_000, 2, extent)).toBe(2_000);
    expect(nextMapPlaybackTime(2_000, 1_000, 0, extent)).toBe(2_000);
    expect(nextMapPlaybackTime(20_000, 1_000, 2, extent)).toBe(3_000);
  });

  it("stops at the first configured auto-pause timestamp, including after a loop", () => {
    const extent = { start: 1_000, end: 11_000 };
    expect(nextMapPlaybackStep(2_000, 2_000, 2, extent, [5_000, 9_000])).toEqual({
      timestamp: 5_000,
      autoPaused: true
    });
    expect(nextMapPlaybackStep(10_000, 2_000, 2, extent, [3_000, 8_000])).toEqual({
      timestamp: 3_000,
      autoPaused: true
    });
    expect(nextMapPlaybackStep(2_000, 500, 2, extent, [5_000])).toEqual({
      timestamp: 3_000,
      autoPaused: false
    });
  });

  it("uses the time filter as the playback loop and follows latest extent changes", () => {
    const visible = { start: 1_000, end: 11_000 };
    const filter = { start: 4_000, end: 8_000 };
    expect(mapPlaybackExtent(visible, filter)).toEqual(filter);
    expect(mapPlaybackExtent(visible, null)).toEqual(visible);
    expect(reconcileMapSelectedTime(5_000, visible, false)).toBe(5_000);
    expect(reconcileMapSelectedTime(5_000, visible, true)).toBe(11_000);
    expect(reconcileMapSelectedTime(null, visible, false)).toBe(11_000);
    expect(reconcileMapTimeRange(
      { start: 1_000, end: 6_000 },
      { start: 1_000, end: 11_000 },
      true
    )).toEqual({ start: 6_000, end: 11_000 });
    expect(reconcileMapTimeRange(
      { start: 1_000, end: 6_000 },
      { start: 1_000, end: 11_000 },
      false
    )).toEqual({ start: 1_000, end: 6_000 });
  });

  it("derives time-filtered object and point keys from configured bindings", () => {
    const currentLayer = layer();
    const bindings = mapTimeBindings([currentLayer]);
    const filter = {
      start: Date.parse("2026-07-24T00:45:00.000Z"),
      end: Date.parse("2026-07-24T01:15:00.000Z")
    };
    expect([...mapTimeFilteredObjectKeys([currentLayer], bindings, filter)]).toEqual([
      "WeatherObservation:obs-2",
      "WeatherObservation:invalid"
    ]);
    expect([...mapTimeFilteredPointKeys([currentLayer], bindings, filter)]).toEqual([
      "WeatherObservation:obs-2:reported-position"
    ]);
  });

  it("builds explicit bar spans and filters records by range overlap", () => {
    const rangedLayer: MapLayerState = {
      ...layer(),
      objectType: {
        ...layer().objectType,
        properties: [
          ...(layer().objectType.properties ?? []),
          { id: "startedAt", label: "Started at", type: "datetime" },
          { id: "endedAt", label: "Ended at", type: "datetime" }
        ]
      },
      records: [
        {
          objectTypeId: "WeatherObservation",
          objectId: "range-1",
          displayName: "Active range",
          properties: {
            startedAt: "2026-07-24T00:30:00.000Z",
            endedAt: "2026-07-24T01:30:00.000Z"
          }
        },
        {
          objectTypeId: "WeatherObservation",
          objectId: "reversed",
          properties: {
            startedAt: "2026-07-24T03:00:00.000Z",
            endedAt: "2026-07-24T02:00:00.000Z"
          }
        }
      ],
      points: [],
      style: {
        ...defaultMapLayerStyle,
        displays: [{
          id: "active-ranges",
          type: "timeline-event",
          visible: true,
          shape: "bar",
          startPropertyId: "startedAt",
          endPropertyId: "endedAt"
        }]
      }
    };
    const bindings = mapTimeBindings([rangedLayer]);
    expect(bindings).toMatchObject([{
      shape: "bar",
      startProperty: { id: "startedAt" },
      endProperty: { id: "endedAt" }
    }]);
    const entries = mapTimelineEntries([rangedLayer], bindings);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      objectId: "range-1",
      shape: "bar",
      isoTimestamp: "2026-07-24T00:30:00.000Z",
      endIsoTimestamp: "2026-07-24T01:30:00.000Z"
    });
    expect(mapTimeExtent(entries)).toEqual({
      start: Date.parse("2026-07-24T00:30:00.000Z"),
      end: Date.parse("2026-07-24T01:30:00.000Z")
    });
    expect([...mapTimeFilteredObjectKeys([rangedLayer], bindings, {
      start: Date.parse("2026-07-24T01:00:00.000Z"),
      end: Date.parse("2026-07-24T02:00:00.000Z")
    })]).toEqual(["WeatherObservation:reversed"]);
  });
});

