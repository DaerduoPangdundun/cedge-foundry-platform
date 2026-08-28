import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, WriteExecutorDryRunResult } from "#shared/actions";
import type { PlatformGovernedWriteExecutor } from "../proposals/write_proposal_service.js";
import { buildActionTestRunPlan } from "./action_test_run_plan.js";
import { createMemoryActionTestRunEvidenceRepository } from "./action_test_run_evidence_repository.js";
import { createActionTestRunService } from "./action_test_run_service.js";
import type { PlatformActionTestRunWritebackExecutor } from "./action_test_run_writeback.js";

describe("Action Test Run execution", () => {
  it("computes a Function result and returns the edit plan without applying it", async () => {
    const actionType = action();
    const plan = readyPlan(actionType);
    let dryRunCalls = 0;
    let overrideId: string | undefined;
    const evidence = createMemoryActionTestRunEvidenceRepository();
    const service = createActionTestRunService(executor(async (_proposal, options) => {
      dryRunCalls += 1;
      overrideId = options?.actionTypeOverride?.id;
      return successfulDryRun();
    }), evidence);
    const response = await service.execute({
      actionType,
      principal: { id: "operator", groups: ["operators"] },
      plan,
      request: {
        question: "test",
        actionTypeId: actionType.id,
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one",
        requestedBy: "operator",
        parameters: { portCallId: "PC-1" }
      }
    });
    assert.equal(dryRunCalls, 1);
    assert.equal(overrideId, actionType.id);
    assert.equal(response.status, "completed");
    assert.equal(response.resultComputed, true);
    assert.equal(response.externalCallsExecuted, true);
    assert.equal(response.ontologyEditsApplied, false);
    assert.equal(response.postEffectsExecuted, false);
    assert.equal(response.audit.mutationSubmitted, false);
    assert.equal(response.audit.persisted, true);
    assert.equal(response.result?.resultKind, "function_ontology_edit_plan");
    assert.equal(response.result?.resultKind === "function_ontology_edit_plan"
      ? response.result.functionRunId
      : undefined, "function-run-1");
    assert.equal(response.result?.resultKind === "function_ontology_edit_plan"
      ? response.result.ontologyEditPlan.edits.length
      : undefined, 1);
    assert.deepEqual(response.result?.writebackCalls, []);
    const records = await service.listEvidence({
      actionTypeId: actionType.id,
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one"
    });
    assert.equal(records.length, 1);
    assert.equal(records[0]?.plannedEditCount, 1);
    assert.equal(JSON.stringify(records).includes("portCallId"), false);
  });

  it("does not invoke an executor when the writeback execution phase is unavailable", async () => {
    const actionType = action();
    actionType.effects.push({
      id: "writeback",
      kind: "webhook",
      target: "PortCall",
      description: "Write back",
      webhook: { webhookId: "external-erp", mode: "writeback", inputMappings: [] }
    });
    const plan = readyPlan(actionType);
    let dryRunCalls = 0;
    const service = createActionTestRunService(executor(async () => {
      dryRunCalls += 1;
      return successfulDryRun();
    }), createMemoryActionTestRunEvidenceRepository());
    const response = await service.execute({
      actionType,
      principal: { id: "operator", groups: ["operators"] },
      plan,
      request: {
        question: "test",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    });
    assert.equal(dryRunCalls, 0);
    assert.equal(response.status, "blocked");
    assert.match(response.blockers.join(" "), /writeback executor is unavailable/);
  });

  it("does not invoke a Function when durable evidence storage is unavailable", async () => {
    const actionType = action();
    let dryRunCalls = 0;
    const service = createActionTestRunService(executor(async () => {
      dryRunCalls += 1;
      return successfulDryRun();
    }));
    const response = await service.execute({
      actionType,
      principal: { id: "operator", groups: ["operators"] },
      plan: readyPlan(actionType),
      request: {
        question: "test",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    });
    assert.equal(dryRunCalls, 0);
    assert.equal(response.status, "blocked");
    assert.equal(response.audit.persisted, false);
    assert.match(response.blockers.join(" "), /durable evidence repository/);
  });

  it("executes an acknowledged writeback before computing the immutable edit plan", async () => {
    const actionType = action();
    actionType.effects.unshift({
      id: "writeback",
      kind: "webhook",
      target: "PortCall",
      description: "Reserve external port call",
      webhook: { webhookId: "external-erp", mode: "writeback", inputMappings: [] }
    });
    const order: string[] = [];
    const writebacks: PlatformActionTestRunWritebackExecutor = {
      execute: async () => {
        order.push("writeback");
        return {
          ok: true,
          externalCallSubmitted: true,
          mutationSubmitted: false,
          result: {
            effectId: "writeback",
            webhookId: "external-erp",
            operationId: "operation-1",
            statusCode: 201,
            responseDigest: "sha256:writeback",
            responseBody: { reservationId: "RES-1" }
          },
          blockers: [],
          warnings: []
        };
      }
    };
    const service = createActionTestRunService(executor(async () => {
      order.push("function");
      return successfulDryRun();
    }), createMemoryActionTestRunEvidenceRepository(), writebacks);
    const response = await service.execute({
      actionType,
      principal: { id: "operator", groups: ["operators"] },
      plan: readyPlan(actionType),
      request: {
        question: "test",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    });
    assert.deepEqual(order, ["writeback", "function"]);
    assert.equal(response.status, "completed");
    assert.equal(response.result?.writebackCalls[0]?.responseBody
      && (response.result.writebackCalls[0].responseBody as Record<string, unknown>).reservationId, "RES-1");
    const evidence = await service.listEvidence({
      actionTypeId: actionType.id,
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one"
    });
    assert.deepEqual(evidence[0]?.writebackResponseDigests, ["sha256:writeback"]);
    assert.equal(JSON.stringify(evidence).includes("RES-1"), false);
  });

  it("computes a Data Connection proposed-change plan without submitting connector writes", async () => {
    const actionType = action();
    actionType.effects = [{
      id: "update",
      kind: "update",
      target: "PortCall",
      description: "Update port call",
      propertyMappings: [{
        propertyId: "status",
        value: { source: "static", value: "arrived" }
      }]
    }];
    actionType.executor = {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceId: "source-one",
        sourceTypeId: "rest-api",
        objectRef: "PortCall",
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "portCallId"
      }
    };
    const service = createActionTestRunService(executor(async () => ({
      ok: true,
      checkedAt: "2026-08-24T00:00:00.000Z",
      executorName: "data_connection_writeback",
      operation: "unknown",
      method: "POST",
      endpoint: "data-connection/writeback-records",
      payloadPreview: {
        kind: "action_data_connection_writeback",
        source: { sourceId: "source-one", sourceTypeId: "rest-api", objectRef: "PortCall" },
        request: {
          action: "update",
          records: [{ recordId: "PC-1", fields: { status: "arrived" } }]
        }
      },
      blockers: [],
      warnings: [],
      realWriteEnabled: false,
      mutationSubmitted: false
    })), createMemoryActionTestRunEvidenceRepository());
    const response = await service.execute({
      actionType,
      principal: { id: "operator", groups: ["operators"] },
      plan: readyPlan(actionType),
      request: {
        question: "test",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one",
        parameters: { portCallId: "PC-1" }
      }
    });
    assert.equal(response.status, "completed");
    assert.equal(response.externalCallsExecuted, false);
    assert.equal(response.audit.mutationSubmitted, false);
    assert.equal(response.result?.resultKind, "governed_write_plan");
    assert.equal(response.result?.resultKind === "governed_write_plan"
      ? response.result.proposedChanges.changeCount
      : undefined, 1);
  });
});

function executor(
  dryRun: PlatformGovernedWriteExecutor["dryRun"]
): PlatformGovernedWriteExecutor {
  return { name: "logic_function", dryRun };
}

function successfulDryRun(): WriteExecutorDryRunResult {
  return {
    ok: true,
    checkedAt: "2026-08-23T00:00:00.000Z",
    executorName: "logic_function",
    operation: "unknown",
    method: "FUNCTION",
    endpoint: "computePortCall@1.0.0",
    payloadPreview: {
      kind: "action_logic_function_ontology_edit_plan",
      functionRunId: "function-run-1",
      resolvedFunctionVersion: "1.0.0",
      editPlanDigest: "sha256:plan",
      editPlan: {
        version: "1",
        edits: [{
          id: "edit-1",
          kind: "update_object",
          objectTypeId: "PortCall",
          objectId: "PC-1",
          properties: { status: "arrived" }
        }]
      }
    },
    blockers: [],
    warnings: [],
    realWriteEnabled: false,
    mutationSubmitted: false,
    externalCallSubmitted: true
  };
}

function readyPlan(actionType: ActionTypeDefinition) {
  const principal = { id: "operator", groups: ["operators"] };
  const first = buildActionTestRunPlan({
    actionType,
    principal,
    request: { definitionVersion: actionType.version, parameters: { portCallId: "PC-1" } }
  });
  return buildActionTestRunPlan({
    actionType,
    principal,
    request: {
      definitionVersion: actionType.version,
      parameters: { portCallId: "PC-1" },
      acknowledgedExternalCallDigest: first.externalCallDigest
    }
  });
}

function action(): ActionTypeDefinition {
  return {
    id: "action:port-call:update",
    version: "7",
    title: "Update port call",
    description: "Update a port call",
    projectId: "project-one",
    operation: "update_document",
    objectTypes: ["PortCall"],
    ontology: { primaryObjectType: "PortCall", affectedObjectTypes: ["PortCall"], effectObjectTypes: ["PortCall"] },
    riskLevel: "high",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
    parameters: [{ id: "portCallId", label: "Port call", type: "string", required: true }],
    form: { layout: "form", contentOrder: ["portCallId"] },
    authorization: { allowedGroups: ["operators"] },
    validationRules: [],
    effects: [{
      id: "compute",
      kind: "function",
      target: "PortCall",
      description: "Compute edit plan",
      function: {
        functionId: "computePortCall",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [{ functionInputId: "portCallId", parameterId: "portCallId" }],
        provenanceObjectTypeIds: ["PortCall"],
        externalCalls: false
      }
    }],
    requiredToolboxes: [],
    executor: { name: "logic_function", supported: true, notes: ["Function-backed Test Run fixture"] },
    guardrails: []
  };
}
