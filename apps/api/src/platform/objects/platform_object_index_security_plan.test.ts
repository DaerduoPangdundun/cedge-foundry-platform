import assert from "node:assert/strict";
import test from "node:test";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "./platform_object_index_security_plan.js";

test("memory Object Index enforces mandatory security plans on current and historical reads", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([replaceOperation()]);
  const store = persistence.objectIndex!;
  const denied = {
    kind: "object_security" as const,
    objectTypes: [deniedObjectType()],
    principal: { id: "user-denied" }
  };

  assert.equal(await store.getObject("security-plan", "Asset", "asset-1", { security: denied }), null);
  assert.deepEqual((await store.readObjectFrame(
    "security-plan",
    [{ objectTypeId: "Asset", objectId: "asset-1" }],
    "2026-08-21T00:00:00.000Z",
    { security: denied }
  )).records, []);
  assert.equal((await store.getObject("security-plan", "Asset", "asset-1", {
    security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
  }))?.objectId, "asset-1");
  await assert.rejects(
    store.getObject("security-plan", "Asset", "asset-1", undefined as never),
    /security|undefined/i
  );
});

function deniedObjectType(): OntologyObjectTypeDefinition {
  return {
    id: "Asset",
    label: "Asset",
    description: "Asset",
    category: "entity",
    primaryKey: "id",
    displayField: "id",
    dataSources: ["asset"],
    properties: [{ id: "id", label: "ID", type: "string", required: true }],
    tools: [],
    security: { inheritance: "override", objectPolicies: [], propertyPolicies: [] }
  };
}

function replaceOperation(): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-08-20T00:00:00.000Z";
  const record: PlatformObjectRecord = {
    objectTypeId: "Asset",
    objectId: "asset-1",
    displayName: "Asset 1",
    properties: { id: "asset-1" },
    updatedAt: indexedAt
  };
  return {
    kind: "object-index.replace",
    namespace: "security-plan",
    indexedAt,
    providers: [],
    objects: [record],
    links: [],
    snapshot: {
      snapshotId: "snapshot-security-plan",
      indexedAt,
      totalObjects: 1,
      totalLinks: 0,
      objectTypes: { Asset: 1 }
    }
  };
}
