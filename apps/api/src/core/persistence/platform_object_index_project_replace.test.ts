import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../platform/objects/platform_object_index_security_plan.js";

const READ_OPTIONS = { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } as const;

describe("memory Object Index project replacement", () => {
  it("replaces one project, retains other projects, and rejects a stale base", async () => {
    const persistence = createMemoryPlatformPersistence();
    const initial = replaceAll("snapshot-1", [
      record("project-a", "resource-a", "A-old"),
      record("project-b", "resource-b", "B-kept")
    ]);
    await persistence.writeBatch([initial]);
    await persistence.writeBatch([replaceProject("snapshot-1", "snapshot-2", [
      record("project-a", "resource-a", "A-new")
    ])]);

    const latest = await persistence.objectIndex?.getLatestSnapshot("foundry");
    const objects = await persistence.objectIndex?.listObjects("foundry", { ...READ_OPTIONS, limit: 100, scope: "all" });
    assert.equal(latest?.snapshotId, "snapshot-2");
    assert.equal(latest?.totalObjects, 2);
    assert.deepEqual(objects?.map((item) => item.objectId).sort(), ["A-new", "B-kept"]);
    assert.deepEqual(await persistence.objectIndex?.countObjectsByType("foundry", {
      ...READ_OPTIONS,
      projectId: "project-a",
      scope: "project"
    }), {
      total: 1,
      objectTypes: { Vessel: 1 }
    });
    assert.deepEqual(await persistence.objectIndex?.countObjectsByType("foundry", { ...READ_OPTIONS, scope: "all" }), {
      total: 2,
      objectTypes: { Vessel: 2 }
    });

    await assert.rejects(
      persistence.writeBatch([replaceProject("snapshot-1", "snapshot-3", [record("project-a", "resource-a", "A-stale")])]),
      /base changed: expected snapshot-1, got snapshot-2/
    );
    assert.equal((await persistence.objectIndex?.getLatestSnapshot("foundry"))?.snapshotId, "snapshot-2");

    // Retrying the already-published target is an idempotent no-op.
    await persistence.writeBatch([replaceProject("snapshot-1", "snapshot-2", [record("project-a", "resource-a", "ignored")])]);
    assert.deepEqual(
      (await persistence.objectIndex?.listObjects("foundry", { ...READ_OPTIONS, limit: 100, scope: "all" }))?.map((item) => item.objectId).sort(),
      ["A-new", "B-kept"]
    );
  });

  it("appends a historical ref overlay without changing the current Object Index view", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.writeBatch([replaceAll("snapshot-base", [
      record("project-a", "resource-a", "A-base"),
      record("project-b", "resource-b", "B-kept")
    ], "2026-07-20T00:00:00.000Z")]);
    await persistence.writeBatch([replaceProject("snapshot-base", "snapshot-current", [
      record("project-a", "resource-a", "A-current")
    ], "2026-07-20T02:00:00.000Z")]);
    await persistence.writeBatch([appendHistorical(
      "snapshot-base",
      "snapshot-current",
      "snapshot-replay",
      [{ objectTypeId: "Vessel", objectId: "A-base" }],
      [record("project-a", "resource-a", "A-replayed")]
    )]);

    assert.equal((await persistence.objectIndex?.getLatestSnapshot("foundry"))?.snapshotId, "snapshot-current");
    assert.deepEqual(
      (await persistence.objectIndex?.listObjects("foundry", { ...READ_OPTIONS, limit: 100, scope: "all" }))?.map((item) => item.objectId).sort(),
      ["A-current", "B-kept"]
    );
    const frame = await persistence.objectIndex?.readObjectFrame("foundry", [
      { objectTypeId: "Vessel", objectId: "A-replayed" },
      { objectTypeId: "Vessel", objectId: "B-kept" }
    ], "2026-07-20T01:30:00.000Z", READ_OPTIONS);
    assert.equal(frame?.snapshot?.snapshotId, "snapshot-replay");
    assert.deepEqual(frame?.records.map((item) => item.objectId).sort(), ["A-replayed", "B-kept"]);

    await assert.rejects(
      persistence.writeBatch([{ ...appendHistorical("snapshot-base", "stale-latest", "snapshot-stale", [], []), indexedAt: "2026-07-20T01:30:00.000Z" }]),
      /latest anchor changed/
    );
  });
});

function record(projectId: string, resourceId: string, objectId: string): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    properties: {},
    source: {
      dataSourceId: `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`,
      providerId: `provider-${projectId}`
    },
    updatedAt: "2026-07-21T00:00:00.000Z"
  };
}

function replaceAll(snapshotId: string, objects: PlatformObjectRecord[], indexedAt = "2026-07-21T00:00:00.000Z"): PlatformPersistenceWriteOperation {
  return {
    kind: "object-index.replace",
    namespace: "foundry",
    indexedAt,
    providers: [],
    objects,
    links: [],
    snapshot: {
      snapshotId,
      indexedAt,
      totalObjects: objects.length,
      totalLinks: 0,
      objectTypes: { Vessel: objects.length }
    }
  };
}

function replaceProject(
  expectedLatestSnapshotId: string,
  snapshotId: string,
  objects: PlatformObjectRecord[],
  indexedAt = "2026-07-21T00:01:00.000Z"
): Extract<PlatformPersistenceWriteOperation, { kind: "object-index.replace-project" }> {
  return {
    kind: "object-index.replace-project",
    namespace: "foundry",
    projectId: "project-a",
    expectedLatestSnapshotId,
    indexedAt,
    providers: [],
    objects,
    links: [],
    snapshot: {
      snapshotId,
      indexedAt,
      totalObjects: objects.length,
      totalLinks: 0,
      objectTypes: { Vessel: objects.length }
    }
  };
}

function appendHistorical(
  baseSnapshotId: string,
  expectedLatestSnapshotId: string,
  snapshotId: string,
  replaceRefs: Array<{ objectTypeId: string; objectId: string }>,
  objects: PlatformObjectRecord[]
): Extract<PlatformPersistenceWriteOperation, { kind: "object-index.append-historical-project" }> {
  return {
    kind: "object-index.append-historical-project",
    namespace: "foundry",
    projectId: "project-a",
    baseSnapshotId,
    expectedLatestSnapshotId,
    rollbackAnchorDigest: "rollback-digest",
    planDigest: "plan-digest",
    approvalId: "approval-replay",
    indexedAt: "2026-07-20T01:00:00.000Z",
    replaceRefs,
    providers: [],
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt: "2026-07-20T01:00:00.000Z", totalObjects: 0, totalLinks: 0, objectTypes: {} }
  };
}
