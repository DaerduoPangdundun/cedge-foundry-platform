import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { buildActionTestRunPlan } from "./action_test_run_plan.js";

describe("Action Test Run plan", () => {
  it("requires confirmation for the exact result-producing external call manifest", () => {
    const first = buildActionTestRunPlan({
      actionType: action(),
      principal: { id: "operator", groups: ["operators"], markingIds: ["maritime"] },
      request: { definitionVersion: "7", parameters: { approved: true } },
      generatedAt: "2026-08-23T00:00:00.000Z"
    });
    assert.equal(first.status, "confirmation_required");
    assert.deepEqual(first.externalCalls.map((call) => call.kind), ["function", "writeback_webhook"]);
    assert.deepEqual(first.skippedPostEffects.map((effect) => effect.kind), [
      "side_effect_webhook", "notification", "schedule"
    ]);
    assert.equal(first.ontologyEditsApplied, false);
    assert.equal(first.externalCallsExecuted, false);

    const confirmed = buildActionTestRunPlan({
      actionType: action(),
      principal: { id: "operator", groups: ["operators"], markingIds: ["maritime"] },
      request: {
        definitionVersion: "7",
        parameters: { approved: true },
        acknowledgedExternalCallDigest: first.externalCallDigest
      }
    });
    assert.equal(confirmed.status, "ready");
  });

  it("fails closed for unsaved versions, table layouts, authorization and undeclared Function calls", () => {
    const definition = action();
    definition.form = { layout: "table", contentOrder: [] };
    definition.effects[0]!.function!.externalCalls = undefined;
    definition.authorization = {
      ...definition.authorization,
      requiredActorMarkings: ["maritime"]
    };
    const result = buildActionTestRunPlan({
      actionType: definition,
      principal: { id: "viewer", groups: [], markingIds: [] },
      request: { definitionVersion: "draft", parameters: { approved: false } },
      resourceAccessBlockers: ["Current principal has no project write access."]
    });
    assert.equal(result.status, "blocked");
    assert.ok(result.blockers.some((blocker) => blocker.includes("saved definition version")));
    assert.ok(result.blockers.some((blocker) => blocker.includes("form layout")));
    assert.ok(result.blockers.some((blocker) => blocker.includes("allowed Action submission group")));
    assert.ok(result.blockers.some((blocker) => blocker.includes("retired Action marking fields")));
    assert.ok(result.blockers.some((blocker) => blocker.includes("External-call capability is undeclared")));
  });

  it("never returns secret Action parameters in a plan response", () => {
    const definition = action();
    definition.parameters.push({ id: "token", label: "Token", type: "string", required: true, secret: true });
    const result = buildActionTestRunPlan({
      actionType: definition,
      principal: { id: "operator", groups: ["operators"], markingIds: ["maritime"] },
      request: { definitionVersion: "7", parameters: { approved: true, token: "secret-value" } }
    });
    assert.equal(result.normalizedParameters.token, "[REDACTED]");
    assert.equal(JSON.stringify(result).includes("secret-value"), false);
  });

  it("binds a webhook input Function into the confirmation digest only with explicit immutable metadata", () => {
    const definition = action();
    const webhook = definition.effects.find((effect) => effect.id === "erp-writeback")!.webhook!;
    webhook.inputFunctionId = "buildErpRequest";
    const blocked = buildActionTestRunPlan({
      actionType: definition,
      principal: { id: "operator", groups: ["operators"], markingIds: ["maritime"] },
      request: { definitionVersion: "7", parameters: { approved: true } }
    });
    assert.equal(blocked.status, "blocked");
    assert.ok(blocked.blockers.some((blocker) => blocker.includes("buildErpRequest")));

    webhook.inputFunctionVersion = "2.1.0";
    webhook.inputFunctionExternalCalls = false;
    const confirmable = buildActionTestRunPlan({
      actionType: definition,
      principal: { id: "operator", groups: ["operators"], markingIds: ["maritime"] },
      request: { definitionVersion: "7", parameters: { approved: true } }
    });
    assert.equal(confirmable.status, "confirmation_required");
    assert.deepEqual(confirmable.externalCalls.map((call) => call.kind), [
      "function",
      "webhook_input_function",
      "writeback_webhook"
    ]);
    assert.ok(confirmable.externalCalls.some((call) => call.id.includes("@2.1.0")));
  });
});

function action(): ActionTypeDefinition {
  return {
    id: "action:port-call:update",
    version: "7",
    title: "Update port call",
    description: "Update a port call",
    projectId: "project-one",
    operation: "update_document",
    objectTypes: ["PortCall"],
    ontology: {
      primaryObjectType: "PortCall",
      affectedObjectTypes: ["PortCall"],
      effectObjectTypes: ["PortCall"]
    },
    riskLevel: "high",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
    parameters: [{ id: "approved", label: "Approved", type: "boolean", required: true }],
    form: { layout: "form", contentOrder: ["approved"] },
    submissionCriteria: {
      logic: "all",
      failureMessage: "Approval must be true.",
      conditions: [{
        id: "approved",
        left: { source: "parameter", parameterId: "approved" },
        operator: "is",
        right: { source: "static", value: true }
      }]
    },
    authorization: { allowedGroups: ["operators"] },
    validationRules: [],
    effects: [
      {
        id: "compute",
        kind: "function",
        target: "PortCall",
        description: "Compute edits",
        function: {
          functionId: "computePortCall",
          version: "1.0.0",
          autoUpgrade: false,
          inputMappings: [],
          provenanceObjectTypeIds: ["PortCall"],
          externalCalls: false
        }
      },
      {
        id: "erp-writeback",
        kind: "webhook",
        target: "PortCall",
        description: "Write ERP",
        webhook: { webhookId: "erp", mode: "writeback", inputMappings: [] }
      },
      {
        id: "audit-webhook",
        kind: "webhook",
        target: "PortCall",
        description: "Audit",
        webhook: { webhookId: "audit", mode: "side_effect", inputMappings: [] }
      },
      { id: "notify", kind: "notify", target: "PortCall", description: "Notify" },
      { id: "schedule", kind: "schedule", target: "PortCall", description: "Schedule" }
    ],
    requiredToolboxes: [],
    guardrails: []
  };
}
