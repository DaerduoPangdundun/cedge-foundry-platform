import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import {
  executeDataConnectionOperationForRegistry,
  listDataConnectionOperations
} from "./operations.js";
import type { DataConnectionOperationStore } from "../storage/operation_store.js";

describe("data connection operation execution", () => {
  it("executes governed webhook dry-runs even when no connector adapters are configured", async () => {
    const writes: DataConnectionOperationRecord[] = [];
    const scopes: Array<{ organizationId?: string; spaceId?: string }> = [];
    const response = await executeDataConnectionOperationForRegistry(
      operationStore(writes, scopes),
      registry(),
      {
        operationType: "test_webhook",
        targetId: "webhook-generic",
        payload: { eventType: "test" },
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    );

    assert.equal(response.ok, true);
    assert.equal(response.operation.status, "completed");
    assert.equal(response.operation.targetKind, "webhook");
    assert.equal(response.operation.webhookDispatch?.dryRun, true);
    assert.equal(response.operation.webhookDispatch?.schemaValidated, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.operationId, response.operation.operationId);
    assert.deepEqual(scopes, [{ organizationId: "org-one", spaceId: "space-one" }]);
  });

  it("continues operation history after the stable finishedAt/operationId cursor", async () => {
    const operations = [
      operationRecord("operation-4", "2026-07-10T06:00:00.000Z"),
      operationRecord("operation-3", "2026-07-10T06:00:00.000Z"),
      operationRecord("operation-2", "2026-07-10T05:00:00.000Z"),
      operationRecord("operation-1", "2026-07-10T04:00:00.000Z")
    ];
    const store: DataConnectionOperationStore = {
      root: "memory://data-connection/operations",
      write: async () => {},
      listPage: async (options = {}) => {
        const limit = options.limit ?? 30;
        const start = options.cursor
          ? operations.findIndex((operation) =>
              operation.finishedAt === options.cursor?.finishedAt
                && operation.operationId === options.cursor.operationId
            ) + 1
          : 0;
        const pageOperations = operations.slice(start, start + limit);
        const last = start + limit < operations.length ? pageOperations.at(-1) : undefined;
        return {
          operations: pageOperations,
          ...(last ? { nextCursor: { finishedAt: last.finishedAt, operationId: last.operationId } } : {})
        };
      }
    };

    const first = await listDataConnectionOperations(store, 2, { projectId: "project-one" });
    assert.deepEqual(first.items.map((operation) => operation.operationId), ["operation-4", "operation-3"]);
    assert.deepEqual(first.page.nextCursor, {
      finishedAt: "2026-07-10T06:00:00.000Z",
      operationId: "operation-3"
    });
    assert.ok(first.page.nextCursor);
    const second = await listDataConnectionOperations(store, 2, {
      projectId: "project-one",
      cursor: first.page.nextCursor
    });
    assert.deepEqual(second.items.map((operation) => operation.operationId), ["operation-2", "operation-1"]);
    assert.deepEqual(second.page, { limit: 2, nextCursor: null });
  });
});

function operationStore(
  writes: DataConnectionOperationRecord[],
  scopes: Array<{ organizationId?: string; spaceId?: string }> = []
): DataConnectionOperationStore {
  return {
    root: "memory://data-connection/operations",
    write: async (operation, scope = {}) => {
      writes.push(operation);
      scopes.push({
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      });
    },
    listPage: async () => ({ operations: writes })
  };
}

function operationRecord(operationId: string, finishedAt: string): DataConnectionOperationRecord {
  return {
    operationId,
    projectId: "project-one",
    operationType: "test_source",
    targetKind: "source",
    targetId: "source-one",
    targetName: "Source one",
    status: "completed",
    detail: "Completed",
    diagnostics: [],
    icon: "database",
    createdAt: finishedAt,
    finishedAt,
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-01T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 1,
      ready: 1,
      partial: 1,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-generic",
      name: "Generic source",
      kind: "webhook",
      status: "ready",
      runtime: "external_http",
      system: "Generic HTTP",
      description: "Generic source",
      owner: "platform",
      authMode: "none",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: [],
      agentIds: [],
      webhookIds: ["webhook-generic"],
      health: {
        configured: true,
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [{
      id: "webhook-generic",
      sourceId: "source-generic",
      name: "Generic webhook",
      direction: "outbound",
      status: "partial",
      endpointPolicy: "POST JSON payloads to allowlisted endpoint only.",
      execution: {
        dispatchMode: "dry_run",
        method: "POST",
        url: "https://example.test/hooks/generic",
        payloadSchema: {
          contentType: "application/json",
          requiredFields: ["eventType"],
          maxPayloadBytes: 256
        },
        rateLimit: {
          windowMs: 60_000,
          maxRequests: 5
        },
        auth: {
          mode: "none"
        }
      },
      actionTypes: [],
      guardrails: ["payload schema validation required"],
      description: "Generic webhook"
    }],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "dry-run",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}
