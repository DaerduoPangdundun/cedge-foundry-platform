import pg from "pg";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import type {
  PlatformAssetGraphPersistedSnapshot,
  PlatformAssetGraphPersistence,
  PlatformAssetGraphPersistenceWriteResult,
  PlatformAssetGraphSnapshotWriteOperation
} from "../../../../asset_graph/platform_asset_graph_persistence.js";
import {
  platformAssetGraphPersistedSnapshot,
  platformAssetGraphSnapshotWriteOperation
} from "../../../../asset_graph/platform_asset_graph_persistence.js";
import {
  iso,
  writeBatchTransactionGuardStatements
} from "../platform_persistence_postgres_model.js";
import { incrementPostgresEventSummary } from "../platform_persistence_postgres_generic_summary.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../../../platform/tenancy/platform_tenant_scope.js";

export class PostgresPlatformAssetGraphPersistence implements PlatformAssetGraphPersistence {
  constructor(private readonly pool: pg.Pool) {}

  async writeSnapshot(
    namespace: string,
    graph: PlatformAssetGraphResponse,
    tenantScope: PlatformTenantScope
  ): Promise<PlatformAssetGraphPersistenceWriteResult> {
    const snapshot = platformAssetGraphPersistedSnapshot(graph);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await writePostgresAssetGraphSnapshot(
        client,
        platformAssetGraphSnapshotWriteOperation(namespace, snapshot, platformTenantScope(tenantScope))
      );
      await client.query("commit");
      return {
        snapshotId: snapshot.snapshotId,
        persistedAt: snapshot.persistedAt,
        runtimeId: snapshot.runtimeId,
        nodes: snapshot.nodes,
        edges: snapshot.edges
      };
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async readLatestSnapshot(namespace: string, tenantScope: PlatformTenantScope): Promise<PlatformAssetGraphPersistedSnapshot | null> {
    return withPostgresTenantClient(this.pool, platformTenantScope(tenantScope), async (client, tenant) => {
      const result = await client.query(
        `select snapshots.snapshot_id,
                snapshots.runtime_id,
                snapshots.generated_at,
                snapshots.persisted_at,
                snapshots.node_count,
                snapshots.edge_count,
                snapshots.summary,
                snapshots.diagnostics,
                snapshots.graph
         from platform_asset_graph_latest latest
         join platform_asset_graph_snapshots snapshots
           on snapshots.organization_id = latest.organization_id
          and snapshots.space_id = latest.space_id
          and snapshots.namespace = latest.namespace
          and snapshots.snapshot_id = latest.snapshot_id
         where latest.organization_id = $1 and latest.space_id = $2 and latest.namespace = $3`,
        [tenant.organizationId, tenant.spaceId, namespace]
      );
      const row = result.rows[0];
      if (!row) return null;
      const [nodes, edges] = await Promise.all([
        client.query<{ payload: PlatformAssetGraphResponse["nodes"][number] }>(
          `select payload
           from platform_asset_nodes
           where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
           order by node_id`,
          [tenant.organizationId, tenant.spaceId, namespace, row.snapshot_id]
        ),
        client.query<{ payload: PlatformAssetGraphResponse["edges"][number] }>(
          `select payload
           from platform_asset_edges
           where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
           order by edge_id`,
          [tenant.organizationId, tenant.spaceId, namespace, row.snapshot_id]
        )
      ]);
      const metadata = row.graph as Omit<PlatformAssetGraphResponse, "nodes" | "edges">;
      return {
        snapshotId: String(row.snapshot_id),
        persistedAt: iso(row.persisted_at),
        runtimeId: String(row.runtime_id),
        nodes: Number(row.node_count),
        edges: Number(row.edge_count),
        graph: {
          ...metadata,
          generatedAt: iso(row.generated_at),
          summary: row.summary as PlatformAssetGraphResponse["summary"],
          provenance: {
            ...metadata.provenance,
            runtimeId: String(row.runtime_id),
            diagnostics: row.diagnostics as string[]
          },
          nodes: nodes.rows.map((item) => item.payload),
          edges: edges.rows.map((item) => item.payload)
        }
      };
    });
  }
}

export async function writePostgresAssetGraphSnapshot(
  client: pg.PoolClient,
  operation: PlatformAssetGraphSnapshotWriteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const { graph, snapshotId, persistedAt } = operation.snapshot;
  const { nodes: _nodes, edges: _edges, ...graphMetadata } = graph;
  await client.query(
    `insert into platform_asset_graph_snapshots
      (organization_id, space_id, namespace, snapshot_id, runtime_id, generated_at, persisted_at, node_count, edge_count, summary, diagnostics, graph)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshotId,
      operation.snapshot.runtimeId,
      graph.generatedAt,
      persistedAt,
      operation.snapshot.nodes,
      operation.snapshot.edges,
      serializedPostgresJsonbValue(graph.summary, { valueLabel: "Asset Graph summary" }).json,
      serializedPostgresJsonbValue(graph.provenance.diagnostics, { valueLabel: "Asset Graph diagnostics" }).json,
      serializedPostgresJsonbValue(graphMetadata, { valueLabel: "Asset Graph metadata" }).json
    ]
  );
  for (const batch of serializedPostgresJsonbBatches(graph.nodes, (node) => ({
    node_id: node.id,
    kind: node.kind,
    source_id: node.sourceId,
    label: node.label,
    source: node.source,
    payload: node
  }), { rowLabel: (row) => row.node_id })) {
    await client.query(
      `insert into platform_asset_nodes
        (organization_id, space_id, namespace, snapshot_id, node_id, kind, source_id, label, source, payload)
       select $1, $2, $3, $4, rows.node_id, rows.kind, rows.source_id, rows.label, rows.source, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(
         node_id text,
         kind text,
         source_id text,
         label text,
         source text,
         payload jsonb
       )`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        snapshotId,
        batch.json
      ]
    );
  }
  for (const batch of serializedPostgresJsonbBatches(graph.edges, (edge) => ({
    edge_id: edge.id,
    from_node_id: edge.from,
    to_node_id: edge.to,
    kind: edge.kind,
    source: edge.source,
    payload: edge
  }), { rowLabel: (row) => row.edge_id })) {
    await client.query(
      `insert into platform_asset_edges
        (organization_id, space_id, namespace, snapshot_id, edge_id, from_node_id, to_node_id, kind, source, payload)
       select $1, $2, $3, $4, rows.edge_id, rows.from_node_id, rows.to_node_id, rows.kind, rows.source, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(
         edge_id text,
         from_node_id text,
         to_node_id text,
         kind text,
         source text,
         payload jsonb
       )`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        snapshotId,
        batch.json
      ]
    );
  }
  await client.query(
    `insert into platform_asset_graph_latest (organization_id, space_id, namespace, runtime_id, snapshot_id, updated_at)
     values ($1, $2, $3, $4, $5, $6::timestamptz)
     on conflict (organization_id, space_id, namespace)
     do update set runtime_id = excluded.runtime_id,
                   snapshot_id = excluded.snapshot_id,
                   updated_at = excluded.updated_at`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.snapshot.runtimeId, snapshotId, persistedAt]
  );
  await client.query(
    `insert into platform_asset_graph_summary
      (organization_id, space_id, namespace, runtime_id, latest_snapshot_id, latest_persisted_at,
       snapshots, nodes, edges, refreshed_at)
     values ($1, $2, $3, $4, $5, $6::timestamptz, 1, $7, $8, $6::timestamptz)
     on conflict (organization_id, space_id, namespace)
     do update set runtime_id = excluded.runtime_id,
                   latest_snapshot_id = excluded.latest_snapshot_id,
                   latest_persisted_at = excluded.latest_persisted_at,
                   snapshots = platform_asset_graph_summary.snapshots + 1,
                   nodes = excluded.nodes,
                   edges = excluded.edges,
                   refreshed_at = excluded.refreshed_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.snapshot.runtimeId,
      snapshotId,
      persistedAt,
      operation.snapshot.nodes,
      operation.snapshot.edges
    ]
  );
  await client.query(
    `insert into platform_events (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      "asset-graph",
      "asset_graph.snapshot.persisted",
      snapshotId,
      serializedPostgresJsonbValue({
        at: persistedAt,
        snapshotId,
        runtimeId: operation.snapshot.runtimeId,
        nodes: operation.snapshot.nodes,
        edges: operation.snapshot.edges
      }, { valueLabel: "Asset Graph snapshot event" }).json,
      persistedAt
    ]
  );
  await incrementPostgresEventSummary(client, [
    {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      namespace: operation.namespace,
      area: "asset-graph",
      eventType: "asset_graph.snapshot.persisted",
      events: 1,
      latestCreatedAt: persistedAt
    }
  ]);
}
