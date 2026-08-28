import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_HISTORICAL_APPEND_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("historical Object Index append preserves current view and publishes a retained replay frame", {
  skip: enabled && connectionString ? false : "Set FOUNDRY_OBJECT_INDEX_HISTORICAL_APPEND_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const namespace = `object-history-append-smoke-${Date.now()}`;
  const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const pool = new pg.Pool({ connectionString });
  const baseAt = "2026-07-20T00:00:00.000Z";
  const replayAt = "2026-07-20T01:00:00.000Z";
  const currentAt = "2026-07-20T02:00:00.000Z";
  try {
    await persistence.writeBatch([replace(namespace, "snapshot-base", baseAt, [record("A-base"), record("B-kept", "project-b")])]);
    await persistence.writeBatch([replace(namespace, "snapshot-current", currentAt, [record("A-current"), record("B-kept", "project-b")])]);
    await persistence.writeBatch([append(namespace, replayAt)]);

    assert.equal((await persistence.objectIndex?.getLatestSnapshot(namespace))?.snapshotId, "snapshot-current");
    const frame = await persistence.objectIndex?.readObjectFrame(namespace, [
      { objectTypeId: "Vessel", objectId: "A-replayed" },
      { objectTypeId: "Vessel", objectId: "B-kept" }
    ], "2026-07-20T01:30:00.000Z", { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY });
    assert.equal(frame?.snapshot?.snapshotId, "snapshot-replay");
    assert.deepEqual(frame?.records.map((item) => item.objectId).sort(), ["A-replayed", "B-kept"]);
    const latestRows = await pool.query(
      "select snapshot_id from platform_object_index_snapshots where namespace = $1 and is_latest = true",
      [namespace]
    );
    assert.deepEqual(latestRows.rows.map((row) => row.snapshot_id), ["snapshot-current"]);
  } finally {
    for (const table of ["platform_object_links", "platform_indexed_objects", "platform_object_providers", "platform_object_index_snapshots"]) {
      await pool.query(`delete from ${table} where namespace = $1`, [namespace]);
    }
    await pool.end();
    await persistence.close();
  }
});

function record(objectId: string, projectId = "project-a"): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    properties: {},
    source: { dataSourceId: `dataset:${projectId}:resource`, providerId: `provider-${projectId}` },
    updatedAt: "2026-07-20T00:00:00.000Z"
  };
}

function replace(namespace: string, snapshotId: string, indexedAt: string, objects: PlatformObjectRecord[]): PlatformPersistenceWriteOperation {
  return {
    kind: "object-index.replace",
    namespace,
    indexedAt,
    providers: [],
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Vessel: objects.length } }
  };
}

function append(namespace: string, indexedAt: string): PlatformPersistenceWriteOperation {
  return {
    kind: "object-index.append-historical-project",
    namespace,
    projectId: "project-a",
    baseSnapshotId: "snapshot-base",
    expectedLatestSnapshotId: "snapshot-current",
    rollbackAnchorDigest: "rollback-digest",
    planDigest: "plan-digest",
    approvalId: "approval-replay",
    indexedAt,
    replaceRefs: [{ objectTypeId: "Vessel", objectId: "A-base" }],
    providers: [],
    objects: [record("A-replayed")],
    links: [],
    snapshot: { snapshotId: "snapshot-replay", indexedAt, totalObjects: 0, totalLinks: 0, objectTypes: {} }
  };
}
