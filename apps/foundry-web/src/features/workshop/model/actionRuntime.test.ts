import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  actionFormHasMissingRequiredValues,
  actionFormVisibleParameters,
  workshopActionCurrentObject
} from "./actionRuntime";

describe("Workshop Action runtime model", () => {
  it("hides the governed current-object parameter and does not require a user value", () => {
    const action = {
      parameters: [
        {
          id: "vessel",
          type: "object_ref",
          objectType: "Vessel",
          required: true,
          inputMode: "read_only",
          visibility: "hidden",
          defaultValue: { kind: "current_object" }
        },
        { id: "note", type: "string", required: true }
      ]
    } as ActionType;

    expect(actionFormVisibleParameters(action).map((parameter) => parameter.id)).toEqual(["note"]);
    expect(actionFormHasMissingRequiredValues(action, { note: "Reviewed" })).toBe(false);
    expect(actionFormHasMissingRequiredValues(action, {})).toBe(true);
  });

  it("uses the active object selected by another widget bound to the same ObjectSet", () => {
    const actionWidget = {
      id: "action",
      kind: "actionForm",
      sectionId: "main",
      variableId: "vessels"
    } as const;
    const listWidget = {
      id: "list",
      kind: "objectList",
      sectionId: "main",
      variableId: "vessels"
    } as const;

    expect(workshopActionCurrentObject(
      actionWidget,
      [listWidget, actionWidget],
      { list: "vessel-2" },
      [
        { id: "vessel-1", objectTypeId: "Vessel", title: "One", properties: {}, createdAt: "" },
        { id: "vessel-2", objectTypeId: "Vessel", title: "Two", properties: {}, createdAt: "" }
      ]
    )).toEqual({ objectId: "vessel-2", objectTypeId: "Vessel" });
  });
});
