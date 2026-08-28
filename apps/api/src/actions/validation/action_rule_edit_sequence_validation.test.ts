import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionEffectDefinition, ActionTypeDefinition, WriteProposalRequest } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { actionRuleEditSequenceError } from "./action_rule_edit_sequence_validation.js";

describe("actionRuleEditSequenceError", () => {
  it("rejects deleting an object before modifying that same resolved object", () => {
    const error = validate([
      objectEffect("delete-first", "delete", "ticket"),
      objectEffect("update-second", "update", "ticket")
    ], { ticket: { objectTypeId: "Ticket", objectId: "T-1" } });

    assert.match(error ?? "", /delete an object before modifying it/);
    assert.match(error ?? "", /Ticket\/T-1/);
  });

  it("rejects modifying an object before a create resolves to the same primary key", () => {
    const create = objectEffect("create-second", "create");
    create.propertyMappings = [{
      propertyId: "ticketId",
      value: { source: "parameter", parameterId: "newTicketId" }
    }];
    const error = validate([
      objectEffect("update-first", "update", "ticket"),
      create
    ], {
      ticket: { objectTypeId: "Ticket", objectId: "T-1" },
      newTicketId: "T-1"
    });

    assert.match(error ?? "", /modify an object before adding it/);
  });

  it("rejects creating the same primary key twice but permits distinct objects", () => {
    const first = createEffect("create-first", "firstId");
    const second = createEffect("create-second", "secondId");

    assert.match(
      validate([first, second], { firstId: "T-1", secondId: "T-1" }) ?? "",
      /create the same object twice/
    );
    assert.equal(validate([first, second], { firstId: "T-1", secondId: "T-2" }), undefined);
  });

  it("allows multiple ordered modifications because later property mappings win", () => {
    assert.equal(validate([
      objectEffect("update-first", "update", "ticket"),
      objectEffect("update-second", "update", "ticket")
    ], { ticket: { objectTypeId: "Ticket", objectId: "T-1" } }), undefined);
  });
});

function validate(effects: ActionEffectDefinition[], parameters: Record<string, unknown>): string | undefined {
  return actionRuleEditSequenceError(actionType(effects), {
    question: "test",
    parameters
  } as WriteProposalRequest, ontology());
}

function createEffect(id: string, parameterId: string): ActionEffectDefinition {
  const effect = objectEffect(id, "create");
  effect.propertyMappings = [{
    propertyId: "ticketId",
    value: { source: "parameter", parameterId }
  }];
  return effect;
}

function objectEffect(
  id: string,
  kind: "create" | "update" | "delete",
  objectParameterId?: string
): ActionEffectDefinition {
  return {
    id,
    kind,
    target: "Ticket",
    description: id,
    ...(objectParameterId ? { objectParameterId } : {})
  };
}

function actionType(effects: ActionEffectDefinition[]): ActionTypeDefinition {
  return {
    id: "edit_ticket",
    version: "1",
    title: "Edit ticket",
    description: "",
    operation: "update",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects,
    requiredToolboxes: [],
    guardrails: []
  };
}

function ontology(): OntologyRegistryResponse {
  return {
    objectTypes: [{ id: "Ticket", primaryKey: "ticketId", properties: [] }]
  } as unknown as OntologyRegistryResponse;
}
