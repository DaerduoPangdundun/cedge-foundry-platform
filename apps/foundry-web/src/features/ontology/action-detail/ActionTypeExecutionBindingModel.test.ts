import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { ActionType } from "../../../shared/types";
import {
  actionTypeExecutionBindingRevisionPayload,
  actionTypeExecutionOperation,
  actionTypeExecutionSourceOptions
} from "./ActionTypeExecutionBindingModel";

const updateAction = {
  id: "update-vessel",
  version: "1.0.0",
  title: "Update vessel",
  description: "",
  operation: "update",
  objectTypes: ["Vessel"],
  ontology: { primaryObjectType: "Vessel", affectedObjectTypes: ["Vessel"], effectObjectTypes: ["Vessel"] },
  riskLevel: "medium",
  executionMode: "proposal_only",
  approvalRequired: false,
  realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
  parameters: [{ id: "vessel", type: "object_ref" }, { id: "revision", type: "string" }],
  validationRules: [],
  effects: [{
    id: "update-vessel",
    kind: "update",
    target: "Vessel",
    description: "",
    objectParameterId: "vessel"
  }],
  requiredToolboxes: [],
  guardrails: []
} as ActionType;

const registry = {
  sourceTypes: [
    { id: "wrs", name: "WRS", capabilities: ["governed_writeback"] },
    { id: "read-only", name: "Read only", capabilities: ["sync"] }
  ],
  sources: [
    { id: "ready", name: "Ready source", kind: "wrs", status: "ready", objectRefs: ["Vessel", "Movement"] },
    { id: "blocked", name: "Blocked source", kind: "wrs", status: "blocked", objectRefs: ["Vessel"] },
    { id: "read-only", name: "Read source", kind: "read-only", status: "ready", objectRefs: ["Vessel"] }
  ]
} as unknown as DataConnectionRegistryResponse;

describe("ActionTypeExecutionBindingModel", () => {
  it("derives update identity only from the governed object rule", () => {
    expect(actionTypeExecutionOperation(updateAction)).toEqual({
      action: "update",
      recordIdParameterId: "vessel"
    });
    expect(actionTypeExecutionOperation({
      ...updateAction,
      parameters: [...updateAction.parameters!, { id: "otherVessel", type: "object_ref" }],
      effects: [...updateAction.effects!, {
        ...updateAction.effects![0]!,
        id: "second",
        objectParameterId: "otherVessel"
      }]
    })).toEqual({
      action: "update",
      recordIdParameterId: "vessel",
      recordIdParameterIds: ["vessel", "otherVessel"],
      multiRecord: true
    });
  });

  it("creates an explicit reconciliation-bound revision for multiple object records", () => {
    const multiRecordAction = {
      ...updateAction,
      parameters: [
        ...updateAction.parameters!,
        { id: "otherVessel", type: "object_ref" },
        { id: "otherRevision", type: "string" }
      ],
      effects: [...updateAction.effects!, {
        ...updateAction.effects![0]!,
        id: "update-other-vessel",
        objectParameterId: "otherVessel"
      }]
    } as ActionType;

    expect(actionTypeExecutionBindingRevisionPayload(
      multiRecordAction,
      actionTypeExecutionSourceOptions(registry)[1]!,
      undefined,
      { vessel: "revision", otherVessel: "otherRevision" }
    )).toMatchObject({
      executor: {
        dataConnection: {
          action: "update",
          recordIdParameterId: "vessel",
          expectedRevisionParameterIdsByObjectParameterId: {
            vessel: "revision",
            otherVessel: "otherRevision"
          },
          multiRecordWriteMode: "partial_with_reconciliation"
        }
      }
    });
    expect(() => actionTypeExecutionBindingRevisionPayload(
      multiRecordAction,
      actionTypeExecutionSourceOptions(registry)[1]!,
      "revision"
    )).toThrow(/one expected revision parameter per object parameter/);
  });

  it("offers only ready sources whose registered type supports governed writeback", () => {
    expect(actionTypeExecutionSourceOptions(registry)).toEqual([
      expect.objectContaining({ sourceId: "ready", objectRef: "Movement", sourceTypeId: "wrs" }),
      expect.objectContaining({ sourceId: "ready", objectRef: "Vessel", sourceTypeId: "wrs" })
    ]);
  });

  it("creates an approval-bound executor revision without changing the environment flag", () => {
    expect(actionTypeExecutionBindingRevisionPayload(
      updateAction,
      actionTypeExecutionSourceOptions(registry)[1]!,
      "revision"
    )).toMatchObject({
      id: "update-vessel",
      executionMode: "executor_v0",
      approvalRequired: true,
      realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
      executor: {
        name: "data_connection_writeback",
        supported: true,
        dataConnection: {
          sourceTypeId: "wrs",
          sourceId: "ready",
          objectRef: "Vessel",
          action: "update",
          objectStorageVersion: "osv2",
          recordIdParameterId: "vessel",
          expectedRevisionParameterId: "revision"
        }
      }
    });
  });

  it("creates a dynamic approval-bound executor for one Interface create or update rule", () => {
    const interfaceAction = {
      ...updateAction,
      id: "update-ticket",
      effects: [{
        id: "update-ticket",
        kind: "update_interface",
        target: "Ticket",
        description: "",
        interface: {
          interfaceId: "Ticket",
          operation: "update",
          implementingObjectTypeIds: ["Bug", "FeatureRequest"],
          interfaceReferenceParameterId: "ticket"
        }
      }]
    } as ActionType;

    expect(actionTypeExecutionOperation(interfaceAction)).toEqual({
      action: "update",
      interfaceId: "Ticket",
      dynamicInterface: true
    });
    expect(actionTypeExecutionBindingRevisionPayload(interfaceAction)).toMatchObject({
      id: "update-ticket",
      executionMode: "executor_v0",
      approvalRequired: true,
      executor: {
        name: "interface_data_connection_writeback",
        supported: true
      }
    });
    expect(
      (actionTypeExecutionBindingRevisionPayload(interfaceAction).executor as Record<string, unknown>)
        .dataConnection
    ).toBeUndefined();
  });

  it("uses the dynamic Interface executor for link rules without a fixed source", () => {
    const linkAction = {
      ...updateAction,
      id: "assign-ticket-owner",
      effects: [{
        id: "assign-ticket-owner",
        kind: "create_interface_link",
        target: "Ticket.owner",
        description: "",
        interface: {
          interfaceId: "Ticket",
          operation: "create_link",
          implementingObjectTypeIds: ["Bug"],
          linkConstraintId: "owner",
          sourceParameterId: "ticket",
          targetParameterId: "owner"
        }
      }]
    } as ActionType;

    expect(actionTypeExecutionOperation(linkAction)).toEqual({
      action: "create_link",
      interfaceId: "Ticket",
      dynamicInterface: true
    });
    expect(actionTypeExecutionBindingRevisionPayload(linkAction)).toMatchObject({
      executionMode: "executor_v0",
      approvalRequired: true,
      executor: {
        name: "interface_data_connection_writeback",
        supported: true
      }
    });
  });
});
