import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import {
  mapObjectTracks,
  mapTrackCurrentPositions,
  mapTrackCurrentPositionsAtTime,
  mapTrackSegments,
  mapTracksAtTime,
  mapTracksInRange
} from "./mapTracks";

const objectType = {
  id: "Vessel",
  timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }],
  spatial: {
    pointBindings: [],
    trackBindings: [{
      bindingId: "reported-track",
      latitudeTimeSeriesPropertyId: "latitudeSeries",
      longitudeTimeSeriesPropertyId: "longitudeSeries"
    }]
  }
} as unknown as ObjectType;

function record(): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    properties: {},
    timeSeries: {
      properties: {
        latitudeSeries: [
          { timestamp: "2026-07-25T00:00:00.000Z", value: 1.2 },
          { timestamp: "2026-07-25T00:10:00.000Z", value: 1.3 },
          { timestamp: "2026-07-25T03:00:00.000Z", value: 1.4 }
        ],
        longitudeSeries: [
          { timestamp: "2026-07-25T00:00:00.000Z", value: 103.7 },
          { timestamp: "2026-07-25T00:10:00.000Z", value: 103.8 },
          { timestamp: "2026-07-25T03:00:00.000Z", value: 103.9 }
        ],
        speed: [
          { timestamp: "2026-07-25T00:00:00.000Z", value: 10 },
          { timestamp: "2026-07-25T00:10:00.000Z", value: 20 },
          { timestamp: "2026-07-25T03:00:00.000Z", value: 30 }
        ]
      }
    }
  };
}

describe("map tracks", () => {
  it("pairs explicitly declared latitude and longitude series by timestamp", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.points.map((point) => point.coordinate)).toEqual([
      [103.7, 1.2],
      [103.8, 1.3],
      [103.9, 1.4]
    ]);
  });

  it("carries only published time-series values onto exact and interpolated points", () => {
    const value = record();
    value.timeSeries!.properties.unpublished = [{
      timestamp: "2026-07-25T00:00:00.000Z",
      value: 99
    }];
    const track = mapObjectTracks([value], objectType, "reported-track")[0]!;
    expect(track.points[0]?.values).toEqual({ speed: 10 });
    const interpolated = mapTracksAtTime(
      [track],
      Date.parse("2026-07-25T00:05:00.000Z"),
      "linear",
      3600
    )[0]?.points.at(-1);
    expect(interpolated?.values).toEqual({ speed: 15 });
  });

  it("fails closed when the track binding is not published", () => {
    expect(mapObjectTracks([record()], objectType, "implicit-track")).toEqual([]);
  });

  it("does not infer coordinates when timestamps do not match", () => {
    const value = record();
    value.timeSeries!.properties.longitudeSeries = [{
      timestamp: "2026-07-25T00:00:01.000Z",
      value: 103.7
    }];
    expect(mapObjectTracks([value], objectType, "reported-track")).toEqual([]);
  });

  it("splits line geometry across the configured maximum time gap", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    expect(mapTrackSegments(tracks, 3600)).toEqual([
      expect.objectContaining({
        segmentIndex: 0,
        coordinates: [[103.7, 1.2], [103.8, 1.3]]
      })
    ]);
  });

  it("projects the latest position with a movement heading", () => {
    const positions = mapTrackCurrentPositions(
      mapObjectTracks([record()], objectType, "reported-track")
    );
    expect(positions).toHaveLength(1);
    expect(positions[0]).toMatchObject({
      coordinate: [103.9, 1.4],
      timestamp: "2026-07-25T03:00:00.000Z"
    });
    expect(positions[0]?.heading).toBeGreaterThan(0);
    expect(positions[0]?.heading).toBeLessThan(90);
  });

  it("supports last-known and bounded linear time selection", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    const selectedTime = Date.parse("2026-07-25T00:05:00.000Z");
    expect(mapTracksAtTime(tracks, selectedTime, "last-known", 3600)[0]?.points).toHaveLength(1);
    const interpolated = mapTracksAtTime(tracks, selectedTime, "linear", 3600)[0]?.points;
    expect(interpolated).toHaveLength(2);
    expect(interpolated?.at(-1)?.coordinate).toEqual([103.75, 1.25]);
    expect(mapTracksAtTime(
      tracks,
      Date.parse("2026-07-25T01:00:00.000Z"),
      "linear",
      60
    )[0]?.points).toHaveLength(2);
  });

  it("does not duplicate a sample when selected time matches it exactly", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    const selectedTime = Date.parse("2026-07-25T00:10:00.000Z");
    const selected = mapTracksAtTime(tracks, selectedTime, "linear", 3600)[0]?.points;
    expect(selected).toHaveLength(2);
    expect(selected?.map((point) => point.timestampMs)).toEqual([
      Date.parse("2026-07-25T00:00:00.000Z"),
      selectedTime
    ]);
  });

  it("keeps only exact breadcrumb samples in the current time range", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    const ranged = mapTracksInRange(tracks, {
      start: Date.parse("2026-07-25T00:05:00.000Z"),
      end: Date.parse("2026-07-25T01:00:00.000Z")
    });
    expect(ranged[0]?.points.map((point) => point.timestamp)).toEqual([
      "2026-07-25T00:10:00.000Z"
    ]);
    expect(mapTracksInRange(tracks, {
      start: Date.parse("2026-07-25T01:00:00.000Z"),
      end: Date.parse("2026-07-25T02:00:00.000Z")
    })).toEqual([]);
  });

  it("returns no moving point inside a gap larger than the configured maximum", () => {
    const tracks = mapObjectTracks([record()], objectType, "reported-track");
    const selectedTime = Date.parse("2026-07-25T01:00:00.000Z");
    expect(mapTrackCurrentPositionsAtTime(
      tracks,
      selectedTime,
      "linear",
      3600
    )).toEqual([]);
    expect(mapTrackCurrentPositionsAtTime(
      tracks,
      selectedTime,
      "last-known",
      3600
    )).toEqual([]);
  });
});
