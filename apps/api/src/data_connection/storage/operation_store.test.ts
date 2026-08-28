import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionOperationRecord } from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionOperationStore } from "./operation_store.js";

describe("data connection operation store", () => {
  it("persists operation history in the calling tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionOperationStore({
      appRoot: ".",
      storage: { namespace: "operation-tenants" },
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await store.write(operation("shared-operation", "Tenant A"), tenantA);
    await store.write(operation("shared-operation", "Tenant B"), tenantB);

    assert.deepEqual(
      (await store.listPage({ ...tenantA, limit: 10 })).operations.map((record) => record.detail),
      ["Tenant A"]
    );
    assert.deepEqual(
      (await store.listPage({ ...tenantB, limit: 10 })).operations.map((record) => record.detail),
      ["Tenant B"]
    );
    assert.deepEqual((await store.listPage({ limit: 10 })).operations, []);
    assert.deepEqual(
      (await persistence.listEvents?.({
        namespace: "operation-tenants",
        area: "data-connection",
        ...tenantA,
        eventTypes: ["data_connection.operation.recorded"]
      }))?.map((event) => event.recordId),
      ["shared-operation"]
    );
    assert.deepEqual(
      (await persistence.listEvents?.({
        namespace: "operation-tenants",
        area: "data-connection",
        ...tenantB,
        eventTypes: ["data_connection.operation.recorded"]
      }))?.map((event) => event.recordId),
      ["shared-operation"]
    );
    assert.deepEqual(await persistence.listEvents?.({
      namespace: "operation-tenants",
      area: "data-connection",
      eventTypes: ["data_connection.operation.recorded"]
    }), []);
  });
});

function operation(operationId: string, detail: string): DataConnectionOperationRecord {
  return {
    operationId,
    projectId: "project-one",
    operationType: "test_source",
    targetKind: "source",
    targetId: "source-one",
    targetName: "Source one",
    status: "completed",
    detail,
    diagnostics: [],
    icon: "database",
    createdAt: "2026-07-23T00:00:00.000Z",
    finishedAt: "2026-07-23T00:00:00.000Z",
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}
