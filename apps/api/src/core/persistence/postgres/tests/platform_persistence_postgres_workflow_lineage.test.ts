import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PostgresPlatformWorkflowLineagePersistence,
  upsertPostgresWorkflowLineageSnapshot
} from "../domains/platform_persistence_postgres_workflow_lineage.js";

describe("PostgresPlatformWorkflowLineagePersistence", () => {
  it("migrates a legacy whole-graph snapshot into bounded normalized rows and stores metadata only", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload ->> 'storageMode'")) {
          return { rows: [{ storage_mode: null }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
    };

    await upsertPostgresWorkflowLineageSnapshot(client as never, {
      kind: "workflow-lineage.relationships.upsert",
      namespace: "foundry",
      organizationId: "org-a",
      spaceId: "space-a",
      snapshot: {
        version: 1,
        runtimeId: "runtime-1",
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        relationships: [
          {
            id: "relationship-a",
            from: "source-a",
            to: "target-a",
            relationType: "feeds",
            updatedAt: "2026-08-09T00:00:00.000Z",
            updatedBy: "tester"
          },
          {
            id: "relationship-b",
            from: "source-b",
            to: "target-b",
            relationType: "uses",
            updatedAt: "2026-08-09T00:00:01.000Z",
            updatedBy: "tester"
          }
        ],
        removedEdgeIds: ["generated-edge-a"],
        updatedAt: "2026-08-09T00:00:02.000Z",
        updatedBy: "tester"
      }
    });

    const relationshipSeed = queries.find((query) => query.sql.includes("insert into platform_workflow_lineage_relationships"));
    const removedEdgeSeed = queries.find((query) => query.sql.includes("insert into platform_workflow_lineage_removed_edges"));
    const snapshotWrite = queries.find((query) => query.sql.includes("insert into platform_workflow_lineage_snapshots"));
    assert.ok(relationshipSeed);
    assert.ok(removedEdgeSeed);
    assert.ok(snapshotWrite);
    assert.deepEqual(
      JSON.parse(String(relationshipSeed.params?.[0])).map((row: { relationship_id: string }) => row.relationship_id),
      ["relationship-a", "relationship-b"]
    );
    assert.deepEqual(
      JSON.parse(String(removedEdgeSeed.params?.[0])).map((row: { edge_id: string }) => row.edge_id),
      ["generated-edge-a"]
    );
    const storedPayload = JSON.parse(String(snapshotWrite.params?.[11]));
    assert.deepEqual(storedPayload.relationships, []);
    assert.deepEqual(storedPayload.removedEdgeIds, []);
    assert.equal(storedPayload.storageMode, "normalized_rows");
    assert.equal(snapshotWrite.params?.[7], 2);
    assert.equal(snapshotWrite.params?.[8], 1);
  });

  it("does not re-seed normalized snapshot rows on each metadata update", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload ->> 'storageMode'")) {
          return { rows: [{ storage_mode: "normalized_rows" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
    };

    await upsertPostgresWorkflowLineageSnapshot(client as never, {
      kind: "workflow-lineage.relationships.upsert",
      namespace: "foundry",
      organizationId: "platform",
      spaceId: "platform-default",
      snapshot: {
        version: 1,
        runtimeId: "runtime-1",
        relationships: [{
          id: "relationship-a",
          from: "source-a",
          to: "target-a",
          relationType: "feeds",
          updatedAt: "2026-08-09T00:00:00.000Z"
        }],
        removedEdgeIds: [],
        updatedAt: "2026-08-09T00:00:00.000Z"
      }
    });

    assert.equal(queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_relationships")).length, 0);
    assert.equal(queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_snapshots")).length, 1);
  });

  it("passes tenant scope into dedicated relationship and history reads", async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformWorkflowLineagePersistence({
      connect: async () => client
    } as never);

    await persistence.listRelationshipStates(
      "foundry",
      "runtime-1",
      { organizationId: "org-a", spaceId: "space-a" },
      25
    );
    await persistence.listRemovedEdgeStates(
      "foundry",
      "runtime-1",
      { organizationId: "org-a", spaceId: "space-a" },
      25
    );
    await persistence.listRelationshipHistory(
      "foundry",
      "runtime-1",
      "rel-1",
      { organizationId: "org-a", spaceId: "space-a" },
      25
    );

    assert.equal(queries.length, 9);
    assert.equal(
      queries.filter((query) => query.sql.includes("set_config('foundry.organization_id', '', false)")).length,
      3
    );
    for (const query of queries.filter((item) => !item.sql.includes("set_config"))) {
      assert.match(query.sql, /organization_id = \$1/);
      assert.match(query.sql, /space_id = \$2/);
      assert.equal(query.params[0], "org-a");
      assert.equal(query.params[1], "space-a");
    }
  });

  it("uses keyset pagination for workflow lineage projection rebuild scans", async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformWorkflowLineagePersistence({
      connect: async () => client
    } as never);

    await persistence.listRelationshipStatesPage(
      "foundry",
      "runtime-1",
      { organizationId: "org-a", spaceId: "space-a" },
      {
        limit: 2000,
        cursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "rel-1" }
      }
    );
    await persistence.listRemovedEdgeStatesPage(
      "foundry",
      "runtime-1",
      { organizationId: "org-a", spaceId: "space-a" },
      {
        limit: 2000,
        cursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "edge-1" }
      }
    );

    const relationshipScan = queries.find((query) => query.sql.includes("from platform_workflow_lineage_relationships"));
    const removedEdgeScan = queries.find((query) => query.sql.includes("from platform_workflow_lineage_removed_edges"));
    assert.ok(relationshipScan);
    assert.ok(removedEdgeScan);
    assert.match(relationshipScan.sql, /updated_at < \$5::timestamptz/);
    assert.match(relationshipScan.sql, /relationship_id < \$6/);
    assert.match(relationshipScan.sql, /order by updated_at desc, relationship_id desc/);
    assert.match(removedEdgeScan.sql, /updated_at < \$5::timestamptz/);
    assert.match(removedEdgeScan.sql, /edge_id < \$6/);
    assert.match(removedEdgeScan.sql, /order by updated_at desc, edge_id desc/);
    assert.deepEqual(relationshipScan.params, [
      "org-a",
      "space-a",
      "foundry",
      "runtime-1",
      "2026-06-19T00:00:00.000Z",
      "rel-1",
      1001
    ]);
    assert.deepEqual(removedEdgeScan.params, [
      "org-a",
      "space-a",
      "foundry",
      "runtime-1",
      "2026-06-19T00:00:00.000Z",
      "edge-1",
      1001
    ]);
  });

  it("compacts workflow lineage overlays with bounded skip-locked deletes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("delete from platform_workflow_lineage_relationships")) {
          return { rows: [], rowCount: 4 };
        }
        if (sql.includes("delete from platform_workflow_lineage_removed_edges")) {
          return { rows: [], rowCount: 2 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformWorkflowLineagePersistence({
      connect: async () => client
    } as never);

    const result = await persistence.compactRelationshipOverlays(
      "foundry",
      "runtime-1",
      { organizationId: "org-a", spaceId: "space-a" },
      {
        updatedAtThrough: "2026-06-20T00:00:00.000Z",
        limit: 2500
      }
    );

    const relationshipDelete = queries.find((query) => query.sql.includes("delete from platform_workflow_lineage_relationships"));
    const removedEdgeDelete = queries.find((query) => query.sql.includes("delete from platform_workflow_lineage_removed_edges"));
    const runtimeSummaryRefresh = queries.find((query) => query.sql.includes("insert into platform_workflow_lineage_runtime_summary"));
    const runtimeSummaryCleanup = queries.find((query) => query.sql.includes("delete from platform_workflow_lineage_runtime_summary"));
    assert.ok(relationshipDelete);
    assert.ok(removedEdgeDelete);
    assert.ok(runtimeSummaryRefresh);
    assert.ok(runtimeSummaryCleanup);
    assert.match(relationshipDelete.sql, /ctid in/);
    assert.match(relationshipDelete.sql, /updated_at <= \$5::timestamptz/);
    assert.match(relationshipDelete.sql, /state = 'deleted'/);
    assert.match(relationshipDelete.sql, /for update skip locked/);
    assert.match(removedEdgeDelete.sql, /ctid in/);
    assert.match(removedEdgeDelete.sql, /updated_at <= \$5::timestamptz/);
    assert.match(removedEdgeDelete.sql, /state = 'inactive'/);
    assert.match(removedEdgeDelete.sql, /for update skip locked/);
    assert.match(runtimeSummaryRefresh.sql, /on conflict \(organization_id, space_id, namespace, runtime_id\) do update/);
    assert.match(runtimeSummaryRefresh.sql, /from platform_workflow_lineage_relationships relationships/);
    assert.match(runtimeSummaryRefresh.sql, /from platform_workflow_lineage_removed_edges removed_edges/);
    assert.match(runtimeSummaryCleanup.sql, /not exists/);
    assert.deepEqual(relationshipDelete.params, [
      "org-a",
      "space-a",
      "foundry",
      "runtime-1",
      "2026-06-20T00:00:00.000Z",
      2500
    ]);
    assert.deepEqual(JSON.parse(String(runtimeSummaryRefresh.params?.[0])), [
      {
        organization_id: "org-a",
        space_id: "space-a",
        namespace: "foundry",
        runtime_id: "runtime-1"
      }
    ]);
    assert.deepEqual(runtimeSummaryCleanup.params, runtimeSummaryRefresh.params);
    assert.equal(result.relationshipRowsDeleted, 4);
    assert.equal(result.removedEdgeRowsDeleted, 2);
    assert.equal(queries.some((query) => query.sql === "begin"), true);
    assert.equal(queries.some((query) => query.sql === "commit"), true);
  });
});
