import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import {
  actionRequestWithAuthoritativeBranch,
  type PlatformActionBranchService
} from "./action_branch_service.js";

describe("Action branch service", () => {
  it("resolves an active branch and requires every edited object type to be indexed", async () => {
    const service = branchService(["Document"]);
    const accepted = await actionRequestWithAuthoritativeBranch(request(), actionType(), service);

    assert.equal(accepted.ok, true);
    assert.equal(accepted.ok ? accepted.request.branchName : undefined, undefined);
    assert.equal(accepted.ok ? accepted.request.branchContext?.branchName : undefined, "feature/action-test");
    assert.deepEqual(
      accepted.ok ? accepted.request.branchContext?.indexedObjectTypeIds : undefined,
      ["Document"]
    );

    const rejected = await actionRequestWithAuthoritativeBranch(
      request(),
      actionType(),
      branchService([])
    );
    assert.equal(rejected.ok, false);
    assert.match(rejected.ok ? "" : rejected.error, /must index every edited object type: Document/);
  });

  it("fails closed without an authoritative provider and for external Function calls", async () => {
    const unavailable = await actionRequestWithAuthoritativeBranch(request(), actionType(), undefined);
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.ok ? undefined : unavailable.status, 501);
    const nonAuthoritative = await actionRequestWithAuthoritativeBranch(
      request(),
      actionType(),
      {
        providerKind: "global_branching",
        get: async () => null
      }
    );
    assert.equal(nonAuthoritative.ok, false);
    assert.match(nonAuthoritative.ok ? "" : nonAuthoritative.error, /Active branch/);

    const functionAction = actionType();
    functionAction.effects = [{
      id: "function",
      kind: "function",
      target: "Document",
      description: "Run Function",
      function: {
        functionId: "update-document",
        version: "1.0.0",
        autoUpgrade: false,
        externalCalls: true,
        inputMappings: [],
        provenanceObjectTypeIds: ["Document"]
      }
    }];
    const blocked = await actionRequestWithAuthoritativeBranch(
      request(),
      functionAction,
      branchService(["Document"])
    );
    assert.equal(blocked.ok, false);
    assert.match(blocked.ok ? "" : blocked.error, /external or undeclared calls are blocked/);

    delete functionAction.effects[0]!.function!.externalCalls;
    const undeclared = await actionRequestWithAuthoritativeBranch(
      request(),
      functionAction,
      branchService(["Document"])
    );
    assert.equal(undeclared.ok, false);
    assert.match(undeclared.ok ? "" : undeclared.error, /undeclared calls are blocked/);

    functionAction.effects[0]!.function!.externalCalls = false;
    const declaredSafe = await actionRequestWithAuthoritativeBranch(
      request(),
      functionAction,
      branchService(["Document"])
    );
    assert.equal(declaredSafe.ok, true);

    functionAction.effects[0]!.function!.externalCalls = true;
    functionAction.branching = { functionsWithExternalCalls: "enabled" };
    const enabled = await actionRequestWithAuthoritativeBranch(
      request(),
      functionAction,
      branchService(["Document"])
    );
    assert.equal(enabled.ok, true);
  });
});

function request() {
  return {
    question: "Test on branch",
    actionTypeId: "update-document",
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one",
    requestedBy: "owner-one",
    branchName: "feature/action-test"
  };
}

function branchService(indexedObjectTypeIds: string[]): PlatformActionBranchService {
  return {
    providerKind: "global_branching",
    async get(input) {
      return {
        source: "global_branching",
        branchName: input.branchName,
        projectId: input.projectId,
        organizationId: input.organizationId,
        spaceId: input.spaceId,
        branchOwnerId: "owner-one",
        authorizedActorId: input.actor,
        status: "active",
        indexedObjectTypeIds,
        catalogRevision: "branch-catalog-v1"
      };
    }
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
      targetObjectTypeId: "Document",
      description: "Update"
    }],
    requiredToolboxes: [],
    guardrails: []
  };
}
