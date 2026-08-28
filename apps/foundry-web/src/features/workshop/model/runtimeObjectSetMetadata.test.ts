import { describe, expect, it } from "vitest";
import type { ObjectSetVariable } from "../workshopTypes";
import { workshopVariableWithRuntimeObjectSetMetadata } from "./runtimeObjectSetMetadata";

describe("Workshop runtime ObjectSet metadata", () => {
  it("overlays current membership state without mutating the persisted binding", () => {
    const persisted: ObjectSetVariable = {
      id: "var-vessels",
      objectTypeId: "Vessel",
      name: "Vessels",
      source: "saved_object_set",
      savedObjectSetId: "saved-vessels",
      objectSetTotal: 54,
      membershipVersion: "membership-old",
      objectSetSavedAt: "2026-07-21T00:00:00.000Z"
    };

    const rendered = workshopVariableWithRuntimeObjectSetMetadata(persisted, {
      "var-vessels": {
        state: "ready",
        returned: 86,
        total: 86,
        totalMode: "exact",
        membershipVersion: "membership-current",
        savedAt: "2026-07-23T00:00:00.000Z"
      }
    });

    expect(rendered).toMatchObject({
      savedObjectSetId: "saved-vessels",
      objectSetTotal: 86,
      objectSetTotalMode: "exact",
      membershipVersion: "membership-current",
      objectSetSavedAt: "2026-07-23T00:00:00.000Z"
    });
    expect(persisted).toMatchObject({
      objectSetTotal: 54,
      membershipVersion: "membership-old"
    });
  });

  it("keeps the persisted view when live metadata is unavailable", () => {
    const persisted: ObjectSetVariable = {
      id: "var-ports",
      objectTypeId: "Port",
      name: "Ports",
      savedObjectSetId: "saved-ports"
    };
    expect(workshopVariableWithRuntimeObjectSetMetadata(persisted, {})).toBe(persisted);
    expect(workshopVariableWithRuntimeObjectSetMetadata(null, {})).toBeNull();
  });
});
