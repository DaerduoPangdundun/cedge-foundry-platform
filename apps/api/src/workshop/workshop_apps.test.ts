import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeWorkshopDraftPayload, type WorkshopPublishedAppRecord } from "#shared/workshop";
import { workshopPublishedAppSummary } from "./workshop_apps.js";

describe("workshop published application summary", () => {
  it("preserves distinct operational bindings that reuse one ObjectSet", () => {
    const summary = workshopPublishedAppSummary(publishedRecord());
    const objectSetReferences = summary.assetReferences.filter((reference) =>
      reference.kind === "saved_object_set" && reference.id === "object-set-shared"
    );

    assert.deepEqual(objectSetReferences.map((reference) => ({
      variableId: reference.variableId,
      operationalRole: reference.operationalRole
    })), [
      { variableId: "active-object", operationalRole: "focus" },
      { variableId: "event-stream", operationalRole: "event" }
    ]);
  });
});

function publishedRecord(): WorkshopPublishedAppRecord {
  return {
    draftId: "draft-1",
    appId: "app-1",
    projectId: "project-1",
    title: "Operational application",
    purpose: "Validate binding-aware application assets.",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "app-1",
      name: "Operational application",
      description: "Validate binding-aware application assets.",
      variables: [
        {
          id: "active-object",
          name: "Active event",
          type: { kind: "object_set", objectTypeIds: ["Event"] },
          definition: {
            kind: "ontology_object_set",
            objectTypeIds: ["Event"],
            savedObjectSetId: "object-set-shared"
          },
          settings: { operationalRole: "focus" }
        },
        {
          id: "event-stream",
          name: "Events",
          type: { kind: "object_set", objectTypeIds: ["Event"] },
          definition: {
            kind: "ontology_object_set",
            objectTypeIds: ["Event"],
            savedObjectSetId: "object-set-shared"
          },
          settings: { operationalRole: "event" }
        }
      ],
      widgets: [],
      layout: {
        pages: [{
          id: "main",
          title: "Main",
          externalId: "main",
          root: { id: "main:root", kind: "container", direction: "columns", children: [] }
        }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    }),
    publishedAt: "2026-07-20T00:00:00.000Z",
    publishedBy: "test-user",
    draftVersion: 1,
    version: 1,
    notes: "Published for test."
  };
}
