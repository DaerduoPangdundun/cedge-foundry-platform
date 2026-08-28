import { describe, expect, it } from "vitest";
import {
  mapLinkedEventIsActive,
  mapLinkedEventRecords
} from "./mapLinkedEvents";

const eventType = {
  id: "VesselPositionObservation",
  properties: [],
  event: {
    startTimePropertyId: "observedAt",
    endTimePropertyId: "clearedAt",
    intentPropertyId: "severity"
  }
} as never;

describe("mapLinkedEventRecords", () => {
  it("projects only valid records using the published Ontology event capability", () => {
    const events = mapLinkedEventRecords([{
      objectTypeId: "VesselPositionObservation",
      objectId: "later",
      displayName: "Later observation",
      properties: {
        observedAt: "2026-07-28T01:00:00.000Z",
        clearedAt: "2026-07-28T01:10:00.000Z",
        severity: "advisory"
      }
    }, {
      objectTypeId: "VesselPositionObservation",
      objectId: "earlier",
      properties: {
        observedAt: "2026-07-27T23:00:00.000Z",
        clearedAt: "2026-07-27T23:05:00.000Z"
      }
    }, {
      objectTypeId: "VesselPositionObservation",
      objectId: "invalid",
      properties: {
        observedAt: "2026-07-28T02:00:00.000Z",
        clearedAt: "2026-07-28T01:00:00.000Z"
      }
    }] as never, eventType, "vessel-observations");

    expect(events.map((event) => event.record.objectId)).toEqual(["later", "earlier"]);
    expect(events[0]?.intent).toBe("advisory");
  });

  it("classifies active events against the selected Map time", () => {
    const event = {
      start: Date.parse("2026-07-28T01:00:00.000Z"),
      end: Date.parse("2026-07-28T01:10:00.000Z")
    };
    expect(mapLinkedEventIsActive(
      event,
      Date.parse("2026-07-28T01:05:00.000Z")
    )).toBe(true);
    expect(mapLinkedEventIsActive(
      event,
      Date.parse("2026-07-28T01:15:00.000Z")
    )).toBe(false);
    expect(mapLinkedEventIsActive(event, null)).toBe(false);
  });
});
