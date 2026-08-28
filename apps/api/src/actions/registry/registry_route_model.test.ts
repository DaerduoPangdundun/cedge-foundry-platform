import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord
} from "#shared/actions";
import {
  buildActionTypeRegistryConfigurationRouteResponse,
  buildActionTypeRegistryValidationRouteResponse,
  buildActionTypeRouteResponse,
  buildActionValidationDetailRouteResponse,
  buildActionValidationListRouteResponse
} from "./registry_route_model.js";

describe("action registry route model", () => {
  it("builds registry configuration and validation route responses without HTTP concerns", () => {
    const registry = actionRegistry({
      validationOk: false
    });

    assert.deepEqual(buildActionTypeRegistryConfigurationRouteResponse(registry), {
      ok: false,
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-actions-v1",
      configuration: registry.configuration,
      governance: registry.governance,
      gaps: ["Add executor coverage."],
      nextActions: ["Review action overlays."]
    });
    assert.deepEqual(buildActionTypeRegistryValidationRouteResponse(registry), {
      ok: false,
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-actions-v1",
      validation: registry.configuration.validation,
      configured: true,
      mode: "configured_overlay",
      files: registry.configuration.files
    });
  });

  it("builds action type and validation audit route responses", () => {
    const actionType = actionTypeDefinition("update_document");
    const validation = actionValidationAuditRecord(actionType);

    assert.deepEqual(buildActionTypeRouteResponse(actionType, "2026-05-24T00:01:00.000Z"), {
      ok: true,
      generatedAt: "2026-05-24T00:01:00.000Z",
      actionType
    });
    assert.deepEqual(buildActionValidationListRouteResponse([validation]), {
      validations: [validation]
    });
    assert.deepEqual(buildActionValidationDetailRouteResponse(validation), {
      validation
    });
  });
});

function actionRegistry({
  validationOk = true
}: {
  validationOk?: boolean;
} = {}): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test-actions-v1",
    summary: {
      actionTypes: 1,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: 1,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes: [actionTypeDefinition("update_document")],
    configuration: {
      configured: true,
      root: "config/actions",
      mode: "configured_overlay",
      files: [
        { path: "action-types/update_document.json", loaded: true, bytes: 100 }
      ],
      validation: {
        ok: validationOk,
        errors: validationOk ? [] : ["Missing executor coverage."],
        warnings: []
      }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: true,
      notes: []
    },
    gaps: ["Add executor coverage."],
    nextActions: ["Review action overlays."]
  };
}

function actionTypeDefinition(id: ActionTypeId): ActionTypeDefinition {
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

function actionValidationAuditRecord(
  actionType: ActionTypeDefinition
): ActionTypeValidationAuditRecord {
  return {
    validationId: "validation-1",
    createdAt: "2026-05-24T00:02:00.000Z",
    mode: "action_type_validation_audit",
    actionTypeId: actionType.id,
    actionTypeVersion: actionType.version,
    phase: "proposal",
    target: "DOC-123",
    ok: true,
    objectMarkings: [],
    evidenceRefs: [],
    evidencePackageRefs: [],
    evidencePackages: [],
    missingParameters: [],
    missingEvidence: [],
    blockedReasons: [],
    warnings: [],
    checks: []
  };
}
