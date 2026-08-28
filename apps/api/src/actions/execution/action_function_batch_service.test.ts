import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import {
  ACTION_FUNCTION_BATCH_CALL_MAX,
  prepareActionFunctionBatch
} from "./action_function_batch_service.js";

describe("Action Function batch preparation", () => {
  it("validates every call and persists authoritative default-expanded parameters", async () => {
    const result = await prepareActionFunctionBatch(
      batchRequest([{
        itemId: "call-1",
        parameters: { ticketId: "T-1", priority: "high" }
      }, {
        itemId: "call-2",
        parameters: { ticketId: "T-2", priority: "low" }
      }]),
      batchAction(),
      {
        actionType: batchAction(),
        principal: {
          id: "operator",
          roles: [],
          groups: [],
          permissions: []
        }
      }
    );

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.request.parameters, undefined);
    assert.equal(result.request.target, "Ticket.resolve-batch/function-batch");
    assert.deepEqual(result.request.functionBatch?.items, [{
      itemId: "call-1",
      parameters: { ticketId: "T-1", priority: "high", source: "operator" }
    }, {
      itemId: "call-2",
      parameters: { ticketId: "T-2", priority: "low", source: "operator" }
    }]);
  });

  it("fails the whole batch before Function execution when one call is invalid", async () => {
    const result = await prepareActionFunctionBatch(
      batchRequest([{
        itemId: "call-1",
        parameters: { ticketId: "T-1", priority: "high" }
      }, {
        itemId: "call-2",
        parameters: { ticketId: "T-2" }
      }]),
      batchAction(),
      { actionType: batchAction() }
    );

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.body.error, /item 'call-2'.*parameter 'priority' is required/);
  });

  it("rejects duplicate identities and the official 10,000-call limit", async () => {
    const duplicate = await prepareActionFunctionBatch(
      batchRequest([{
        itemId: "same",
        parameters: { ticketId: "T-1", priority: "high" }
      }, {
        itemId: "same",
        parameters: { ticketId: "T-2", priority: "low" }
      }]),
      batchAction(),
      { actionType: batchAction() }
    );
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) assert.match(duplicate.body.error, /itemId 'same' is duplicated/);

    const tooLarge = await prepareActionFunctionBatch(
      batchRequest(Array.from({ length: ACTION_FUNCTION_BATCH_CALL_MAX + 1 }, (_, index) => ({
        itemId: `call-${index}`,
        parameters: {}
      }))),
      batchAction(),
      { actionType: batchAction() }
    );
    assert.equal(tooLarge.ok, false);
    if (!tooLarge.ok) assert.match(tooLarge.body.error, /10,000 Action call limit/);
  });
});

function batchRequest(
  items: NonNullable<WriteProposalRequest["functionBatch"]>["items"]
): WriteProposalRequest {
  return {
    question: "Resolve tickets?",
    actionTypeId: "Ticket.resolve-batch",
    projectId: "project-1",
    organizationId: "org-1",
    spaceId: "space-1",
    requestedBy: "operator",
    target: "Ticket",
    functionBatch: {
      mode: "function_batch",
      items
    }
  };
}

function batchAction(): ActionTypeDefinition {
  return {
    id: "Ticket.resolve-batch",
    version: "1.0.0",
    title: "Resolve tickets",
    description: "Resolve ticket calls in one Function execution.",
    operation: "resolve_tickets",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [{
      id: "ticketId",
      label: "Ticket ID",
      type: "string",
      required: true
    }, {
      id: "priority",
      label: "Priority",
      type: "string",
      required: true,
      enumValues: ["high", "low"]
    }, {
      id: "source",
      label: "Source",
      type: "string",
      required: true,
      defaultValue: { kind: "static", value: "operator" }
    }],
    validationRules: [],
    effects: [{
      id: "resolve-function",
      kind: "function",
      target: "logic.resolve-ticket-batch",
      description: "Resolve ticket batch",
      function: {
        functionId: "logic.resolve-ticket-batch",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: ["Ticket"],
        batchExecution: {
          enabled: true,
          listInputId: "requests",
          itemMappings: [{
            fieldId: "ticketId",
            parameterId: "ticketId"
          }, {
            fieldId: "priority",
            parameterId: "priority"
          }, {
            fieldId: "source",
            parameterId: "source"
          }]
        }
      }
    }],
    requiredToolboxes: [],
    executor: {
      name: "logic_function",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}
