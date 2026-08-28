import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import { actionTypeDetailCapabilities } from "./ActionTypeDetailCapabilities";

describe("action type detail capabilities", () => {
  it("routes editable published actions through governed deletion preflight", () => {
    expect(actionTypeDetailCapabilities(actionType(), true, "project-1")).toEqual({
      canEditDefinition: true,
      canCreateDeleteProposal: true,
      deleteDisabledReasonKey: undefined
    });
  });

  it("fails closed for local drafts, read-only users, and unscoped resources", () => {
    expect(actionTypeDetailCapabilities(actionType({ localDraft: true }), true, "project-1").canCreateDeleteProposal).toBe(false);
    expect(actionTypeDetailCapabilities(actionType(), false, "project-1").canCreateDeleteProposal).toBe(false);
    expect(actionTypeDetailCapabilities(actionType(), true, null).canCreateDeleteProposal).toBe(false);
  });
});

function actionType(patch: Partial<ActionType> = {}): ActionType {
  return {
    id: "ontology:FlightTrainingIncidentReport:create",
    name: "Create Flight Training Incident Report",
    ontology: { primaryObjectType: "FlightTrainingIncidentReport" },
    ...patch
  } as ActionType;
}
