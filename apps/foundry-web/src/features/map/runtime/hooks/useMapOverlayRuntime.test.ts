import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import { mapOverlaySelection } from "./useMapOverlayRuntime";

const weatherRecord: PlatformObjectRecord = {
  objectTypeId: "WeatherObservation",
  objectId: "weather-one",
  displayName: "Changi",
  properties: {
    latitude: 1.36,
    longitude: 103.99,
    rainfallMm: 2.4
  }
};

const weatherOverlay: MapOverlayState = {
  projectId: "project-one",
  resourceId: "weather-layer",
  name: "Weather",
  tags: [],
  source: {
    type: "mapbox",
    document: {
      sources: {},
      layers: []
    }
  },
  displays: [],
  objectSelection: {
    bindingId: "longitude:latitude",
    objectTypeId: "WeatherObservation",
    records: [weatherRecord]
  },
  visible: true,
  opacity: 1
};

describe("Map overlay object selection", () => {
  it("maps an ontology-backed overlay feature to the canonical object record", () => {
    expect(mapOverlaySelection(weatherOverlay, {
      features: [{
        properties: {
          mapOverlayObject: true,
          objectTypeId: "WeatherObservation",
          objectId: "weather-one",
          displayName: "Changi"
        }
      }] as never,
      lngLat: { lng: 103.99, lat: 1.36 } as never
    })).toEqual({
      objectTypeId: "WeatherObservation",
      objectId: "weather-one",
      displayName: "Changi",
      bindingId: "longitude:latitude",
      point: {
        id: "weather-layer:weather-one:longitude:latitude",
        objectTypeId: "WeatherObservation",
        objectId: "weather-one",
        displayName: "Changi",
        bindingId: "longitude:latitude",
        longitude: 103.99,
        latitude: 1.36
      },
      record: weatherRecord
    });
  });

  it("fails closed for a non-object overlay or an unknown object id", () => {
    expect(mapOverlaySelection({
      ...weatherOverlay,
      objectSelection: undefined
    }, {
      features: [],
      lngLat: { lng: 0, lat: 0 } as never
    })).toBeNull();
    expect(mapOverlaySelection(weatherOverlay, {
      features: [{
        properties: {
          objectTypeId: "WeatherObservation",
          objectId: "missing"
        }
      }] as never,
      lngLat: { lng: 0, lat: 0 } as never
    })).toBeNull();
  });
});
