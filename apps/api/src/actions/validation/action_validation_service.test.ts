import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse
} from "#shared/actions";
import type { PlatformActionRegistryValidationResult } from "./platform_action_registry_validation.js";
import type { PlatformActionService } from "../../core/runtime/platform_runtime_services.js";
import type { SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import { createScopedActionService } from "../registry/service.js";
import {
  readActionTypeValidationRequest,
  validateActionTypeRequest
} from "./action_validation_service.js";

describe("action validation service", () => {
  it("validates targets and forwards enriched target metadata to the action service", async () => {
    const calls: ActionTypeValidationRequest[] = [];
    const result = await validateActionTypeRequest({
      actionTypeId: "update_document",
      actions: actionService(calls),
      request: readActionTypeValidationRequest({
        target: "DOC-123",
        parameters: { propertyName: "Title", value: "Updated" },
        actor: { user: "platform-admin", roles: ["admin"] }
      }),
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.target, "DOC-123");
    assert.equal(result.body.targetPolicy.requireSavedObjectSet, false);
    assert.equal(result.body.targetValidation?.ok, true);
    assert.equal(result.body.targetValidation?.executionTarget.kind, "free_text");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].target, "DOC-123");
    assert.equal(calls[0].executionTarget?.kind, "free_text");
    assert.equal(calls[0].targetValidation?.summary.targetKind, "free_text");
  });

  it("returns a 422 service result when policy requires a saved ObjectSet target", async () => {
    const calls: ActionTypeValidationRequest[] = [];
    const result = await validateActionTypeRequest({
      actionTypeId: "update_document",
      actions: actionService(calls),
      request: readActionTypeValidationRequest({
        target: "DOC-123",
        parameters: { propertyName: "Title", value: "Updated" }
      }),
      targetPolicy: targetPolicy(true)
    });

    assert.equal(result.status, 422);
    assert.equal(result.body.error, "invalid action target");
    assert.equal(result.body.targetPolicy.requireSavedObjectSet, true);
    assert.equal(result.body.targetValidation.ok, false);
    assert.equal(calls.length, 0);
  });

  it("rejects malformed validation request bodies before target validation", () => {
    assert.throws(() => readActionTypeValidationRequest([]), {
      name: "Error",
      message: "request body must be an object.",
      status: 400
    });
    assert.throws(() => readActionTypeValidationRequest({
      evidenceRefs: ["ok", 3]
    }), {
      name: "Error",
      message: "evidenceRefs must be an array of strings.",
      status: 400
    });
    assert.throws(() => readActionTypeValidationRequest({
      phase: "archive"
    }), {
      name: "Error",
      message: "phase has an unsupported value.",
      status: 400
    });
  });

  it("blocks validation when submission criteria fail", async () => {
    const calls: ActionTypeValidationRequest[] = [];
    const definition = {
      ...actionType("update_document"),
      submissionCriteria: {
        logic: "all" as const,
        conditions: [{
          id: "document-open",
          left: { source: "parameter" as const, parameterId: "document", propertyId: "status" },
          operator: "is" as const,
          right: { source: "static" as const, value: "Open" }
        }],
        failureMessage: "Document must be open."
      }
    };
    const result = await validateActionTypeRequest({
      actionTypeId: "update_document",
      actions: actionService(calls, definition),
      request: readActionTypeValidationRequest({
        target: "DOC-123",
        parameters: { document: { properties: { status: "Closed" } } }
      }),
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.ok, false);
    assert.deepEqual(result.body.blockedReasons, ["Document must be open."]);
    assert.equal(result.body.checks.at(-1)?.id, "submission_criteria");
  });
});

function actionService(
  calls: ActionTypeValidationRequest[],
  definition?: ActionTypeDefinition
): PlatformActionService {
  return createScopedActionService({
    registry(): ActionTypeRegistryResponse {
      throw new Error("not used");
    },
    validateRegistry(): PlatformActionRegistryValidationResult {
      throw new Error("not used");
    },
    get(actionTypeId: ActionTypeId): ActionTypeDefinition {
      return definition ?? actionType(actionTypeId);
    },
    async listValidations(_limit: number): Promise<ActionTypeValidationAuditRecord[]> {
      return [];
    },
    async getValidation(_validationId: string): Promise<ActionTypeValidationAuditRecord> {
      throw new Error("not used");
    },
    async validate(actionTypeId: ActionTypeId, request: ActionTypeValidationRequest): Promise<ActionTypeValidationResponse> {
      calls.push(request);
      return {
        ok: true,
        kind: "action_type_validation",
        generatedAt: "2026-05-24T00:00:00.000Z",
        actionType: definition ?? actionType(actionTypeId),
        phase: request.phase ?? "proposal",
        target: request.target,
        executionTarget: request.executionTarget,
        targetValidation: request.targetValidation,
        evidencePackages: [],
        checks: [],
        missingParameters: [],
        missingEvidence: [],
        blockedReasons: [],
        warnings: [],
        nextActions: []
      };
    }
  });
}

function actionType(id: ActionTypeId): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: "Update document",
    description: "Update document metadata",
    operation: id,
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: [],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function targetPolicy(requireSavedObjectSet: boolean): SavedObjectSetTargetPolicy {
  return {
    requireSavedObjectSet,
    source: "explicit_env",
    realWritesEnabled: false,
    configuredValue: requireSavedObjectSet,
    envFlag: "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS"
  };
}
