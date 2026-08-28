import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createIndexedObjectService } from "./platform_object_service.js";

test("rebinds an unchanged snapshot to a newer ontology without rewriting object rows", async () => {
  let activeOntologyVersionId = "ontology-v1";
  const records: PlatformObjectRecord[] = [{
    objectTypeId: "Part",
    objectId: "P-1000",
    displayName: "Brake Assembly",
    properties: { status: "Released" },
    updatedAt: "2026-08-09T00:00:00.000Z"
  }];
  const basePersistence = createMemoryPlatformPersistence();
  if (!basePersistence.ontologyDefinitions) throw new Error("ontology persistence is required");
  const writeBatches: PlatformPersistenceWriteOperation[][] = [];
  const persistence = {
    ...basePersistence,
    ontologyDefinitions: {
      ...basePersistence.ontologyDefinitions,
      getActiveVersion: async () => ({
        versionId: activeOntologyVersionId,
        activatedAt: "2026-08-09T00:00:00.000Z",
        activatedBy: "test"
      })
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      writeBatches.push(operations);
      await basePersistence.writeBatch(operations);
    }
  };
  const service = createIndexedObjectService(
    async () => records,
    { namespace: "object-index-ontology-bind-test" },
    persistence
  );

  const first = await service.rebuildIndex?.({}, { ontologyVersionId: "ontology-v1" });
  activeOntologyVersionId = "ontology-v2";
  const second = await service.rebuildIndex?.({}, { ontologyVersionId: "ontology-v2" });
  assert.ok(first && second);
  assert.equal(first.writeMode, "snapshot_replace");
  assert.equal(second.writeMode, "ontology_bind");
  assert.equal(second.snapshotId, first.snapshotId);
  assert.equal(writeBatches.length, 2);
  assert.equal(writeBatches[1]?.some((operation) => operation.kind === "object-index.replace"), false);
  assert.equal(writeBatches[1]?.[0]?.kind, "object-index.bind-ontology");
  const latest = await persistence.objectIndex?.getLatestSnapshot("object-index-ontology-bind-test");
  assert.equal(latest?.snapshotId, first.snapshotId);
  assert.equal(latest?.ontologyVersionId, "ontology-v2");
  assert.equal(typeof latest?.contentSignature, "string");
});
