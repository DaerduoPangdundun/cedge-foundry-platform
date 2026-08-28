import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  stableWorkshopSavedObjectSetBinding,
  workshopSavedObjectSetBindingMatches
} from "./platform_workshop_saved_object_set_binding_contract.mjs";

test("Workshop Saved ObjectSet binding identity excludes read-time metadata", () => {
  const variable = {
    id: "var-port-calls",
    objectTypeId: "PortCall",
    source: "saved_object_set",
    savedObjectSetId: "saved-port-calls",
    objectSetTotal: 54,
    objectSetTotalMode: "exact",
    membershipVersion: "membership-old",
    objectSetSavedAt: "2026-07-21T00:00:00.000Z"
  };
  assert.deepEqual(stableWorkshopSavedObjectSetBinding(variable), {
    id: "var-port-calls",
    objectTypeId: "PortCall",
    savedObjectSetId: "saved-port-calls",
    source: "saved_object_set"
  });
  assert.equal(workshopSavedObjectSetBindingMatches(variable, {
    id: "var-port-calls",
    objectTypeId: "PortCall",
    source: "saved_object_set",
    savedObjectSetId: "saved-port-calls"
  }), true);
});

test("generic Workshop reconciliation observes current membership without persisting it", async () => {
  const source = await readFile(new URL("../reconcile_platform_workshop_object_sets.mjs", import.meta.url), "utf8");
  assert.equal(source.includes("variable.objectSetTotal ="), false);
  assert.equal(source.includes("variable.membershipVersion ="), false);
  assert.equal(source.includes("variable.objectSetSavedAt ="), false);
  assert.match(source, /const observations = \[\]/);
  assert.match(source, /workshopSavedObjectSetBindingMatches/);
});
