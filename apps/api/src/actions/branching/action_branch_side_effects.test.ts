import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionBranchExecutionContext,
  ActionTypeDefinition
} from "#shared/actions";
import {
  actionBranchSideEffectEvidence,
  actionExecutionSideEffectPlan
} from "../proposals/write_proposal_service.js";

describe("Action branch side effects", () => {
  it("suppresses webhooks and notifications by default with explicit outbox evidence", () => {
    const action = actionType();
    const plan = actionExecutionSideEffectPlan(action, branch());
    const evidence = actionBranchSideEffectEvidence(action, branch());

    assert.equal(plan, undefined);
    assert.deepEqual(evidence, {
      suppressedEffectIds: ["webhook", "notification"],
      reroutedNotificationEffectIds: [],
      webhooksEnabled: false,
      notificationMode: "disabled"
    });
  });

  it("runs explicitly enabled webhooks and reroutes branch notifications to the branch owner", () => {
    const action = actionType();
    action.branching = {
      webhooks: "enabled",
      notifications: "branch_owner"
    };
    const plan = actionExecutionSideEffectPlan(action, branch());
    const notification = plan?.postEffects.find((effect) => effect.kind === "notify");

    assert.deepEqual(plan?.postEffects.map((effect) => effect.id), ["webhook", "notification"]);
    assert.deepEqual(notification?.notification?.recipients, [{
      source: "static",
      userIds: ["branch-owner"]
    }]);
    assert.deepEqual(actionBranchSideEffectEvidence(action, branch()), {
      suppressedEffectIds: [],
      reroutedNotificationEffectIds: ["notification"],
      webhooksEnabled: true,
      notificationMode: "branch_owner"
    });
  });
});

function branch(): ActionBranchExecutionContext {
  return {
    branchName: "feature/action-test",
    branchOwnerId: "branch-owner",
    projectId: "project-one",
    indexedObjectTypeIds: ["Document"],
    resolvedAt: "2026-07-28T00:00:00.000Z"
  };
}

function actionType(): ActionTypeDefinition {
  return {
    id: "update-document",
    version: "1.0.0",
    title: "Update document",
    description: "Update one document",
    operation: "update",
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: ["Document"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST",
    parameters: [],
    validationRules: [],
    effects: [{
      id: "update",
      kind: "update",
      target: "Document",
      description: "Update"
    }, {
      id: "webhook",
      kind: "webhook",
      target: "external",
      description: "Call webhook",
      webhook: {
        webhookId: "read-only-test",
        mode: "side_effect",
        inputMappings: []
      }
    }, {
      id: "notification",
      kind: "notify",
      target: "users",
      description: "Notify",
      notification: {
        recipients: [{ source: "static", userIds: ["production-user"] }],
        subject: "Updated",
        body: "Document updated"
      }
    }],
    requiredToolboxes: [],
    guardrails: []
  };
}
