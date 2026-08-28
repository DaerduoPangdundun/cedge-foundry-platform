import type { PlatformObjectLinkTraversalResponse, PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it, vi } from "vitest";
import type { MapMergedSearchAroundRelationship } from "../../model/data/mapLinkMerge";
import { loadMapLinkMergedObjects } from "./mapLinkMergeService";

const record = (objectTypeId: string, objectId: string): PlatformObjectRecord => ({
  objectTypeId, objectId, properties: {}
});
const response = (records: PlatformObjectRecord[], total = records.length): PlatformObjectLinkTraversalResponse => ({
  ok: true, kind: "object_link_traversal", generatedAt: "2026-08-03T00:00:00Z",
  source: null, linkTypeId: "link", direction: "outgoing", total,
  objectIds: records.map((item) => item.objectId), missingObjectIds: [], records
});
const relationship = {
  kind: "merged",
  incoming: { link: { id: "pond-observation" }, direction: "outgoing", targetObjectType: { id: "Observation" } },
  intermediaryObjectType: { id: "Observation" },
  outgoing: { link: { id: "observation-sensor" }, direction: "outgoing", targetObjectType: { id: "Sensor" } },
  targetObjectType: { id: "Sensor" }
} as MapMergedSearchAroundRelationship;

describe("Map link merged Search Around runtime", () => {
  it("traverses two governed links and preserves intermediary edge identity", async () => {
    const loadLinkedObjects = vi.fn(async (request: { linkTypeId: string; objectId: string }) => (
      request.linkTypeId === "pond-observation"
        ? response([record("Observation", "o-1"), record("Observation", "o-2")])
        : response([record("Sensor", `sensor-${request.objectId}`)])
    ));
    const result = await loadMapLinkMergedObjects({
      sourceObjectTypeId: "Pond", sourceObjectId: "pond-1",
      relationship, limit: 10, loadLinkedObjects
    });
    expect(result.records.map((item) => item.objectId)).toEqual(["sensor-o-1", "sensor-o-2"]);
    expect(result.edges).toEqual([expect.objectContaining({
      source: { objectTypeId: "Pond", objectId: "pond-1" },
      target: { objectTypeId: "Sensor", objectId: "sensor-o-1" },
      intermediary: { objectTypeId: "Observation", objectId: "o-1" }
    }), expect.any(Object)]);
  });

  it("bounds traversal and rejects records outside the governed target type", async () => {
    const loadLinkedObjects = vi.fn(async (request: { linkTypeId: string }) => (
      request.linkTypeId === "pond-observation"
        ? response([record("Observation", "o-1")])
        : response([record("Other", "x"), record("Sensor", "s-1"), record("Sensor", "s-2")], 4)
    ));
    const result = await loadMapLinkMergedObjects({
      sourceObjectTypeId: "Pond", sourceObjectId: "pond-1",
      relationship, limit: 1, loadLinkedObjects
    });
    expect(result.records).toEqual([record("Sensor", "s-1")]);
    expect(result.truncated).toBe(true);
  });
});
