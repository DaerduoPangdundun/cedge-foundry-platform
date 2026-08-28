import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicBlockDefinition, LogicFunctionRunRequest } from "#shared/logic";
import { previewBlockInput, resolveLogicValueRef } from "./platform_logic_block_input_model.js";

describe("platform logic block input model", () => {
  it("maps explicit input bindings from execution context, request input, and literals", () => {
    const block = blockDefinition({
      inputBindings: {
        category: "triage.category",
        requestText: "supportRequestText",
        severityRank: "literal:3",
        reviewed: "literal:true"
      }
    });

    assert.deepEqual(previewBlockInput(block, runRequest(), {
      triage: { category: "Maintenance" }
    }), {
      category: "Maintenance",
      requestText: "the shower will not turn on",
      severityRank: 3,
      reviewed: true
    });
  });

  it("uses declared inputRefs when no explicit input bindings exist", () => {
    const block = blockDefinition({
      inputRefs: ["supportRequestText", "category"]
    });

    assert.deepEqual(previewBlockInput(block, runRequest(), {
      category: "Maintenance"
    }), {
      supportRequestText: "the shower will not turn on",
      category: "Maintenance"
    });
  });

  it("does not inject the whole request when a block declares no inputs", () => {
    assert.deepEqual(previewBlockInput({
      id: "empty",
      kind: "create_variable",
      label: "Empty"
    }, {
      functionId: "logic.test",
      input: { vessel: { objectId: "vessel-1" }, windSpeed: 12 }
    }, {}), {});
  });

  it("does not guess values for unbound or misspelled input refs", () => {
    const block = blockDefinition({
      inputRefs: ["requestText", "category", "severity", "reportingGuest"]
    });

    assert.deepEqual(previewBlockInput(block, {
      ...runRequest(),
      input: {
        supportRequestText: "the shower will not turn on",
        guestName: "Gena"
      }
    }, {
      supportRequestText: "the shower will not turn on",
      guestName: "Gena",
      llmAnswer: {
        category: "Maintenance",
        severity: "High"
      }
    }), {
      requestText: undefined,
      category: undefined,
      severity: undefined,
      reportingGuest: undefined
    });
  });

  it("resolves dotted refs without treating object parents as terminal values", () => {
    assert.equal(resolveLogicValueRef({ triage: { category: "Maintenance" } }, "triage.category"), "Maintenance");
    assert.equal(resolveLogicValueRef({ "triage.category": "Override" }, "triage.category"), "Override");
    assert.equal(resolveLogicValueRef({ triage: null }, "triage.category"), undefined);
  });

  it("fails closed for inherited and prototype-related value references", () => {
    const inherited = Object.create({ secret: "inherited" }) as Record<string, unknown>;
    inherited.visible = "own";
    assert.equal(resolveLogicValueRef(inherited, "visible"), "own");
    assert.equal(resolveLogicValueRef(inherited, "secret"), undefined);
    assert.equal(resolveLogicValueRef({}, "__proto__.polluted"), undefined);
    assert.equal(resolveLogicValueRef({ nested: {} }, "nested.constructor.name"), undefined);
  });
});

function blockDefinition(patch: Partial<LogicBlockDefinition>): LogicBlockDefinition {
  return {
    id: "block",
    kind: "apply_action",
    label: "Create Support Request",
    ...patch
  };
}

function runRequest(): LogicFunctionRunRequest {
  return {
    functionId: "logic.support",
    input: {
      supportRequestText: "the shower will not turn on"
    },
    mode: "proposal",
    actor: "test",
    dryRun: true
  };
}
