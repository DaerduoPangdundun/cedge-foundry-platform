import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRequest,
  DataConnectionOperationType,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import { planDataConnectionOperationForRegistry } from "./operation_planner.js";

const GENERATED_AT = "2026-06-01T00:00:00.000Z";

describe("data connection operation planner", () => {
  it("plans scoped source operations with provenance without touching storage", () => {
    const operation = planDataConnectionOperationForRegistry(registry(), {
      operationType: "test_source",
      targetId: "sales-source",
      requestedBy: "tester",
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    }, plannerOptions("operation-one"));

    assert.equal(operation.operationId, "operation-one");
    assert.equal(operation.operationType, "test_source");
    assert.equal(operation.targetKind, "source");
    assert.equal(operation.targetId, "sales-source");
    assert.equal(operation.sourceId, "sales-source");
    assert.equal(operation.status, "completed");
    assert.equal(operation.detail, "Source is healthy.");
    assert.equal(operation.icon, "pulse");
    assert.equal(operation.projectId, "project-one");
    assert.deepEqual(operation.provenance, {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay",
      requestedBy: "tester"
    });
  });

  it("plans agent, webhook, and configuration operation status variants", () => {
    const plannedAgent = planDataConnectionOperationForRegistry(registry(), {
      operationType: "check_agent",
      targetId: "agent-one"
    }, plannerOptions("operation-agent"));
    const blockedWebhook = planDataConnectionOperationForRegistry(registry(), {
      operationType: "test_webhook",
      targetId: "webhook-one"
    }, plannerOptions("operation-webhook"));
    const invalidConfig = planDataConnectionOperationForRegistry(registry({
      validationOk: false
    }), {
      operationType: "validate_config"
    }, plannerOptions("operation-config"));

    assert.equal(plannedAgent.status, "queued");
    assert.equal(plannedAgent.icon, "time");
    assert.equal(plannedAgent.detail, "Agent is pending.");
    assert.equal(blockedWebhook.status, "blocked");
    assert.equal(blockedWebhook.icon, "error");
    assert.equal(blockedWebhook.detail, "No outbound calls");
    assert.deepEqual(blockedWebhook.diagnostics, ["Webhook disabled"]);
    assert.equal(invalidConfig.status, "blocked");
    assert.equal(invalidConfig.targetKind, "configuration");
    assert.equal(invalidConfig.detail, "Missing owner");
    assert.deepEqual(invalidConfig.diagnostics, ["Missing owner", "Review warning"]);
  });

  it("plans blocked audit records for missing targets and unsupported operations", () => {
    const missing = planDataConnectionOperationForRegistry(registry(), {
      operationType: "test_source",
      targetId: "missing-source"
    }, plannerOptions("operation-missing"));
    const unsupported = planDataConnectionOperationForRegistry(registry(), {
      operationType: "unsupported_operation" as DataConnectionOperationType
    } as DataConnectionOperationRequest, plannerOptions("operation-unsupported"));

    assert.equal(missing.status, "blocked");
    assert.equal(missing.targetKind, "source");
    assert.equal(missing.detail, "Unknown Data Connection source target: missing-source.");
    assert.deepEqual(missing.diagnostics, ["No source with id missing-source exists in registry test."]);
    assert.equal(unsupported.status, "blocked");
    assert.equal(unsupported.targetKind, "configuration");
    assert.equal(unsupported.detail, "Unsupported Data Connection operation: unsupported_operation.");
  });
});

function plannerOptions(operationId: string) {
  return {
    now: () => GENERATED_AT,
    randomId: () => operationId
  };
}

function registry(options: { validationOk?: boolean } = {}): DataConnectionRegistryResponse {
  const validationOk = options.validationOk ?? true;
  return {
    ok: validationOk,
    kind: "data_connection_registry",
    generatedAt: GENERATED_AT,
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 1,
      webhooks: 1,
      ready: 1,
      partial: 0,
      blocked: validationOk ? 1 : 2,
      planned: 1
    },
    sources: [
      {
        id: "sales-source",
        name: "Sales source",
        kind: "local_store",
        status: "ready",
        runtime: "local_store",
        system: "test",
        description: "Sales source",
        owner: "test",
        authMode: "none",
        ontologyDataSources: [],
        capabilities: [],
        syncIds: [],
        agentIds: ["agent-one"],
        webhookIds: ["webhook-one"],
        health: {
          configured: true,
          summary: "Source is healthy.",
          diagnostics: []
        }
      }
    ],
    sourceInstances: [],
    syncs: [],
    agents: [{
      id: "agent-one",
      sourceId: "sales-source",
      name: "Agent one",
      runtime: "local_store",
      status: "planned",
      host: "local",
      capabilities: [],
      diagnostics: ["Agent is pending."]
    }],
    webhooks: [{
      id: "webhook-one",
      sourceId: "sales-source",
      name: "Webhook one",
      direction: "outbound",
      status: "blocked",
      endpointPolicy: "No outbound calls",
      actionTypes: [],
      guardrails: ["Webhook disabled"],
      description: "Webhook one"
    }],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: validationOk
        ? { ok: true, errors: [], warnings: ["Review warning"] }
        : { ok: false, errors: ["Missing owner"], warnings: ["Review warning"] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}
