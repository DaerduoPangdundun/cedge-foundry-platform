import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import {
  histogramValueKey,
  mapHistogramFilteredPointKeys,
  mapHistogramFiltersFromRows,
  mapHistogramFiltersFromSelections,
  mapHistogramRecordVisible,
  mergeMapHistogramFilters,
  type MapHistogramRow
} from "./mapHistogram";
import { defaultMapLayerStyle, type MapLayerState, type MapSelection } from "../shared/mapTypes";

const objectType = {
  id: "Vessel",
  displayName: "Vessel",
  properties: [
    { id: "status", displayName: "Status", type: "string" },
    { id: "speed", displayName: "Speed", type: "double" },
    { id: "observedAt", displayName: "Observed at", type: "timestamp" }
  ],
  spatial: { pointBindings: [] }
} as unknown as ObjectType;

const records: PlatformObjectRecord[] = [
  record("vessel-1", "Active", 12, "2026-01-01T00:00:00.000Z"),
  record("vessel-2", "Active", 8, "2026-04-01T00:00:00.000Z"),
  record("vessel-3", "Idle", 0, "2025-01-01T00:00:00.000Z")
];

const layer: MapLayerState = {
  id: "vessels",
  name: "Vessels",
  objectType,
  records,
  points: records.map((item, index) => ({
    id: `point-${index}`,
    objectTypeId: objectType.id,
    objectId: item.objectId,
    displayName: item.objectId,
    bindingId: "position",
    longitude: 103.8 + index / 100,
    latitude: 1.3 + index / 100
  })),
  excludedObjectIds: [],
  status: "ready",
  visible: true,
  locked: false,
  color: "#2d72d2",
  style: defaultMapLayerStyle
};

describe("Map Histogram interaction model", () => {
  it("creates exact include filters from system rows", () => {
    const filters = mapHistogramFiltersFromRows([
      row("status", "Active", {
        kind: "exact",
        valueKey: histogramValueKey("Active")
      })
    ], "include");

    expect(mapHistogramRecordVisible("Vessel", records[0], filters)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", records[2], filters)).toBe(false);
    expect(mapHistogramFilteredPointKeys([layer], filters)).toEqual(new Set([
      "Vessel:vessel-3:position"
    ]));
  });

  it("matches numeric ranges returned by system aggregation", () => {
    const filters = mapHistogramFiltersFromRows([
      row("speed", "8 – <16", {
        kind: "numeric-range",
        min: 8,
        max: 16,
        includeMin: true,
        includeMax: false
      })
    ], "include");

    expect(mapHistogramRecordVisible("Vessel", records[0], filters)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", records[1], filters)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", records[2], filters)).toBe(false);
  });

  it("matches UTC temporal buckets returned by system aggregation", () => {
    const filters = mapHistogramFiltersFromRows([
      row("observedAt", "2026 Q2", {
        kind: "date-bin",
        mode: "quarter",
        valueKey: "2026-Q2"
      })
    ], "include");

    expect(mapHistogramRecordVisible("Vessel", records[1], filters)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", records[0], filters)).toBe(false);
  });

  it("filters mapped objects by the latest time-series sample at the selected time", () => {
    const timeSeriesRecords = records.map((value, index) => ({
      ...value,
      timeSeries: { properties: { oxygen: [
        { timestamp: "2026-08-01T00:00:00.000Z", value: 3 + index },
        { timestamp: "2026-08-01T01:00:00.000Z", value: 6 + index },
        { timestamp: "2026-08-01T02:00:00.000Z", value: 2 }
      ] } }
    }));
    const baseRow = row("oxygen", "6 to 8", {
      kind: "numeric-range",
      min: 6,
      max: 8,
      includeMin: true,
      includeMax: false
    });
    const filters = mapHistogramFiltersFromRows([{ ...baseRow, timeSeries: true }], "include");
    const selection = {
      selectedTime: "2026-08-01T01:30:00.000Z",
      rangeStart: "2026-08-01T00:30:00.000Z",
      rangeEnd: "2026-08-01T01:30:00.000Z"
    };
    expect(mapHistogramRecordVisible("Vessel", timeSeriesRecords[0], filters, selection)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", timeSeriesRecords[1], filters, selection)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", timeSeriesRecords[2], filters, selection)).toBe(false);
  });

  it("creates filters for the exact selected system objects", () => {
    const selection = mapSelection(records[0]!, layer);
    const filters = mapHistogramFiltersFromSelections([selection], "Selected objects");

    expect(mapHistogramRecordVisible("Vessel", records[0], filters)).toBe(true);
    expect(mapHistogramRecordVisible("Vessel", records[1], filters)).toBe(false);
  });

  it("replaces the current section filter when its mode changes", () => {
    const current = mapHistogramFiltersFromRows([
      row("status", "Active", {
        kind: "exact",
        valueKey: histogramValueKey("Active")
      })
    ], "include");
    const incoming = mapHistogramFiltersFromRows([
      row("status", "Idle", {
        kind: "exact",
        valueKey: histogramValueKey("Idle")
      })
    ], "exclude");

    expect(mergeMapHistogramFilters(current, incoming)).toEqual(incoming);
  });
});

function row(
  propertyId: string,
  valueLabel: string,
  match: MapHistogramRow["match"]
): MapHistogramRow {
  const sectionId = `${objectType.id}:${propertyId}`;
  return {
    id: `${sectionId}:${valueLabel}`,
    sectionId,
    objectTypeId: objectType.id,
    propertyId,
    propertyLabel: propertyId,
    valueKey: match.kind === "exact" ? match.valueKey : valueLabel,
    valueLabel,
    sortValue: valueLabel,
    match,
    count: 1,
    selectedCount: 0,
    selections: []
  };
}

function mapSelection(recordValue: PlatformObjectRecord, source: MapLayerState): MapSelection {
  return {
    objectTypeId: recordValue.objectTypeId,
    objectId: recordValue.objectId,
    displayName: recordValue.objectId,
    bindingId: "position",
    point: source.points.find((point) => point.objectId === recordValue.objectId)!,
    record: recordValue
  };
}

function record(
  objectId: string,
  status: string,
  speed: number,
  observedAt: string
): PlatformObjectRecord {
  return {
    objectTypeId: objectType.id,
    objectId,
    properties: { observedAt, speed, status }
  };
}
