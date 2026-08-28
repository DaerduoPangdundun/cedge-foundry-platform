import { describe, expect, it } from "vitest";
import {
  buildSavedMapState
} from "./mapStateBuilder";
import { defaultMapSettings } from "../settings/mapSettings";

describe("saved Map state builder", () => {
  it("persists the active map-level saved style", () => {
    const state = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [],
      overlays: [],
      drawings: [],
      annotations: [],
      settings: defaultMapSettings,
      timeExtent: null,
      timelineOpen: false,
      latestTime: true,
      selectedTime: null,
      timeRange: null,
      timeFilter: null,
      savedStyles: [{ id: "style-risk", name: "Risk", layers: [] }],
      activeSavedStyleId: "style-risk"
    });

    expect(state.savedStyles).toEqual([{
      id: "style-risk",
      name: "Risk",
      layers: []
    }]);
    expect(state.activeSavedStyleId).toBe("style-risk");
  });

  it("preserves the official per-display loading method", () => {
    const saved = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [{
        id: "fleet",
        name: "Fleet",
        objectType: { id: "Vessel" } as never,
        records: [],
        points: [],
        excludedObjectIds: [],
        membershipMode: "all",
        status: "ready",
        visible: true,
        locked: false,
        color: "#137CBD",
        style: {
          opacity: 1,
          displays: [{
            id: "points",
            type: "circle" as const,
            visible: true,
            radius: 7,
            loadingMethod: "object" as const
          }]
        }
      }],
      overlays: [],
      drawings: [],
      annotations: [],
      settings: defaultMapSettings,
      timeExtent: null,
      timelineOpen: false,
      latestTime: true,
      selectedTime: null,
      timeRange: null,
      timeFilter: null
    });
    expect(saved.layers[0]?.style?.displays?.[0]).toMatchObject({
      loadingMethod: "object"
    });
  });

  it("persists a complete object-type layer as a query binding instead of hard-coded IDs", () => {
    const state = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [{
        id: "fleet",
        name: "Fleet",
        objectType: { id: "VesselPositionObservation" } as never,
        records: [{
          objectTypeId: "VesselPositionObservation",
          objectId: "imo-9392171",
          properties: {}
        }],
        points: [],
        excludedObjectIds: [],
        status: "ready",
        visible: true,
        locked: false,
        color: "#137CBD",
        style: { opacity: 1, displays: [] },
        membershipMode: "all"
      }],
      overlays: [],
      drawings: [],
      annotations: [],
      settings: defaultMapSettings,
      timeExtent: null,
      timelineOpen: false,
      latestTime: true,
      selectedTime: null,
      timeRange: null,
      timeFilter: null
    });

    expect(state.layers[0]).not.toHaveProperty("includedObjectIds");
    expect(state.layers[0]?.objectTypeId).toBe("VesselPositionObservation");
  });

  it("serializes annotations and selected time without changing their values", () => {
    const state = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [],
      overlays: [{
        projectId: "project-one",
        resourceId: "shipping-overlay",
        name: "Shipping overlay",
        tags: ["shipping"],
        visible: true,
        opacity: 0.65,
        source: { type: "geojson", data: "/api/map/overlays/shipping" },
        displays: [{
          id: "shipping-points",
          type: "circle",
          color: "#2d72d2",
          radius: 5,
          opacity: 1,
          minZoom: 0,
          maxZoom: 24
        }]
      }],
      drawings: [],
      annotations: [{
        id: "note-1",
        shape: "text",
        coordinates: [[103.8, 1.3]],
        title: "Note",
        notes: "Details",
        style: {
          visible: true,
          color: "#2d72d2",
          fillOpacity: 0.2,
          fillPolygons: true,
          lineWidth: 2,
          lineDash: "solid",
          lineMeasurement: "none",
          polygonPerimeterMeasurement: "none",
          polygonAreaMeasurement: false,
          textSize: 18,
          textOutlineColor: "#ffffff",
          textValue: "title",
          showLocationDot: true,
          showTooltips: true
        }
      }],
      settings: defaultMapSettings,
      timeExtent: { start: 1_000, end: 2_000 },
      timelineOpen: true,
      latestTime: false,
      selectedTime: 1_500,
      timeRange: { start: 1_100, end: 1_900 },
      timeFilter: null
    });
    expect(state.annotations[0]).toEqual({
      id: "note-1",
      shape: "text",
      coordinates: [[103.8, 1.3]],
      title: "Note",
      notes: "Details",
      style: {
        visible: true,
        color: "#2d72d2",
        fillOpacity: 0.2,
        fillPolygons: true,
        lineWidth: 2,
        lineDash: "solid",
        lineMeasurement: "none",
        polygonPerimeterMeasurement: "none",
        polygonAreaMeasurement: false,
        textSize: 18,
        textOutlineColor: "#ffffff",
        textValue: "title",
        showLocationDot: true,
        showTooltips: true
      }
    });
    expect(state.overlays).toEqual([{
      projectId: "project-one",
      resourceId: "shipping-overlay",
      visible: true,
      opacity: 0.65
    }]);
    expect(state.time).toMatchObject({
      timelineOpen: true,
      latest: false,
      selectedTime: new Date(1_500).toISOString(),
      rangeStart: new Date(1_100).toISOString(),
      rangeEnd: new Date(1_900).toISOString()
    });
  });

  it("persists governed time-series references without business labels or samples", () => {
    const state = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [], drawings: [], annotations: [], settings: defaultMapSettings,
      timeExtent: { start: 1_000, end: 2_000 }, timelineOpen: true,
      latestTime: false, selectedTime: 2_000, timeRange: null, timeFilter: null,
      pinnedTimeSeries: [{
        layerId: "ponds", objectTypeId: "PondSensor", objectId: "sensor-7",
        propertyId: "temperature", color: "#2d72d2", visible: true
      }]
    });
    expect(state.time?.series).toEqual([{
      layerId: "ponds", objectTypeId: "PondSensor", objectId: "sensor-7",
      propertyId: "temperature", color: "#2d72d2", visible: true
    }]);
  });

  it("does not persist invisible or degenerate annotation artifacts", () => {
    const state = buildSavedMapState({
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [],
      drawings: [],
      annotations: [{
        id: "empty-text",
        shape: "text",
        coordinates: [[103.8, 1.3]],
        title: "",
        notes: ""
      }, {
        id: "zero-area",
        shape: "rectangle",
        coordinates: [[103.8, 1.3], [103.8, 1.3]],
        title: "",
        notes: ""
      }, {
        id: "valid-rectangle",
        shape: "rectangle",
        coordinates: [[103.8, 1.3], [103.9, 1.4]],
        title: "",
        notes: ""
      }],
      settings: defaultMapSettings,
      timeExtent: null,
      timelineOpen: false,
      latestTime: true,
      selectedTime: null,
      timeRange: null,
      timeFilter: null
    });

    expect(state.annotations.map(({ id }) => id)).toEqual(["valid-rectangle"]);
  });
});
