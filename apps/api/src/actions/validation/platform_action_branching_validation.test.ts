import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { validatePlatformActionBranching } from "./platform_action_branching_validation.js";

describe("platform Action branching validation", () => {
  it("reports overrides without a matching side-effect capability", () => {
    const action = actionType();
    action.branching = {
      webhooks: "enabled",
      functionsWithExternalCalls: "enabled",
      notifications: "default_recipients"
    };

    assert.deepEqual(
      validatePlatformActionBranching(action).map((issue) => issue.value),
      ["webhooks", "functionsWithExternalCalls", "notifications"]
    );
  });

  it("accepts declared capabilities and treats undeclared Function calls as requiring an override", () => {
    const action = actionType();
    action.branching = {
      webhooks: "enabled",
      functionsWithExternalCalls: "enabled",
      notifications: "branch_owner"
    };
    action.effects = [{
      id: "webhook",
      kind: "webhook",
      target: "webhook",
      description: "Webhook"
    }, {
      id: "function",
      kind: "function",
      target: "function",
      description: "Function",
      function: {
        functionId: "function",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: []
      }
    }, {
      id: "notification",
      kind: "notify",
      target: "notifications",
      description: "Notification"
    }];

    assert.deepEqual(validatePlatformActionBranching(action), []);
  });
});

function actionType(): ActionTypeDefinition {
  return {
    id: "branch-action",
    version: "1.0.0",
    title: "Branch Action",
    description: "Branch Action",
    operation: "update",
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
