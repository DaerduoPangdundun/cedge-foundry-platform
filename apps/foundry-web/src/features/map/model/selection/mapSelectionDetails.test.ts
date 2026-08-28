import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import type { MapSelection } from "../shared/mapTypes";
import type { MapTimeBinding, MapTimelineEntry } from "../time/mapTime";
import {
  mapSelectionComputedFields,
  mapSelectionEvents,
  mapSelectionLayer,
  mapSelectedFunctionRuntimeLayers,
  mapSelectionPropertyRows,
  mapSelectionSeries
} from "./mapSelectionDetails";

const objectType = {
  id: "Vessel",
  properties: [
    { id: "status", label: "Status", type: "string" },
    { id: "speed", label: "Speed", type: "double" }
  ],
  timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }]
} as unknown as ObjectType;

const record = {
  objectTypeId: "Vessel",
  objectId: "vessel-1",
  properties: { status: "Underway", nested: { ignored: true } },
  timeSeries: {
    properties: {
      speed: [
        { timestamp: "2026-07-25T00:00:00.000Z", value: 8 },
        { timestamp: "2026-07-25T01:00:00.000Z", value: 10 },
        { timestamp: "invalid", value: 12 }
      ]
    }
  }
} satisfies PlatformObjectRecord;

const selection = {
  objectTypeId: "Vessel",
  objectId: "vessel-1",
  displayName: "Vessel 1",
  bindingId: "position",
  point: {
    id: "point-1",
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    bindingId: "position",
    longitude: 103.8,
    latitude: 1.3
  },
  record
} satisfies MapSelection;

describe("map selection details", () => {
  it("derives scalar properties and time-windowed series from the selected record", () => {
    expect(mapSelectionPropertyRows(
      selection,
      objectType,
      (property) => property.id === "status" ? "Status" : "Speed"
    )).toEqual([{ propertyId: "status", label: "Status", value: "Underway" }]);
    expect(mapSelectionSeries(
      selection,
      objectType,
      {
        start: Date.parse("2026-07-25T00:30:00.000Z"),
        end: Date.parse("2026-07-25T01:30:00.000Z")
      },
      (property) => property.id === "status" ? "Status" : "Speed"
    )[0]?.samples).toEqual([
      { timestamp: "2026-07-25T01:00:00.000Z", value: 10 }
    ]);
  });

  it("does not expose record series that are absent from the published Ontology contract", () => {
    expect(mapSelectionSeries(
      selection,
      { ...objectType, timeSeriesProperties: [] },
      null,
      (property) => property.id
    )).toEqual([]);
  });

  it("shows only non-track events for the selected object in the current time window", () => {
    const bindings = [
      { id: "events", shape: "diamond" },
      { id: "track", shape: "track" }
    ] as MapTimeBinding[];
    const entries = [
      entry("event-visible", "events", "vessel-1", 2_000),
      entry("track-hidden", "track", "vessel-1", 3_000),
      entry("other-hidden", "events", "vessel-2", 2_000),
      entry("outside-hidden", "events", "vessel-1", 8_000)
    ];
    expect(mapSelectionEvents(
      selection,
      entries,
      bindings,
      { start: 1_000, end: 5_000 }
    ).map((item) => item.id)).toEqual(["event-visible"]);
  });

  it("resolves configured Function values by the selected record identity", () => {
    const source = {
      type: "function",
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    } as const;
    const sourceKey = [
      source.functionId,
      source.version,
      source.objectInputId,
      source.outputId,
      source.identityPath
    ].map(encodeURIComponent).join(":");
    expect(mapSelectionComputedFields(selection, [{
      id: "layer-vessels",
      objectType,
      records: [record],
      style: {
        opacity: 1,
        displays: [],
        computedFields: [{ id: "recommended-speed", valueSource: source }]
      }
    } as never], {
      "layer-vessels": { [sourceKey]: { "vessel-1": 12.5 } }
    }, {})).toEqual([{
      id: "recommended-speed",
      source,
      value: 12.5
    }]);
  });

  it("targets the exact selected layer and fails closed when the layer is ambiguous", () => {
    const first = {
      id: "layer-first",
      objectType,
      records: [record],
      points: [selection.point],
      style: { opacity: 1, displays: [] }
    } as never;
    const second = {
      id: "layer-second",
      objectType,
      records: [record],
      points: [selection.point],
      style: { opacity: 1, displays: [] }
    } as never;

    expect(mapSelectionLayer(
      { ...selection, layerId: "layer-second" },
      [first, second]
    )).toBe(second);
    expect(mapSelectionLayer(selection, [first, second])).toBeNull();
    expect(mapSelectionLayer(selection, [first])).toBe(first);
  });

  it("adds only selected tile records to the Function runtime projection", () => {
    const tileLayer = {
      id: "layer-tile",
      objectType,
      records: [],
      points: [],
      membershipMode: "all",
      objectRecordsStatus: "skipped",
      style: { opacity: 1, displays: [] }
    } as never;
    const projected = mapSelectedFunctionRuntimeLayers(
      [tileLayer],
      [{ ...selection, layerId: "layer-tile" }]
    );

    expect(projected[0]).not.toBe(tileLayer);
    expect(projected[0]?.records).toEqual([record]);
    expect(projected[0]?.membershipMode).toBe("all");
    expect(projected[0]?.objectRecordsStatus).toBe("skipped");
  });

  it("preserves the layer collection identity when selected records are already loaded", () => {
    const loadedLayer = {
      id: "layer-loaded",
      objectType,
      records: [record],
      points: [selection.point],
      style: { opacity: 1, displays: [] }
    } as never;
    const layers = [loadedLayer];

    expect(mapSelectedFunctionRuntimeLayers(
      layers,
      [{ ...selection, layerId: "layer-loaded" }]
    )).toBe(layers);
  });

  it("shows configured Function fields for a selected tile record", () => {
    const source = {
      type: "function",
      functionId: "recommended-speed",
      version: "1.0.0",
      objectInputId: "vessels",
      outputId: "speedByVessel",
      identityPath: "objectId"
    } as const;
    const sourceKey = [
      source.functionId,
      source.version,
      source.objectInputId,
      source.outputId,
      source.identityPath
    ].map(encodeURIComponent).join(":");
    const tileLayer = {
      id: "layer-tile",
      objectType,
      records: [],
      points: [],
      membershipMode: "all",
      style: {
        opacity: 1,
        displays: [],
        computedFields: [{ id: "recommended-speed", valueSource: source }]
      }
    } as never;

    expect(mapSelectionComputedFields(
      { ...selection, layerId: "layer-tile" },
      [tileLayer],
      { "layer-tile": { [sourceKey]: { "vessel-1": 14 } } },
      {}
    )).toEqual([{
      id: "recommended-speed",
      source,
      value: 14
    }]);
  });
});

function entry(
  id: string,
  bindingId: string,
  objectId: string,
  timestamp: number
): MapTimelineEntry {
  return {
    id,
    bindingId,
    layerId: "layer-vessels",
    objectTypeId: "Vessel",
    objectId,
    displayName: id,
    shape: "diamond",
    timestamp,
    endTimestamp: timestamp,
    isoTimestamp: new Date(timestamp).toISOString(),
    endIsoTimestamp: new Date(timestamp).toISOString(),
    color: "#2d72d2"
  };
}
