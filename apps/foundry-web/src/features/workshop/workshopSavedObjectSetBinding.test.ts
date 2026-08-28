import { describe, expect, it, vi } from "vitest";
import { WORKSHOP_RESOURCE_TYPE, type WorkshopDraftPayload } from "#shared/workshop";
import type { WorkshopResourceBinding } from "./model";
import { bindMissingWorkshopSavedObjectSets } from "./workshopSavedObjectSetBinding";

const binding: WorkshopResourceBinding = {
  projectId: "project-a",
  resourceId: "workshop-a",
  resourceType: WORKSHOP_RESOURCE_TYPE,
};

describe("Workshop saved ObjectSet binding", () => {
  it("persists an ephemeral ObjectSet and attaches its durable id", async () => {
    const save = vi.fn(async () => ({ objectSet: { objectSetId: "saved-set-a" } }));

    const result = await bindMissingWorkshopSavedObjectSets(fixture(["Aircraft"]), binding, save);

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ objectTypeId: "Aircraft", binding }));
    expect(result.variables[0]?.definition).toMatchObject({ savedObjectSetId: "saved-set-a" });
  });

  it("fails closed when a variable is not bound to exactly one object type", async () => {
    const save = vi.fn();

    await expect(bindMissingWorkshopSavedObjectSets(fixture(["Aircraft", "Airport"]), binding, save))
      .rejects.toThrow("exactly one object type");
    expect(save).not.toHaveBeenCalled();
  });

  it("propagates persistence failures and leaves an already durable binding unchanged", async () => {
    const failure = vi.fn(async () => { throw new Error("object set persistence unavailable"); });
    await expect(bindMissingWorkshopSavedObjectSets(fixture(["Aircraft"]), binding, failure))
      .rejects.toThrow("persistence unavailable");

    const durable = fixture(["Aircraft"], "saved-set-existing");
    const unused = vi.fn();
    await expect(bindMissingWorkshopSavedObjectSets(durable, binding, unused)).resolves.toBe(durable);
    expect(unused).not.toHaveBeenCalled();
  });
});

function fixture(objectTypeIds: string[], savedObjectSetId?: string): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "workshop-a",
    name: "Workshop",
    variables: [{
      id: "aircraft-set",
      name: "Aircraft",
      type: { kind: "object_set", objectTypeIds },
      definition: { kind: "ontology_object_set", objectTypeIds, savedObjectSetId },
    }],
    widgets: [],
    layout: { pages: [], overlays: [] },
    events: [],
    settings: {
      defaultPageId: "page-a",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false },
    },
  };
}
