import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  actionBranchingCapabilities,
  actionBranchingHasExternalRisk,
  DEFAULT_ACTION_BRANCHING_POLICY,
  editableActionBranchingPolicy
} from "./ActionTypeBranchingModel";

describe("ActionTypeBranchingModel", () => {
  it("defaults every branch side effect to fail closed", () => {
    expect(editableActionBranchingPolicy(actionType())).toEqual(DEFAULT_ACTION_BRANCHING_POLICY);
    expect(actionBranchingHasExternalRisk(DEFAULT_ACTION_BRANCHING_POLICY)).toBe(false);
  });

  it("preserves explicit branch overrides and treats default recipients as external risk", () => {
    const definition = actionType();
    definition.branching = {
      webhooks: "enabled",
      functionsWithExternalCalls: "enabled",
      notifications: "default_recipients"
    };

    const policy = editableActionBranchingPolicy(definition);
    expect(policy).toEqual(definition.branching);
    expect(actionBranchingHasExternalRisk(policy)).toBe(true);
  });

  it("distinguishes declared external calls from unknown Function capability", () => {
    const definition = actionType();
    definition.effects = [{
      id: "declared-external",
      kind: "function",
      target: "external.function",
      description: "External",
      function: functionConfiguration(true)
    }, {
      id: "declared-safe",
      kind: "function",
      target: "safe.function",
      description: "Safe",
      function: functionConfiguration(false)
    }, {
      id: "unknown",
      kind: "function",
      target: "unknown.function",
      description: "Unknown",
      function: functionConfiguration()
    }, {
      id: "webhook",
      kind: "webhook",
      target: "webhook",
      description: "Webhook"
    }, {
      id: "notification",
      kind: "notify",
      target: "notifications",
      description: "Notification"
    }, {
      id: "schedule",
      kind: "schedule",
      target: "schedule",
      description: "Schedule"
    }];

    expect(actionBranchingCapabilities(definition)).toEqual({
      webhooks: 1,
      notifications: 1,
      functionsWithExternalCalls: 1,
      functionsWithUnknownExternalCalls: 1,
      schedules: 1
    });
  });
});

function functionConfiguration(externalCalls?: boolean) {
  return {
    functionId: "function",
    version: "1.0.0",
    autoUpgrade: false,
    inputMappings: [],
    provenanceObjectTypeIds: [],
    ...(typeof externalCalls === "boolean" ? { externalCalls } : {})
  };
}

function actionType(): ActionType {
  return {
    id: "example.action",
    version: "1.0.0",
    title: "Example",
    name: "Example",
    description: "Example",
    operation: "update",
    objectTypes: ["Example"],
    ontology: {
      primaryObjectType: "Example",
      affectedObjectTypes: ["Example"],
      effectObjectTypes: ["Example"]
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
  } as ActionType;
}
