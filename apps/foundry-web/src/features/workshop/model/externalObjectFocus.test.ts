import { describe, expect, it } from "vitest";
import { resolveWorkshopExternalObjectFocus } from "./externalObjectFocus";

describe("Workshop external object focus", () => {
  it("resolves a governed ObjectSet object to its selection widget and page", () => {
    const target = resolveWorkshopExternalObjectFocus({
      focus: { objectTypeId: "Event", objectId: "event-two", objectSetId: "set-events" },
      variables: [{
        id: "events",
        objectTypeId: "Event",
        name: "Events",
        source: "saved_object_set",
        savedObjectSetId: "set-events"
      }],
      widgets: [{
        id: "events-map",
        kind: "map",
        sectionId: "map-section",
        variableId: "events",
        activeVariableId: "active-event"
      }],
      sections: [{ id: "map-section", pageId: "overview" }],
      outputObjectSets: {
        events: [
          { id: "event-one", objectTypeId: "Event", title: "One", properties: {}, createdAt: "" },
          { id: "event-two", objectTypeId: "Event", title: "Two", properties: {}, createdAt: "" }
        ]
      }
    });

    expect(target).toMatchObject({
      variableId: "events",
      pageId: "overview",
      widget: { id: "events-map" },
      object: { id: "event-two" }
    });
  });

  it("does not focus an object outside the bound ObjectSet", () => {
    expect(resolveWorkshopExternalObjectFocus({
      focus: { objectTypeId: "Event", objectId: "missing", objectSetId: "set-events" },
      variables: [{ id: "events", objectTypeId: "Event", name: "Events", savedObjectSetId: "set-events" }],
      widgets: [{ id: "events-list", kind: "objectList", sectionId: "main", variableId: "events" }],
      sections: [{ id: "main" }],
      outputObjectSets: { events: [] }
    })).toBeNull();
  });
});
