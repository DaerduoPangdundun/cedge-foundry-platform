import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import {
  platformAssetGraphPersistedSnapshot,
  platformAssetGraphSnapshotWriteOperation
} from "../../../../asset_graph/platform_asset_graph_persistence.js";
import { PostgresPlatformAssetGraphPersistence } from "../domains/platform_persistence_postgres_asset_graph.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;
import { applyPostgresWriteOperation } from "../platform_persistence_postgres_write_operation_dispatch.js";

describe("PostgresPlatformAssetGraphPersistence", () => {
  it("writes and reads asset graph projections through tenant-aware SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAssetGraphPersistence({
      connect: async () => client
    } as never);

    await persistence.writeSnapshot("foundry", assetGraph(), TEST_TENANT);

    const statements = queries.map((item) => item.sql.trim());
    assert.ok(statements.includes("set local lock_timeout = '5000ms'"));
    assert.ok(statements.includes("set local idle_in_transaction_session_timeout = '15000ms'"));
    const snapshotInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_snapshots"));
    const nodeInsert = queries.find((item) => item.sql.includes("insert into platform_asset_nodes"));
    const edgeInsert = queries.find((item) => item.sql.includes("insert into platform_asset_edges"));
    const latestInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_latest"));
    const summaryInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_summary"));

    for (const query of [snapshotInsert, nodeInsert, edgeInsert, latestInsert, summaryInsert]) {
      assert.ok(query);
      assert.match(query.sql, /organization_id, space_id/);
      assert.equal(query.params?.[0], "platform");
      assert.equal(query.params?.[1], "platform-default");
    }
    assert.match(latestInsert?.sql ?? "", /on conflict \(organization_id, space_id, namespace\)/);
    assert.match(summaryInsert?.sql ?? "", /snapshots = platform_asset_graph_summary\.snapshots \+ 1/);
    assert.equal(summaryInsert?.params?.[6], 2);
    assert.equal(summaryInsert?.params?.[7], 1);

    queries.length = 0;
    await persistence.readLatestSnapshot("foundry", TEST_TENANT);
    assert.match(queries[0]?.sql ?? "", /set_config/);
    const read = queries.find((item) => item.sql.includes("from platform_asset_graph_latest"));
    assert.ok(read);
    assert.match(read.sql, /latest\.organization_id = \$1/);
    assert.match(read.sql, /latest\.space_id = \$2/);
    assert.deepEqual(read.params, ["platform", "platform-default", "foundry"]);
  });

  it("writes asset graph snapshots through the generic write operation dispatcher", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      }
    };
    const graph = assetGraph();
    const snapshot = platformAssetGraphPersistedSnapshot(graph, {
      snapshotId: "asset-graph-snapshot-batch",
      persistedAt: "2026-06-06T01:00:00.000Z"
    });

    await applyPostgresWriteOperation(
      client as never,
      platformAssetGraphSnapshotWriteOperation("foundry", snapshot, {
        organizationId: "org-asset",
        spaceId: "space-asset"
      })
    );

    const snapshotInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_snapshots"));
    const latestInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_latest"));
    assert.equal(snapshotInsert?.params?.[0], "org-asset");
    assert.equal(snapshotInsert?.params?.[1], "space-asset");
    assert.equal(snapshotInsert?.params?.[3], "asset-graph-snapshot-batch");
    assert.equal(latestInsert?.params?.[4], "asset-graph-snapshot-batch");
  });

  it("stores normalized graph metadata and bounds large node payloads by encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAssetGraphPersistence({
      connect: async () => client
    } as never);
    const largeDetails = "x".repeat(3 * 1024 * 1024);
    const graph = assetGraph();
    graph.nodes = Array.from({ length: 3 }, (_, index) => ({
      id: `node-${index}`,
      kind: "dataset",
      sourceId: `source-${index}`,
      label: `Node ${index}`,
      source: "test",
      details: `${largeDetails}-${index}`
    })) as unknown as typeof graph.nodes;
    graph.edges = [];

    await persistence.writeSnapshot("foundry", graph, TEST_TENANT);

    const snapshotInsert = queries.find((item) => item.sql.includes("insert into platform_asset_graph_snapshots"));
    assert.ok(snapshotInsert);
    const storedGraphMetadata = JSON.parse(String(snapshotInsert.params?.[11]));
    assert.equal(storedGraphMetadata.nodes, undefined);
    assert.equal(storedGraphMetadata.edges, undefined);
    assert.ok(Buffer.byteLength(String(snapshotInsert.params?.[11]), "utf8") < 1024 * 1024);
    const nodeWrites = queries.filter((item) => item.sql.includes("insert into platform_asset_nodes"));
    assert.deepEqual(nodeWrites.map((item) => JSON.parse(String(item.params?.[4])).length), [2, 1]);
    assert.ok(nodeWrites.every((item) => Buffer.byteLength(String(item.params?.[4]), "utf8") <= 8 * 1024 * 1024));
  });
});

function assetGraph(): PlatformAssetGraphResponse {
  return {
    ok: true,
    kind: "platform_asset_graph",
    generatedAt: "2026-06-06T00:00:00.000Z",
    provenance: {
      runtimeId: "runtime-1",
      diagnostics: []
    },
    summary: {
      nodes: 2,
      edges: 1,
      sources: []
    },
    nodes: [
      { id: "node-a", kind: "dataset", sourceId: "a", label: "A", source: "test" },
      { id: "node-b", kind: "dataset", sourceId: "b", label: "B", source: "test" }
    ],
    edges: [
      { id: "edge-a-b", from: "node-a", to: "node-b", kind: "depends_on", source: "test" }
    ]
  } as unknown as PlatformAssetGraphResponse;
}
