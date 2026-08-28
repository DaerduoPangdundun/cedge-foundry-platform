import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import { defaultMapLayerStyle, type MapLayerState } from "../shared/mapTypes";
import { histogramValueKey } from "./mapHistogram";
import {
  mapHistogramFilterExpression,
  mapHistogramGrouping,
  mapHistogramPropertyIds,
  mapHistogramSources,
  mapHistogramSectionFromBuckets,
  mapLayerHistogramSelections
} from "./mapHistogramSystem";

const objectType = {
  id: "Observation",
  displayName: "Observation",
  primaryKey: "observationId",
  properties: [
    { id: "observationId", displayName: "ID", type: "string" },
    { id: "status", displayName: "Status", type: "string" },
    { id: "speed", displayName: "Speed", type: "double" },
    { id: "observedAt", displayName: "Observed at", type: "timestamp" },
    { id: "embedding", displayName: "Embedding", type: "vector" }
  ],
  spatial: { pointBindings: [] },
  timeSeriesProperties: [{ propertyId: "oxygen", valueType: "number" }]
} as unknown as ObjectType;

const records: PlatformObjectRecord[] = [
  record("one", "active", 3),
  record("two", "idle", 8)
];

const layer = {
  id: "observations",
  name: "Observations",
  objectType,
  records,
  points: records.map((item, index) => ({
    id: `point-${index}`,
    objectTypeId: objectType.id,
    objectId: item.objectId,
    displayName: item.objectId,
    bindingId: "position",
    longitude: 103 + index,
    latitude: 1
  })),
  excludedObjectIds: [],
  status: "ready",
  visible: true,
  locked: false,
  color: "#2d72d2",
  style: defaultMapLayerStyle
} satisfies MapLayerState;

describe("Map system histogram", () => {
  it("discovers scalar properties from Ontology rather than loaded record shape", () => {
    expect(mapHistogramPropertyIds(layer)).toEqual([
      "observationId",
      "status",
      "speed",
      "observedAt"
    ]);
  });

  it("discovers only published numeric time series as separate histogram sources", () => {
    expect(mapHistogramSources(layer).filter((source) => source.timeSeries)).toEqual([{
      propertyId: "oxygen",
      propertyType: "number",
      timeSeries: true
    }]);
  });

  it("builds generic system groupings for numeric and temporal properties", () => {
    expect(mapHistogramGrouping(objectType, "speed", "equal-size", {
      min: 0,
      max: 10
    })).toEqual({
      kind: "fixed_width",
      propertyId: "speed",
      width: 2
    });
    expect(mapHistogramGrouping(objectType, "observedAt", "year-month")).toEqual({
      kind: "temporal",
      propertyId: "observedAt",
      valueType: "timestamp",
      unit: "month"
    });
  });

  it("binds time-series grouping and filters to the current map time selection", () => {
    const timeSeries = {
      selectedTime: "2026-08-01T01:30:00.000Z",
      rangeStart: "2026-08-01T00:00:00.000Z",
      rangeEnd: "2026-08-01T02:00:00.000Z"
    };
    expect(mapHistogramGrouping(objectType, "oxygen", "equal-size", { min: 4, max: 9 }, timeSeries)).toEqual({
      kind: "fixed_width",
      propertyId: "oxygen",
      width: 1,
      timeSeries
    });
    expect(mapHistogramFilterExpression(objectType, [{
      id: "oxygen-range",
      mode: "include",
      objectTypeId: objectType.id,
      propertyId: "oxygen",
      propertyLabel: "Oxygen",
      matches: [{ kind: "numeric-range", min: 4, max: 8, includeMin: true, includeMax: false }],
      values: [],
      valueLabels: [],
      timeSeries: true
    }], timeSeries)).toEqual({
      kind: "group",
      operator: "and",
      clauses: [
        { kind: "time_series", propertyId: "oxygen", operator: "gte", value: 4, ...timeSeries },
        { kind: "time_series", propertyId: "oxygen", operator: "lt", value: 8, ...timeSeries }
      ]
    });
  });

  it("translates exact, range and selected-object filters to ObjectSet expressions", () => {
    expect(mapHistogramFilterExpression(objectType, [
      {
        id: "include-status",
        mode: "include",
        objectTypeId: objectType.id,
        propertyId: "status",
        propertyLabel: "Status",
        matches: [{ kind: "exact", valueKey: histogramValueKey("active") }],
        values: [histogramValueKey("active")],
        valueLabels: ["active"]
      },
      {
        id: "exclude-speed",
        mode: "exclude",
        objectTypeId: objectType.id,
        propertyId: "speed",
        propertyLabel: "Speed",
        matches: [{
          kind: "numeric-range",
          min: 0,
          max: 5,
          includeMin: true,
          includeMax: false
        }],
        values: [],
        valueLabels: []
      },
      {
        id: "selected",
        mode: "include",
        objectTypeId: "*",
        propertyId: "__selectedObject",
        propertyLabel: "Selected",
        values: [histogramValueKey("Observation:one")],
        valueLabels: ["one"]
      }
    ])).toEqual({
      kind: "group",
      operator: "and",
      clauses: [
        {
          kind: "property",
          propertyId: "status",
          operator: "equals",
          value: "active"
        },
        {
          kind: "not",
          clause: {
            kind: "group",
            operator: "and",
            clauses: [
              { kind: "property", propertyId: "speed", operator: "gte", value: 0 },
              { kind: "property", propertyId: "speed", operator: "lt", value: 5 }
            ]
          }
        },
        {
          kind: "property",
          propertyId: "observationId",
          operator: "in",
          value: ["one"]
        }
      ]
    });
  });

  it("uses authoritative bucket counts while retaining mapped selections", () => {
    const selections = mapLayerHistogramSelections(layer);
    const section = mapHistogramSectionFromBuckets({
      binning: "none",
      buckets: [
        { key: "active", objectCount: 120, metricValue: 120 },
        { key: "idle", objectCount: 80, metricValue: 80 }
      ],
      layer,
      locale: "en",
      propertyId: "status",
      propertyLabel: "Status",
      objectTypeLabel: "Observations",
      selections,
      selectedKeys: new Set(["Observation:one:position"])
    });
    expect(section.rows.map((row) => [row.valueLabel, row.count])).toEqual([
      ["active", 120],
      ["idle", 80]
    ]);
    expect(section.rows[0]?.selections).toHaveLength(1);
    expect(section.rows[0]?.selectedCount).toBe(1);
  });
});

function record(objectId: string, status: string, speed: number): PlatformObjectRecord {
  return {
    objectTypeId: objectType.id,
    objectId,
    properties: {
      observationId: objectId,
      observedAt: `2026-07-0${speed}T00:00:00.000Z`,
      speed,
      status
    }
  };
}
