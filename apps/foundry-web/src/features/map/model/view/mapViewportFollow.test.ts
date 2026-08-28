import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import type { MapLayerState } from "../shared/mapTypes";
import { mapViewportFollowPoints } from "./mapViewportFollow";

const trackObjectType = {
  id: "Vessel",
  spatial: {
    pointBindings: [],
    trackBindings: [{
      bindingId: "reported-track",
      latitudeTimeSeriesPropertyId: "latitudeSeries",
      longitudeTimeSeriesPropertyId: "longitudeSeries"
    }]
  }
} as unknown as ObjectType;

function layer(overrides: Partial<MapLayerState>): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: trackObjectType,
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#137cbd",
    style: { opacity: 1, displays: [] },
    ...overrides
  };
}

function trackRecord(): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    properties: {},
    timeSeries: {
      properties: {
        latitudeSeries: [
          { timestamp: "2026-07-25T00:00:00.000Z", value: 1.2 },
          { timestamp: "2026-07-25T00:10:00.000Z", value: 1.3 }
        ],
        longitudeSeries: [
          { timestamp: "2026-07-25T00:00:00.000Z", value: 103.7 },
          { timestamp: "2026-07-25T00:10:00.000Z", value: 103.8 }
        ]
      }
    }
  };
}

describe("map viewport follow", () => {
  it("resolves point-backed targets from the authoritative layer points", () => {
    const points = mapViewportFollowPoints(
      [layer({ points: [{
        id: "static-1",
        objectId: "static-1",
        objectTypeId: "Vessel",
        displayName: "Static vessel",
        bindingId: "location",
        longitude: 103.7,
        latitude: 1.2
      }] })],
      [{ objectId: "static-1", objectTypeId: "Vessel" }],
      null
    );
    expect(points).toEqual([[103.7, 1.2]]);
  });

  it("resolves track-backed targets at the selected timeline time", () => {
    const points = mapViewportFollowPoints(
      [layer({ records: [trackRecord()] })],
      [{ objectId: "vessel-1", objectTypeId: "Vessel" }],
      Date.parse("2026-07-25T00:10:00.000Z")
    );
    expect(points).toEqual([[103.8, 1.3]]);
  });
});
