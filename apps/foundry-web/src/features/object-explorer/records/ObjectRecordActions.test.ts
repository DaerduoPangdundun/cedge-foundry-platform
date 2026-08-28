import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  objectExplorerActionParameters,
  objectExplorerActionsForRecord
} from "./ObjectRecordActions";

describe("ObjectRecordActions", () => {
  it("selects only actions bound to the current object type", () => {
    const ticket = actionType("ticket-action", "Ticket");
    const document = actionType("document-action", "Document");

    expect(objectExplorerActionsForRecord([ticket, document], { objectTypeId: "Ticket" }))
      .toEqual([ticket]);
  });

  it("omits hidden/current-object values so the server resolves the governed object context", () => {
    const action = actionType("ticket-action", "Ticket");
    action.parameters = [
      {
        id: "ticket",
        label: "Ticket",
        type: "object_ref",
        required: true,
        visibility: "hidden",
        inputMode: "read_only",
        defaultValue: { kind: "current_object" }
      },
      {
        id: "priority",
        label: "Priority",
        type: "enum",
        required: true,
        enumValues: ["P0", "P1", "P2"]
      }
    ];

    const visible = action.parameters.filter((parameter) => parameter.visibility !== "hidden");
    expect(objectExplorerActionParameters(visible, { priority: "P1", ticket: "forged" }))
      .toEqual({ priority: "P1" });
  });
});

function actionType(id: string, objectTypeId: string): ActionType {
  return {
    id,
    version: "1.0.0",
    title: id,
    description: "",
    operation: "update",
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [objectTypeId],
      effectObjectTypes: [objectTypeId]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
