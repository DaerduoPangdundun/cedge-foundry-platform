import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState } from "../../model/shared/mapTypes";
import type { MapTimeBinding } from "../../model/time/mapTime";
import {
  mapTimelineAggregationSources,
  mapTimelineTemporalGrouping
} from "./useMapTimelineAggregationRuntime";

describe("Map system timeline aggregation", () => {
  it("publishes deferred tile layers as exact ObjectSet aggregation sources", () => {
    const layer = mapLayer();
    expect(mapTimelineAggregationSources([timeBinding()], [layer])).toEqual([{
      bindingId: "observations:reported",
      layerId: "observations",
      objectTypeId: "Observation",
      propertyId: "reportedAt",
      valueType: "timestamp",
      color: "#2d72d2",
      filterExpression: {
        kind: "not",
        clause: {
          kind: "object_ids",
          objectIds: ["observation-hidden"]
        }
      }
    }]);
  });

  it("does not duplicate aggregation for layers with hydrated records", () => {
    expect(mapTimelineAggregationSources(
      [timeBinding()],
      [{ ...mapLayer(), objectRecordsStatus: "ready" }]
    )).toEqual([]);
  });

  it("chooses bounded UTC temporal buckets from the visible data extent", () => {
    expect(mapTimelineTemporalGrouping("reportedAt", "timestamp", {
      start: Date.parse("2026-07-01T00:00:00.000Z"),
      end: Date.parse("2026-07-01T06:00:00.000Z")
    })).toEqual({
      kind: "temporal",
      propertyId: "reportedAt",
      valueType: "timestamp",
      unit: "hour"
    });
    expect(mapTimelineTemporalGrouping("reportedOn", "date", {
      start: Date.parse("2026-01-01T00:00:00.000Z"),
      end: Date.parse("2026-04-01T00:00:00.000Z")
    })).toEqual({
      kind: "temporal",
      propertyId: "reportedOn",
      valueType: "date",
      unit: "day"
    });
  });
});

function mapLayer(): MapLayerState {
  return {
    id: "observations",
    name: "Observations",
    objectType: { id: "Observation" } as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: ["observation-hidden"],
    membershipMode: "all",
    status: "ready",
    objectRecordsStatus: "deferred",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}

function timeBinding(): MapTimeBinding {
  return {
    id: "observations:reported",
    layerId: "observations",
    objectTypeId: "Observation",
    displayId: "reported",
    shape: "diamond",
    timeProperty: {
      id: "reportedAt",
      type: "timestamp"
    }
  } as MapTimeBinding;
}
