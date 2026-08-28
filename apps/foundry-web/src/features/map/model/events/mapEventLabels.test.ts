import { describe, expect, it } from "vitest";
import {
  mapActiveLinkedEventFilter,
  mapLinkedEventCountProperty,
  mapLinkedEventCountRowKey
} from "./mapEventLabels";

describe("Map Event labels", () => {
  it("builds an active interval filter from published Ontology Event metadata", () => {
    expect(mapActiveLinkedEventFilter({
      id: "PortCall",
      properties: [
        { id: "arrival", type: "timestamp" },
        { id: "departure", type: "timestamp" }
      ],
      event: {
        startTimePropertyId: "arrival",
        endTimePropertyId: "departure"
      }
    } as never, Date.parse("2026-07-28T01:30:00.000Z"))).toEqual({
      kind: "group",
      operator: "and",
      clauses: [
        {
          kind: "property",
          propertyId: "arrival",
          operator: "lte",
          value: "2026-07-28T01:30:00.000Z"
        },
        {
          kind: "property",
          propertyId: "departure",
          operator: "gte",
          value: "2026-07-28T01:30:00.000Z"
        }
      ]
    });
  });

  it("uses date semantics and stable system identities for point events", () => {
    const row = {
      type: "active-linked-event-count" as const,
      direction: "incoming" as const,
      linkTypeId: "portcall-vessel",
      linkedObjectTypeId: "PortCall"
    };
    expect(mapActiveLinkedEventFilter({
      id: "PortCall",
      properties: [{ id: "arrivalDate", type: "date" }],
      event: { startTimePropertyId: "arrivalDate" }
    } as never, Date.parse("2026-07-28T21:00:00.000Z"))).toEqual({
      kind: "property",
      propertyId: "arrivalDate",
      operator: "equals",
      value: "2026-07-28"
    });
    expect(mapLinkedEventCountRowKey(row)).toBe(
      "incoming:portcall-vessel:PortCall"
    );
    expect(mapLinkedEventCountProperty(row)).toBe(
      "linkedEventCount:incoming:portcall-vessel:PortCall"
    );
  });

  it("fails closed when Event properties are absent from the object type", () => {
    expect(mapActiveLinkedEventFilter({
      id: "PortCall",
      properties: [],
      event: { startTimePropertyId: "arrival" }
    } as never, Date.now())).toBeNull();
  });
});
