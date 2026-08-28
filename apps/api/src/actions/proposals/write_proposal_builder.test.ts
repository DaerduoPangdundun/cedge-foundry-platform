import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, WriteProposalRequest } from "#shared/actions";
import { createProposalRecord } from "./write_proposal_builder.js";

describe("governed write proposal builder", () => {
  it("compiles ordered updates for one object and lets later property mappings win", () => {
    const actionType: ActionTypeDefinition = {
      id: "compile-ticket-updates",
      version: "1.0.0",
      title: "Compile ticket updates",
      description: "Compile ordered rules into one object edit.",
      operation: "unknown",
      objectTypes: ["Ticket"],
      ontology: {
        primaryObjectType: "Ticket",
        affectedObjectTypes: ["Ticket"],
        effectObjectTypes: ["Ticket"]
      },
      riskLevel: "medium",
      executionMode: "proposal_only",
      approvalRequired: true,
      realWriteEnvironmentFlag: "TEST_ACTION_WRITES",
      parameters: [{
        id: "ticket",
        label: "Ticket",
        type: "object_ref",
        required: true,
        objectType: "Ticket"
      }, {
        id: "status",
        label: "Status",
        type: "string",
        required: true
      }],
      validationRules: [],
      effects: [{
        id: "set-requested-status",
        kind: "update",
        target: "Ticket",
        objectParameterId: "ticket",
        description: "Set requested status",
        propertyMappings: [{
          propertyId: "status",
          value: { source: "parameter", parameterId: "status" }
        }, {
          propertyId: "auditSource",
          value: { source: "static", value: "first-rule" }
        }]
      }, {
        id: "enforce-final-status",
        kind: "update",
        target: "Ticket",
        objectParameterId: "ticket",
        description: "Enforce final status",
        propertyMappings: [{
          propertyId: "status",
          value: { source: "static", value: "reviewed" }
        }, {
          propertyId: "updatedBy",
          value: { source: "current_user" }
        }]
      }],
      requiredToolboxes: [],
      guardrails: []
    };
    const request: WriteProposalRequest & { organizationId: string; spaceId: string } = {
      actionTypeId: actionType.id,
      operation: "unknown",
      question: "Update ticket?",
      organizationId: "org-one",
      spaceId: "space-one",
      requestedBy: "operator-one",
      parameters: {
        ticket: { objectTypeId: "Ticket", objectId: "T-42" },
        status: "pending"
      }
    };

    const proposal = createProposalRecord(request, [actionType]);

    assert.equal(proposal.actions.length, 1);
    assert.equal(proposal.actions[0]?.id, "set-requested-status");
    assert.deepEqual(proposal.actions[0]?.sourceRuleIds, [
      "set-requested-status",
      "enforce-final-status"
    ]);
    assert.equal(proposal.actions[0]?.target, "Ticket/T-42");
    assert.deepEqual(proposal.actions[0]?.payloadPreview, {
      status: "reviewed",
      auditSource: "first-rule",
      updatedBy: "operator-one"
    });
  });

  it("does not merge updates that resolve to different objects", () => {
    const actionType = twoTargetActionType();
    const proposal = createProposalRecord({
      actionTypeId: actionType.id,
      operation: "unknown",
      question: "Update both tickets?",
      organizationId: "org-one",
      spaceId: "space-one",
      parameters: {
        first: { objectTypeId: "Ticket", objectId: "T-1" },
        second: { objectTypeId: "Ticket", objectId: "T-2" }
      }
    }, [actionType]);

    assert.deepEqual(proposal.actions.map((action) => action.target), ["Ticket/T-1", "Ticket/T-2"]);
  });
});

function twoTargetActionType(): ActionTypeDefinition {
  return {
    id: "two-ticket-updates",
    version: "1.0.0",
    title: "Two ticket updates",
    description: "Keep distinct objects distinct.",
    operation: "unknown",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_ACTION_WRITES",
    parameters: ["first", "second"].map((id) => ({
      id,
      label: id,
      type: "object_ref" as const,
      required: true,
      objectType: "Ticket"
    })),
    validationRules: [],
    effects: ["first", "second"].map((objectParameterId) => ({
      id: `update-${objectParameterId}`,
      kind: "update" as const,
      target: "Ticket",
      objectParameterId,
      description: `Update ${objectParameterId}`,
      propertyMappings: [{
        propertyId: "marker",
        value: { source: "static" as const, value: objectParameterId }
      }]
    })),
    requiredToolboxes: [],
    guardrails: []
  };
}
