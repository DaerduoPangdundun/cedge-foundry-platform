import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import {
  workshopTemplateObjectType,
  workshopTemplateUsesActionContext
} from "./useWorkshopWidgetCreationController";

const selectedObject = { id: "WaterQualityReading", name: "Water quality reading" } as ObjectType;
const actionObject = { id: "FlightTrainingIncidentReport", name: "Flight training incident report" } as ObjectType;

describe("Workshop template object binding", () => {
  it("keeps non-action templates unbound when the user has not selected an object", () => {
    expect(workshopTemplateObjectType({
      actionObjectType: actionObject,
      scopedActiveObject: null,
      templateId: "metrics"
    })).toBeNull();
  });

  it("uses the explicitly scoped object for metrics instead of the first platform action object", () => {
    expect(workshopTemplateObjectType({
      actionObjectType: actionObject,
      scopedActiveObject: selectedObject,
      templateId: "metrics"
    })).toBe(selectedObject);
  });

  it("allows action-oriented templates to use an action object when no object is selected", () => {
    expect(workshopTemplateUsesActionContext("inbox")).toBe(true);
    expect(workshopTemplateObjectType({
      actionObjectType: actionObject,
      scopedActiveObject: null,
      templateId: "inbox"
    })).toBe(actionObject);
  });
});
