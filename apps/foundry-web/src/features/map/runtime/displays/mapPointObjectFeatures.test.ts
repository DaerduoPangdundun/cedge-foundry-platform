import { describe, expect, it } from "vitest";
import type { MapResolvedPointDisplay } from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { mapFunctionValueSourceKey } from "../../model/functions/mapFunctionStyle";
import {
  mapPointDisplayFeatureFilter,
  mapPointFeaturesBySelectionKey,
  mapPointSelectionFeatureUpdates,
  mapPointObjectFeatureCollection
} from "./mapPointObjectFeatures";
import { mapPointDisplayRadiusProperty } from "./mapPointDisplayRuntime";

describe("mapPointObjectFeatureCollection", () => {
  it("extracts the selected-time track position and automatic heading", () => {
    const display: MapResolvedPointDisplay = {
      id: "moving-vessel",
      type: "icon",
      visible: true,
      radius: 8,
      radiusStyle: { mode: "fixed" },
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      },
      shape: "none",
      iconSource: { type: "fixed", icon: "arrow-up" },
      rotation: { mode: "automatic" },
      loadingMethod: "tile",
      zoom: { min: 0, max: 24 },
      label: {
        visibility: "hidden",
        presentation: "minimal",
        rows: [{ type: "display-name" }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      },
      cluster: {
        enabled: false,
        radius: 50,
        maxZoom: 14,
        aggregation: "count",
        colorByValue: false,
        radiusByValue: true
      }
    };
    const selectedTime = Date.parse("2026-07-28T00:30:00.000Z");
    const collection = mapPointObjectFeatureCollection({
      layer: trackLayer(),
      displays: [display],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      selectedTime
    });
    expect(collection.features).toHaveLength(1);
    expect(collection.features[0]?.geometry.coordinates).toEqual([103.5, 1.5]);
    expect(collection.features[0]?.properties.bindingId).toBe("reported-track");
    expect(collection.features[0]?.properties.markerRotation).toBeGreaterThan(0);
    expect(collection.features[0]?.properties.markerRotation).toBeLessThan(90);
    expect(mapPointDisplayFeatureFilter(display.id)).toEqual([
      "==",
      ["get", "pointDisplayId"],
      "moving-vessel"
    ]);
  });

  it("produces incremental selection updates without rebuilding the collection", () => {
    const collection = mapPointObjectFeatureCollection({
      layer: trackLayer(),
      displays: [trackDisplay()],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      selectedTime: Date.parse("2026-07-28T00:30:00.000Z")
    });
    const featuresByKey = mapPointFeaturesBySelectionKey(collection);
    const selectionKey = "Vessel:vessel-1:reported-track";
    const selected = mapPointSelectionFeatureUpdates(
      featuresByKey,
      new Set(),
      new Set([selectionKey])
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]?.properties.selected).toBe(true);
    const cleared = mapPointSelectionFeatureUpdates(
      featuresByKey,
      new Set([selectionKey]),
      new Set()
    );
    expect(cleared).toHaveLength(1);
    expect(cleared[0]?.properties.selected).toBe(false);
  });

  it("updates one feature instead of rebuilding a 1,125-object vessel layer", () => {
    const collection = mapPointObjectFeatureCollection({
      layer: pointLayer(1_125),
      displays: [pointDisplay()],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      selectedTime: null
    });
    expect(collection.features).toHaveLength(1_125);
    expect(collection.features[0]?.properties.latitude).toBe(1);
    const featuresByKey = mapPointFeaturesBySelectionKey(collection);
    const updates = mapPointSelectionFeatureUpdates(
      featuresByKey,
      new Set(),
      new Set(["Vessel:vessel-1124:position"])
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.properties.objectId).toBe("vessel-1124");
    expect(updates[0]?.properties.selected).toBe(true);
  });

  it("updates published time-series labels from the selected map time", () => {
    const layer = pointLayer(1);
    const display = {
      ...pointDisplay(),
      label: {
        visibility: "always" as const,
        presentation: "minimal" as const,
        rows: [{ type: "series" as const, propertyId: "oxygen" }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      }
    };
    layer.objectType.timeSeriesProperties = [{ propertyId: "oxygen", valueType: "number" }];
    layer.records[0]!.timeSeries = {
      properties: {
        oxygen: [
          { timestamp: "2026-07-28T00:00:00.000Z", value: 5.8 },
          { timestamp: "2026-07-28T01:00:00.000Z", value: 6.4 }
        ]
      }
    };
    layer.style.displays = [display];
    const renderAt = (selectedTime: number) => mapPointObjectFeatureCollection({
      layer,
      displays: [display],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      selectedTime
    }).features[0]?.properties.label;
    expect(renderAt(Date.parse("2026-07-28T00:30:00.000Z"))).toBe("5.8");
    expect(renderAt(Date.parse("2026-07-28T01:30:00.000Z"))).toBe("6.4");
  });

  it("updates point color from the published series at the selected map time", () => {
    const layer = pointLayer(1);
    const display = pointDisplay();
    layer.objectType.timeSeriesProperties = [{ propertyId: "oxygen", valueType: "number" }];
    layer.records[0]!.timeSeries = {
      properties: {
        oxygen: [
          { timestamp: "2026-07-28T00:00:00.000Z", value: 5 },
          { timestamp: "2026-07-28T01:00:00.000Z", value: 9 }
        ]
      }
    };
    layer.style.color = {
      mode: "continuous",
      valueSource: { type: "time-series", propertyId: "oxygen" },
      min: 0,
      max: 10,
      startColor: "#000000",
      endColor: "#ffffff"
    };
    display.radiusStyle = {
      mode: "value",
      valueSource: { type: "time-series", propertyId: "oxygen" },
      mapping: "scaled",
      inputMin: 0,
      inputMax: 10,
      outputMin: 2,
      outputMax: 12
    };
    const renderAt = (selectedTime: number) => mapPointObjectFeatureCollection({
      layer,
      displays: [display],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      selectedTime
    }).features[0]?.properties;
    const radiusProperty = mapPointDisplayRadiusProperty(display.id);
    expect(renderAt(Date.parse("2026-07-28T00:30:00.000Z"))).toMatchObject({
      markerColor: "#808080",
      [radiusProperty]: 7
    });
    expect(renderAt(Date.parse("2026-07-28T01:30:00.000Z"))).toMatchObject({
      markerColor: "#e6e6e6",
      [radiusProperty]: 11
    });
    const automatic = mapPointObjectFeatureCollection({
      layer,
      displays: [display],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      continuousColorDomain: [5, 9],
      selectedTime: Date.parse("2026-07-28T01:30:00.000Z")
    }).features[0]?.properties;
    expect(automatic?.markerColor).toBe("#ffffff");
  });

  it("renders Function labels from the governed batch result map", () => {
    const layer = pointLayer(1);
    const valueSource = {
      type: "function" as const,
      functionId: "pond-risk",
      version: "1.0.0",
      objectInputId: "ponds",
      outputId: "riskByPond",
      identityPath: "objectId"
    };
    const display = {
      ...pointDisplay(),
      label: {
        visibility: "always" as const,
        presentation: "minimal" as const,
        rows: [{ type: "function" as const, valueSource }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      }
    };
    layer.style.displays = [display];
    const collection = mapPointObjectFeatureCollection({
      layer,
      displays: [display],
      selectedPointKeys: new Set(),
      filteredPointKeys: new Set(),
      filteredObjectKeys: new Set(),
      objectOpacityById: new Map(),
      functionValues: {
        [mapFunctionValueSourceKey(valueSource)]: { "vessel-0": "Elevated" }
      },
      selectedTime: null
    });
    expect(collection.features[0]?.properties.label).toBe("Elevated");
  });
});

function trackDisplay(): MapResolvedPointDisplay {
  return {
    id: "moving-vessel",
    type: "icon",
    visible: true,
    radius: 8,
    radiusStyle: { mode: "fixed" },
    geometrySource: {
      type: "track",
      bindingId: "reported-track",
      interpolationMode: "linear",
      maxTimeGapSeconds: 3600
    },
    shape: "none",
    iconSource: { type: "fixed", icon: "arrow-up" },
    rotation: { mode: "automatic" },
    loadingMethod: "tile",
    zoom: { min: 0, max: 24 },
    label: {
      visibility: "hidden",
      presentation: "minimal",
      rows: [{ type: "display-name" }],
      enableHeader: false,
      showMissingData: false,
      zoom: { min: 0, max: 24 }
    },
    cluster: {
      enabled: false,
      radius: 50,
      maxZoom: 14,
      aggregation: "count",
      colorByValue: false,
      radiusByValue: true
    }
  };
}

function trackLayer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    records: [{
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      displayName: "Vessel 1",
      properties: {},
      timeSeries: {
        properties: {
          latitudeSeries: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 1 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 2 }
          ],
          longitudeSeries: [
            { timestamp: "2026-07-28T00:00:00.000Z", value: 103 },
            { timestamp: "2026-07-28T01:00:00.000Z", value: 104 }
          ]
        }
      }
    }],
    points: [],
    excludedObjectIds: [],
    objectType: {
      id: "Vessel",
      icon: "ship",
      properties: [],
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    },
    style: {
      opacity: 1,
      opacityStyle: { mode: "fixed" },
      displays: []
    }
  } as unknown as MapLayerState;
}

function pointDisplay(): MapResolvedPointDisplay {
  return {
    ...trackDisplay(),
    id: "vessel-position",
    type: "circle",
    geometrySource: { type: "geopoint", bindingId: "position" },
    shape: "circle"
  } as MapResolvedPointDisplay;
}

function pointLayer(count: number): MapLayerState {
  const layer = trackLayer();
  layer.objectType.spatial = {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    }]
  };
  layer.records = Array.from({ length: count }, (_, index) => ({
    objectTypeId: "Vessel",
    objectId: `vessel-${index}`,
    displayName: `Vessel ${index}`,
    properties: {
      longitude: 103 + (index / 10_000),
      latitude: 1 + (index / 10_000)
    }
  }));
  layer.points = layer.records.map((record, index) => ({
    id: `position:${record.objectId}`,
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    displayName: record.displayName ?? record.objectId,
    bindingId: "position",
    longitude: Number(record.properties.longitude),
    latitude: Number(record.properties.latitude)
  }));
  return layer;
}
