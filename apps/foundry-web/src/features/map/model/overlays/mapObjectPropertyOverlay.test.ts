import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import { objectPropertyOverlayDocument } from "./mapObjectPropertyOverlay";

const records: PlatformObjectRecord[] = [{
  objectTypeId: "Observation",
  objectId: "station-one",
  displayName: "Station one",
  properties: {
    longitude: "103.8",
    latitude: 1.3,
    stationName: "Station one",
    temperature: 28,
    rainfall: 4.5,
    windSpeed: 12,
    windDirection: 90
  }
}, {
  objectTypeId: "Observation",
  objectId: "invalid-coordinate",
  properties: {
    longitude: 999,
    latitude: 1.2
  }
}];

describe("object property map overlay", () => {
  it("renders API records with system-provided numeric domains", () => {
    const document = objectPropertyOverlayDocument(records, {
      type: "object-properties",
      objectTypeId: "Observation",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      labelPropertyId: "stationName",
      colorPropertyId: "temperature",
      sizePropertyId: "windSpeed",
      heatmapPropertyId: "rainfall",
      directionPropertyId: "windDirection"
    }, {
      color: [20, 40],
      size: [0, 20],
      heatmap: [0, 10]
    });
    expect(document.layers.map((layer) => layer.type)).toEqual([
      "heatmap",
      "circle",
      "line",
      "symbol"
    ]);
    expect(document.sources.objects).toMatchObject({
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [{
          id: "Observation:station-one",
          properties: {
            bindingId: "longitude:latitude",
            mapOverlayObject: true,
            objectId: "station-one",
            objectTypeId: "Observation"
          }
        }]
      }
    });
    expect(document.sources.directions).toMatchObject({
      type: "geojson",
      data: {
        features: [{
          id: "Observation:station-one:direction",
          geometry: { type: "LineString" }
        }]
      }
    });
  });
});
