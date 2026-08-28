import { describe, expect, it } from "vitest";
import type { MapFindResult, MapObjectPoint } from "./mapData";
import type { MapMergedSearchAroundRelationship } from "./mapLinkMerge";
import { mapLinkMergeDrawings, mapLinkMergeEventMarkers, mapLinkMergeEventPosition } from "./mapLinkMergeDisplay";

const relationship = {
  kind: "merged", incoming: { link: { id: "pond-event" } },
  outgoing: { link: { id: "event-sensor" } },
  intermediaryObjectType: { id: "Inspection", event: {
    startTimePropertyId: "startedAt", endTimePropertyId: "endedAt"
  } }
} as MapMergedSearchAroundRelationship;
const source = { objectTypeId: "Pond", objectId: "p-1", longitude: 0, latitude: 0 } as MapObjectPoint;
const target = { point: { objectTypeId: "Sensor", objectId: "s-1", longitude: 10, latitude: 4 } } as MapFindResult;
const result = {
  records: [], truncated: false,
  intermediaryRecords: [{ objectTypeId: "Inspection", objectId: "i-1", properties: {
    startedAt: "2026-08-03T00:00:00Z", endedAt: "2026-08-03T02:00:00Z"
  } }],
  edges: [{
    source: { objectTypeId: "Pond", objectId: "p-1" },
    target: { objectTypeId: "Sensor", objectId: "s-1" },
    intermediary: { objectTypeId: "Inspection", objectId: "i-1" }
  }]
};

describe("Map link merge display", () => {
  it("draws selectable arcs with governed intermediary identity", () => {
    expect(mapLinkMergeDrawings(relationship, source, result, [target])).toEqual([expect.objectContaining({
      shape: "line",
      coordinates: [[0, 0], [10, 4]],
      searchAroundEdge: { source: result.edges[0]!.source, target: result.edges[0]!.target,
        intermediaries: [result.edges[0]!.intermediary] }
    })]);
  });

  it("interpolates event intermediaries along their arc at selected time", () => {
    const marker = mapLinkMergeEventMarkers(relationship, source, result, [target])[0]!;
    expect(mapLinkMergeEventPosition(marker, Date.parse("2026-08-03T01:00:00Z"))).toEqual([5, 2]);
    expect(mapLinkMergeEventPosition(marker, Date.parse("2026-08-03T03:00:00Z"))).toBeNull();
  });
});
