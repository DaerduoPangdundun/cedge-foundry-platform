import { describe, expect, it } from "vitest";
import type { ActionType, ObjectType } from "../../../shared/types";
import {
  objectExplorerInlineEditBindings,
  objectExplorerInlineEditProposalRequest,
  objectExplorerInlineEditValue
} from "./objectExplorerInlineEditModel";

describe("Object Explorer inline edit model", () => {
  it("binds only the configured eligible Action and resolves the property parameter", () => {
    const bindings = objectExplorerInlineEditBindings(objectType(), [inlineEditAction()]);

    expect([...bindings.keys()]).toEqual(["status", "priority"]);
    expect(bindings.get("status")).toMatchObject({
      propertyId: "status",
      parameterId: "status_value",
      action: { id: "update_order" }
    });
  });

  it("groups multiple property edits per object into one governed inline batch", () => {
    const action = inlineEditAction();
    const request = objectExplorerInlineEditProposalRequest({
      action,
      objectType: objectType(),
      projectId: "project-one",
      records: [
        { objectTypeId: "Order", objectId: "order-1", properties: {} },
        { objectTypeId: "Order", objectId: "order-2", properties: {} }
      ],
      edits: [
        {
          actionTypeId: action.id,
          objectId: "order-1",
          propertyId: "status",
          parameterId: "status_value",
          value: "closed"
        },
        {
          actionTypeId: action.id,
          objectId: "order-1",
          propertyId: "priority",
          parameterId: "priority_value",
          value: 4
        },
        {
          actionTypeId: action.id,
          objectId: "order-2",
          propertyId: "status",
          parameterId: "status_value",
          value: "open"
        }
      ]
    });

    expect(request.inlineEditBatch?.rows).toEqual([
      {
        rowId: "Order:order-1",
        objectId: "order-1",
        parameters: { status_value: "closed", priority_value: 4 }
      },
      {
        rowId: "Order:order-2",
        objectId: "order-2",
        parameters: { status_value: "open" }
      }
    ]);
    expect(request.parameters).toBeUndefined();
  });

  it("keeps Action boundaries and coerces primitive property input", () => {
    expect(() => objectExplorerInlineEditProposalRequest({
      action: inlineEditAction(),
      objectType: objectType(),
      projectId: "project-one",
      records: [{ objectTypeId: "Order", objectId: "order-1", properties: {} }],
      edits: [{
        actionTypeId: "another_action",
        objectId: "order-1",
        propertyId: "status",
        parameterId: "status_value",
        value: "closed"
      }]
    })).toThrow("cannot combine different Action types");
    expect(objectExplorerInlineEditValue({ id: "priority", label: "Priority", type: "integer" }, " 4 ")).toBe(4);
    expect(objectExplorerInlineEditValue({ id: "active", label: "Active", type: "boolean" }, "false")).toBe(false);
  });
});

function objectType(): ObjectType {
  return {
    id: "Order",
    label: "Order",
    properties: [
      { id: "status", type: "string", inlineEditActionTypeId: "update_order" },
      { id: "priority", type: "integer", inlineEditActionTypeId: "update_order" },
      { id: "description", type: "string" }
    ]
  } as ObjectType;
}

function inlineEditAction(): ActionType {
  return {
    id: "update_order",
    version: "1",
    title: "Update order",
    description: "Update an order",
    operation: "update",
    objectTypes: ["Order"],
    ontology: {
      primaryObjectType: "Order",
      affectedObjectTypes: ["Order"],
      effectObjectTypes: ["Order"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      {
        id: "order",
        label: "Order",
        type: "object_ref",
        required: true,
        objectType: "Order",
        defaultValue: { kind: "current_object" }
      },
      {
        id: "status_value",
        label: "Status",
        type: "string",
        required: true,
        defaultValue: { kind: "object_property", objectParameterId: "order", propertyId: "status" }
      },
      {
        id: "priority_value",
        label: "Priority",
        type: "number",
        required: true,
        defaultValue: { kind: "object_property", objectParameterId: "order", propertyId: "priority" }
      }
    ],
    validationRules: [],
    effects: [{
      id: "update-order",
      description: "Update order properties",
      kind: "update",
      target: "Order",
      targetObjectTypeId: "Order",
      objectParameterId: "order",
      propertyMappings: [
        { propertyId: "status", value: { source: "parameter", parameterId: "status_value" } },
        { propertyId: "priority", value: { source: "parameter", parameterId: "priority_value" } }
      ]
    }],
    requiredToolboxes: [],
    guardrails: []
  };
}
