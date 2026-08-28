import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import { aggregatePlatformObjectLinks } from "./platform_object_link_aggregation.js";

describe("Platform object link aggregation", () => {
  it("counts distinct outgoing linked objects after the governed target filter", () => {
    const response = aggregatePlatformObjectLinks(records(), {
      objectTypeId: "Vessel",
      objectIds: ["vessel-1", "vessel-2", "missing", "vessel-1"],
      linkedObjectTypeId: "Event",
      linkTypeId: "vessel-events",
      filterExpression: {
        kind: "group",
        operator: "and",
        clauses: [
          { kind: "property", propertyId: "start", operator: "lte", value: "2026-07-28T01:30:00.000Z" },
          { kind: "property", propertyId: "end", operator: "gte", value: "2026-07-28T01:30:00.000Z" }
        ]
      }
    });

    assert.deepEqual(response.groups, [
      { sourceObjectId: "vessel-1", objectCount: 1 },
      { sourceObjectId: "vessel-2", objectCount: 1 },
      { sourceObjectId: "missing", objectCount: 0 }
    ]);
    assert.equal(response.totalLinkedObjects, 2);
  });

  it("counts incoming links without mixing object types that reuse an id", () => {
    const response = aggregatePlatformObjectLinks(records(), {
      objectTypeId: "Vessel",
      objectIds: ["vessel-1"],
      linkedObjectTypeId: "Event",
      linkTypeId: "event-vessel",
      direction: "incoming"
    });

    assert.deepEqual(response.groups, [
      { sourceObjectId: "vessel-1", objectCount: 2 }
    ]);
  });
});

function records(): PlatformObjectRecord[] {
  return [
    {
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      properties: {},
      links: { "vessel-events": ["event-1", "event-2", "event-1"] }
    },
    {
      objectTypeId: "Vessel",
      objectId: "vessel-2",
      properties: {},
      links: { "vessel-events": ["event-1"] }
    },
    {
      objectTypeId: "Event",
      objectId: "event-1",
      properties: {
        start: "2026-07-28T01:00:00.000Z",
        end: "2026-07-28T02:00:00.000Z"
      },
      links: { "event-vessel": ["vessel-1"] }
    },
    {
      objectTypeId: "Event",
      objectId: "event-2",
      properties: {
        start: "2026-07-28T01:15:00.000Z",
        end: "2026-07-28T01:20:00.000Z"
      },
      links: { "event-vessel": ["vessel-1"] }
    },
    {
      objectTypeId: "Organization",
      objectId: "event-1",
      properties: {},
      links: { "event-vessel": ["vessel-1"] }
    }
  ];
}
