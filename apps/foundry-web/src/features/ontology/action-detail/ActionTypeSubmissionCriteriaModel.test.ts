import { describe, expect, it } from "vitest";
import type { ActionType, ObjectType } from "../../../shared/types";
import {
  actionSubmissionExpression,
  actionSubmissionExpressionDefinition,
  appendActionSubmissionNode,
  removeActionSubmissionNode,
  actionSubmissionPropertyOptions,
  actionSubmissionStaticValue,
  updateActionSubmissionNode
} from "./ActionTypeSubmissionCriteriaModel";

describe("ActionTypeSubmissionCriteriaModel", () => {
  it("offers only properties from the object types governed by the selected parameter", () => {
    const action = actionType();
    const options = actionSubmissionPropertyOptions(action, [
      objectType("DemoTicket", [
        { id: "status", label: "Status", type: "string" },
        { id: "priority", label: "Priority", type: "number" }
      ]),
      objectType("Other", [{ id: "secret", label: "Secret", type: "string" }])
    ], "ticket");

    expect(options.map((option) => option.id)).toEqual(["priority", "status"]);
    expect(actionSubmissionPropertyOptions(action, [], "ticket")).toEqual([]);
    expect(actionSubmissionPropertyOptions(action, [], "priority")).toEqual([]);
  });

  it("preserves property value types for server-side comparisons", () => {
    expect(actionSubmissionStaticValue(" 12 ", {
      id: "priority", label: "Priority", objectTypeId: "DemoTicket", type: "number"
    })).toBe(12);
    expect(actionSubmissionStaticValue("false", {
      id: "open", label: "Open", objectTypeId: "DemoTicket", type: "boolean"
    })).toBe(false);
    expect(actionSubmissionStaticValue("P1", undefined)).toBe("P1");
  });

  it("upgrades flat criteria to expression-v1 and edits nested groups immutably", () => {
    const action = actionType();
    action.submissionCriteria = {
      logic: "all",
      conditions: [{
        id: "status-open",
        left: { source: "parameter", parameterId: "ticket", propertyId: "status" },
        operator: "is",
        right: { source: "static", value: "Open" }
      }],
      failureMessage: "Ticket must be open."
    };
    const legacyRoot = actionSubmissionExpression(action);
    expect(legacyRoot.children).toHaveLength(1);
    const withGroup = appendActionSubmissionNode(legacyRoot, "root", {
      id: "approval",
      kind: "group",
      operator: "any",
      children: [],
      failureMessage: "Approval is required."
    });
    const updated = updateActionSubmissionNode(withGroup, "approval", (node) => node.kind === "group"
      ? { ...node, operator: "none" }
      : node);
    expect(legacyRoot.children).toHaveLength(1);
    expect(updated.children[1]).toMatchObject({ id: "approval", operator: "none" });

    const definition = actionSubmissionExpressionDefinition(removeActionSubmissionNode(updated, "status-open"));
    expect(definition.version).toBe("expression-v1");
    expect(definition.conditions).toEqual([]);
    expect(definition.root?.children).toHaveLength(1);
  });
});

function actionType(): ActionType {
  return {
    id: "change-ticket",
    version: "1.0.0",
    title: "Change ticket",
    description: "",
    operation: "update",
    executionMode: "executor_v0",
    approvalRequired: true,
    riskLevel: "medium",
    objectTypes: ["DemoTicket"],
    realWriteEnvironmentFlag: "TEST_ACTION_WRITE",
    ontology: {
      primaryObjectType: "DemoTicket",
      affectedObjectTypes: ["DemoTicket"],
      effectObjectTypes: ["DemoTicket"]
    },
    parameters: [
      { id: "ticket", label: "Ticket", type: "object_ref", objectType: "DemoTicket", required: true },
      { id: "priority", label: "Priority", type: "string", required: true }
    ],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: { name: "data_connection_writeback", supported: false, notes: [] },
    guardrails: []
  };
}

function objectType(
  id: string,
  properties: ObjectType["properties"]
): ObjectType {
  return {
    id,
    label: id,
    description: "",
    category: "business_object",
    primaryKey: properties[0]?.id ?? "id",
    displayField: properties[0]?.id ?? "id",
    dataSources: [],
    properties,
    tools: []
  };
}
