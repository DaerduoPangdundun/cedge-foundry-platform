import { describe, expect, it } from "vitest";
import type { WorkshopObjectSetVariable, WorkshopPlacedWidget } from "#shared/workshop";
import { reconcileWorkshopObjectSelectionVariables } from "./objectSelectionVariables";

const sourceVariable: WorkshopObjectSetVariable = {
  id: "asset-set",
  name: "Assets",
  objectTypeId: "Asset",
  source: "saved_object_set"
};

describe("Workshop object selection variables", () => {
  it("keeps map and list selection on one explicit active-object variable", () => {
    const widgets: WorkshopPlacedWidget[] = [
      {
        id: "asset-map",
        kind: "map",
        sectionId: "map",
        variableId: sourceVariable.id,
        activeVariableId: "active-asset"
      },
      {
        id: "asset-list",
        kind: "objectList",
        sectionId: "results",
        variableId: sourceVariable.id,
        activeVariableId: "active-asset"
      },
      {
        id: "asset-detail",
        kind: "objectDetail",
        sectionId: "results",
        variableId: "active-asset"
      }
    ];

    const result = reconcileWorkshopObjectSelectionVariables({
      activeVariableName: () => "Active asset",
      variables: [sourceVariable],
      widgets
    });

    expect(result.widgets.slice(0, 2).map((widget) => widget.activeVariableId)).toEqual([
      "active-asset",
      "active-asset"
    ]);
    expect(result.variables.filter((variable) => variable.source === "active_object")).toEqual([{
      id: "active-asset",
      name: "Active asset",
      objectTypeId: "Asset",
      source: "active_object",
      producerWidgetId: "asset-map",
      defaultValue: "empty_object_set"
    }]);
  });

  it("removes an active-object binding when a selection widget has no input ObjectSet", () => {
    const result = reconcileWorkshopObjectSelectionVariables({
      activeVariableName: (index) => `Active ${index}`,
      variables: [{
        id: "stale-active",
        name: "Stale",
        objectTypeId: "Asset",
        source: "active_object",
        producerWidgetId: "asset-map"
      }],
      widgets: [{
        id: "asset-map",
        kind: "map",
        sectionId: "map",
        activeVariableId: "stale-active"
      }]
    });

    expect(result.widgets[0]?.activeVariableId).toBeUndefined();
    expect(result.variables).toEqual([]);
    expect(result.changed).toBe(true);
  });

  it("preserves an active-object variable consumed by a non-selection widget", () => {
    const activeConflict: WorkshopObjectSetVariable = {
      id: "active-conflict",
      name: "Active conflict",
      objectTypeId: "Conflict",
      source: "active_object"
    };
    const actionForm: WorkshopPlacedWidget = {
      id: "conflict-action",
      kind: "actionForm",
      sectionId: "actions",
      variableId: activeConflict.id,
      actionId: "resolve-conflict"
    };

    const result = reconcileWorkshopObjectSelectionVariables({
      activeVariableName: (index) => `Active ${index}`,
      variables: [activeConflict],
      widgets: [actionForm]
    });

    expect(result.variables).toEqual([activeConflict]);
    expect(result.widgets).toEqual([actionForm]);
    expect(result.changed).toBe(false);
  });
});
