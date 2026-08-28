import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTestRunEvidenceRecord } from "#shared/action-test-runs";
import { actionTypeDefinitionFromFoundryConfigDraft } from "../../actions/registry/foundry_config_action_overlays.js";
import { actionTestRunDefinitionDigest } from "../../actions/test-run/action_test_run_plan.js";
import {
  assertActionTypeTestRunPublicationEvidence
} from "./foundry_config_action_test_run_gate.js";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigValidationContext
} from "./foundry_config_types.js";
import { FoundryConfigError } from "./foundry_config_types.js";

describe("Foundry Config Action Test Run publication gate", () => {
  it("requires exact-definition durable evidence for Function-backed executor_v0 Actions", async () => {
    const draft = functionActionDraft();
    await assert.rejects(
      () => assertActionTypeTestRunPublicationEvidence(draft, tenant(), {
        actionTestRunEvidence: async () => []
      }),
      (error: unknown) => error instanceof FoundryConfigError
        && error.status === 409
        && /exact saved definition/.test(error.message)
    );

    const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true })!;
    const context: FoundryConfigValidationContext = {
      actionTestRunEvidence: async () => [evidence(actionTestRunDefinitionDigest(actionType))]
    };
    await assert.doesNotReject(
      () => assertActionTypeTestRunPublicationEvidence(draft, tenant(), context)
    );
  });

  it("fails closed before lookup when durable evidence infrastructure is missing", async () => {
    await assert.rejects(
      () => assertActionTypeTestRunPublicationEvidence(functionActionDraft(), tenant(), {}),
      (error: unknown) => error instanceof FoundryConfigError && error.status === 503
    );
  });

  it("gates Data Connection executor_v0 Actions on the same exact-definition evidence", async () => {
    const draft = functionActionDraft();
    const payload = draft.payload as Record<string, unknown>;
    payload.executor = {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceTypeId: "rest-api",
        sourceId: "source-one",
        objectRef: "PortCall",
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "portCallId"
      }
    };
    payload.effects = [{
      id: "update",
      kind: "update",
      target: "PortCall",
      description: "Update port call",
      propertyMappings: [{ propertyId: "status", value: { source: "static", value: "arrived" } }]
    }];
    const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true })!;
    await assert.rejects(
      () => assertActionTypeTestRunPublicationEvidence(draft, tenant(), {
        actionTestRunEvidence: async () => []
      }),
      /exact saved definition/
    );
    await assert.doesNotReject(() => assertActionTypeTestRunPublicationEvidence(draft, tenant(), {
      actionTestRunEvidence: async () => [{
        ...evidence(actionTestRunDefinitionDigest(actionType)),
        executorName: "data_connection_writeback",
        externalCallsExecuted: false,
        resultDigest: "sha256:planned-change",
        plannedChangeCount: 1
      }]
    }));
  });
});

function tenant() {
  return { organizationId: "org-one", spaceId: "space-one" };
}

function evidence(definitionDigest: string): ActionTestRunEvidenceRecord {
  return {
    testRunId: "test-run-one",
    actionTypeId: "update_port_call",
    actionTypeVersion: "7",
    definitionDigest,
    externalCallDigest: "external-call-digest",
    currentPrincipalId: "operator",
    projectId: "project-one",
    resourceId: "ontology-one",
    resourceType: "ontology",
    organizationId: "org-one",
    spaceId: "space-one",
    status: "completed",
    startedAt: "2026-08-23T00:00:00.000Z",
    completedAt: "2026-08-23T00:00:01.000Z",
    resultComputed: true,
    ontologyEditsApplied: false,
    externalCallsExecuted: true,
    postEffectsExecuted: false,
    executorName: "logic_function",
    functionRunId: "function-run-one",
    resolvedFunctionVersion: "1.0.0",
    editPlanDigest: "edit-plan-digest",
    resultDigest: "edit-plan-digest",
    plannedEditCount: 1,
    blockers: [],
    warnings: []
  };
}

function functionActionDraft(): FoundryConfigDraftRecord {
  return {
    draftId: "update-port-call-v7",
    kind: "action_type",
    title: "Update port call",
    status: "in_review",
    createdAt: "2026-08-23T00:00:00.000Z",
    updatedAt: "2026-08-23T00:00:00.000Z",
    createdBy: "author",
    projectId: "project-one",
    resourceId: "ontology-one",
    resourceType: "ontology",
    payload: {
      id: "update_port_call",
      version: "7",
      title: "Update port call",
      operation: "update",
      objectTypes: ["PortCall"],
      ontology: {
        primaryObjectType: "PortCall",
        affectedObjectTypes: ["PortCall"],
        effectObjectTypes: ["PortCall"]
      },
      riskLevel: "high",
      executionMode: "executor_v0",
      executor: { name: "logic_function", supported: true, notes: [] },
      parameters: [{ id: "portCallId", label: "Port call", type: "string", required: true }],
      form: { layout: "form", contentOrder: ["portCallId"] },
      effects: [{
        id: "compute",
        kind: "function",
        target: "PortCall",
        description: "Compute updates",
        function: {
          functionId: "computePortCall",
          version: "1.0.0",
          autoUpgrade: false,
          externalCalls: false,
          inputMappings: [{ functionInputId: "portCallId", parameterId: "portCallId" }],
          provenanceObjectTypeIds: ["PortCall"]
        }
      }],
      validationRules: [],
      requiredToolboxes: [],
      guardrails: []
    },
    notes: []
  };
}
