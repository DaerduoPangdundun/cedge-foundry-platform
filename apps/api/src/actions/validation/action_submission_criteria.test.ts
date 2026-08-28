import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateActionParameterOverride,
  evaluateActionSubmissionCriteria
} from "./action_submission_criteria.js";

describe("action submission criteria", () => {
  const criteria = {
    logic: "all" as const,
    conditions: [{
      id: "ticket-open",
      left: { source: "parameter" as const, parameterId: "ticket", propertyId: "status" },
      operator: "is" as const,
      right: { source: "static" as const, value: "Open" }
    }, {
      id: "flight-controller",
      left: { source: "current_user" as const, userAttribute: "group_ids" as const },
      operator: "includes" as const,
      right: { source: "static" as const, value: "flight-controllers" }
    }],
    failureMessage: "Ticket must be open and the user must be a flight controller."
  };

  it("passes parameter-property and current-user group conditions", () => {
    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria,
      parameters: { ticket: { properties: { status: "Open" } } },
      principal: { id: "user-1", groups: ["flight-controllers"] }
    }), { ok: true, failedConditionIds: [] });
  });

  it("fails closed with the configured failure message", () => {
    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria,
      parameters: { ticket: { properties: { status: "Closed" } } },
      principal: { id: "user-1", groups: [] }
    }), {
      ok: false,
      failedConditionIds: ["ticket-open", "flight-controller"],
      message: "Ticket must be open and the user must be a flight controller."
    });
  });

  it("evaluates nested expression groups and server-owned execution context", () => {
    const expression = {
      version: "expression-v1" as const,
      logic: "all" as const,
      conditions: [],
      failureMessage: "Submission is unavailable.",
      root: {
        id: "root",
        kind: "group" as const,
        operator: "all" as const,
        failureMessage: "Submission is unavailable.",
        children: [{
          id: "eligible-user",
          kind: "group" as const,
          operator: "any" as const,
          failureMessage: "Only planners or controllers may submit.",
          children: [{
            kind: "condition" as const,
            condition: {
              id: "planner",
              left: { source: "current_user" as const, userAttribute: "group_ids" as const },
              operator: "includes" as const,
              right: { source: "static" as const, value: "planners" }
            },
            failureMessage: "Planner membership is required."
          }, {
            kind: "condition" as const,
            condition: {
              id: "controller",
              left: { source: "current_user" as const, userAttribute: "group_ids" as const },
              operator: "includes" as const,
              right: { source: "static" as const, value: "controllers" }
            },
            failureMessage: "Controller membership is required."
          }]
        }, {
          kind: "condition" as const,
          condition: {
            id: "scenario-only",
            left: { source: "execution_context" as const, executionContextAttribute: "ontology_scenario" as const },
            operator: "is" as const,
            right: { source: "static" as const, value: true }
          },
          failureMessage: "Run this Action from an Ontology scenario."
        }]
      }
    };

    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria: expression,
      principal: { id: "user-1", groups: ["controllers"] },
      executionContext: { ontologyScenario: true }
    }), { ok: true, failedConditionIds: [] });

    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria: expression,
      principal: { id: "user-1", groups: [] },
      executionContext: { ontologyScenario: false }
    }), {
      ok: false,
      failedConditionIds: ["planner", "controller", "scenario-only"],
      message: "Only planners or controllers may submit. Run this Action from an Ontology scenario."
    });
  });

  it("supports NONE groups and treats an empty root as no submission restriction", () => {
    const expression = {
      version: "expression-v1" as const,
      logic: "all" as const,
      conditions: [],
      failureMessage: "",
      root: {
        id: "root",
        kind: "group" as const,
        operator: "none" as const,
        failureMessage: "Blocked users cannot submit.",
        children: [{
          kind: "condition" as const,
          condition: {
            id: "blocked",
            left: { source: "parameter" as const, parameterId: "blocked" },
            operator: "is" as const,
            right: { source: "static" as const, value: true }
          },
          failureMessage: "This user is blocked."
        }]
      }
    };
    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria: expression,
      parameters: { blocked: true }
    }), { ok: false, failedConditionIds: ["blocked"], message: "This user is blocked." });
    assert.deepEqual(evaluateActionSubmissionCriteria({
      criteria: { ...expression, root: { ...expression.root, children: [] } }
    }), { ok: true, failedConditionIds: [] });
  });

  it("evaluates parameter override expression blocks and rejects empty blocks", () => {
    const override = {
      id: "manager-in-scenario",
      version: "expression-v1" as const,
      condition: {
        id: "manager",
        left: { source: "current_user" as const, userAttribute: "group_ids" as const },
        operator: "includes" as const,
        right: { source: "static" as const, value: "manager" }
      },
      when: {
        id: "manager-in-scenario-when",
        kind: "group" as const,
        operator: "all" as const,
        failureMessage: "",
        children: [{
          kind: "condition" as const,
          condition: {
            id: "manager",
            left: { source: "current_user" as const, userAttribute: "group_ids" as const },
            operator: "includes" as const,
            right: { source: "static" as const, value: "manager" }
          },
          failureMessage: ""
        }, {
          kind: "condition" as const,
          condition: {
            id: "scenario",
            left: { source: "execution_context" as const, executionContextAttribute: "ontology_scenario" as const },
            operator: "is" as const,
            right: { source: "static" as const, value: true }
          },
          failureMessage: ""
        }]
      }
    };

    assert.equal(evaluateActionParameterOverride(override, {
      principal: { id: "manager-1", groups: ["manager"] },
      executionContext: { ontologyScenario: true }
    }), true);
    assert.equal(evaluateActionParameterOverride(override, {
      principal: { id: "manager-1", groups: ["manager"] },
      executionContext: { ontologyScenario: false }
    }), false);
    assert.equal(evaluateActionParameterOverride({
      ...override,
      when: { ...override.when, children: [] }
    }, {}), false);
  });
});
