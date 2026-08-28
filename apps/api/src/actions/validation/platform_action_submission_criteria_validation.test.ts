import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { validatePlatformActionSubmissionCriteria } from "./platform_action_submission_criteria_validation.js";

describe("platform Action submission criteria validation", () => {
  it("accepts a nested expression-v1 definition", () => {
    const action = actionType();
    action.submissionCriteria = expressionCriteria();

    assert.deepEqual(validatePlatformActionSubmissionCriteria(action), []);
  });

  it("rejects unsafe negative membership, empty nested groups, and duplicate ids", () => {
    const action = actionType();
    const criteria = expressionCriteria();
    criteria.root!.children = [{
      id: "duplicate",
      kind: "group",
      operator: "all",
      failureMessage: "A group is required.",
      children: []
    }, {
      kind: "condition",
      condition: {
        id: "duplicate",
        left: { source: "current_user", userAttribute: "group_ids" },
        operator: "is_not",
        right: { source: "static", value: "blocked" }
      },
      failureMessage: "Blocked group members cannot submit."
    }];
    action.submissionCriteria = criteria;

    const messages = validatePlatformActionSubmissionCriteria(action).map((issue) => issue.message);
    assert.ok(messages.some((message) => message.includes("must contain at least one child")));
    assert.ok(messages.some((message) => message.includes("duplicate node id duplicate")));
    assert.ok(messages.some((message) => message.includes("must not grant access through a negative group")));
  });
});

function expressionCriteria(): NonNullable<ActionTypeDefinition["submissionCriteria"]> {
  return {
    version: "expression-v1",
    logic: "all",
    conditions: [],
    failureMessage: "Submission is unavailable.",
    root: {
      id: "root",
      kind: "group",
      operator: "all",
      failureMessage: "Submission is unavailable.",
      children: [{
        kind: "condition",
        condition: {
          id: "scenario",
          left: { source: "execution_context", executionContextAttribute: "ontology_scenario" },
          operator: "is",
          right: { source: "static", value: true }
        },
        failureMessage: "Run this Action from an Ontology scenario."
      }]
    }
  };
}

function actionType(): ActionTypeDefinition {
  return {
    id: "SupportRequest.submit",
    version: "1.0.0",
    title: "Submit support request",
    description: "",
    operation: "submit",
    executionMode: "executor_v0",
    realWriteEnvironmentFlag: "TEST_REAL_WRITE_ENABLED",
    approvalRequired: false,
    riskLevel: "low",
    objectTypes: ["SupportRequest"],
    ontology: {
      primaryObjectType: "SupportRequest",
      affectedObjectTypes: ["SupportRequest"],
      effectObjectTypes: ["SupportRequest"]
    },
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: { name: "function", supported: true, notes: [] },
    guardrails: []
  };
}
