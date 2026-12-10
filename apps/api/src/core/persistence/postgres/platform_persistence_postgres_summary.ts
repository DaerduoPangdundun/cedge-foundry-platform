import pg from "pg";
import type { PlatformPersistenceStatus } from "../platform_persistence_primitives.js";
import type {
  PlatformPersistenceSchemaBaselineLifecycle,
  PlatformPersistenceSchemaBaselineLifecycleModule,
  PlatformPersistenceSummaryResponse
} from "../platform_persistence_summary.js";
import { platformPersistenceSummary } from "../platform_persistence_summary_model.js";
import { iso } from "./platform_persistence_postgres_model.js";
import { compareSchemaBaselineVersions, type PostgresSchemaBaselineState } from "./platform_persistence_postgres_schema_model.js";
import { withPostgresTenantClient } from "./platform_persistence_postgres_tenant.js";
import { platformSystemTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";

export async function readPostgresPlatformPersistenceSummary(
  pool: pg.Pool,
  status: PlatformPersistenceStatus,
  generatedAt = new Date().toISOString(),
  schemaState?: PostgresSchemaBaselineState
): Promise<PlatformPersistenceSummaryResponse> {
  return withPostgresTenantClient(pool, platformSystemTenantScope(), async (client, tenant) => {
  const recordRows = await client.query(
      `select namespace, area, record_type, records, latest_updated_at
       from platform_record_summary
       where organization_id = $1 and space_id = $2
       order by namespace, area, record_type`,
      [tenant.organizationId, tenant.spaceId]
    );
  const eventRows = await client.query(
      `select namespace, area, event_type, events, latest_created_at
       from platform_event_summary
       where organization_id = $1 and space_id = $2
       order by namespace, area, event_type`,
      [tenant.organizationId, tenant.spaceId]
    );
  const assetGraphRows = await client.query(
      `select namespace,
              runtime_id,
              latest_snapshot_id,
              latest_persisted_at,
              snapshots,
              nodes,
              edges
       from platform_asset_graph_summary
       where organization_id = $1 and space_id = $2
       order by namespace`,
      [tenant.organizationId, tenant.spaceId]
    );
  const workflowLineageRows = await client.query(
      `select namespace,
              runtime_id,
              relationship_rows,
              active_relationships,
              deleted_relationships,
              removed_edge_rows,
              active_removed_edges,
              latest_updated_at
       from platform_workflow_lineage_runtime_summary
       where organization_id = $1 and space_id = $2
       order by namespace, runtime_id`,
      [tenant.organizationId, tenant.spaceId]
    );
  const ontologyDefinitionRows = await client.query(
      `select namespace,
              status,
              definition_type,
              definitions,
              latest_published_at
       from platform_ontology_definition_summary
       where organization_id = $1 and space_id = $2
       order by namespace, status, definition_type`,
      [tenant.organizationId, tenant.spaceId]
    );
  const projectResourceRows = await client.query(
      `select namespace,
              project_id,
              resource_type,
              status,
              resources,
              latest_updated_at
       from platform_project_resource_summary
       where organization_id = $1 and space_id = $2
       order by namespace, project_id, resource_type, status`,
      [tenant.organizationId, tenant.spaceId]
    );
  const logicDraftRows = await client.query(
      `select namespace,
              project_id,
              status,
              drafts,
              latest_updated_at
       from platform_logic_draft_summary
       where organization_id = $1 and space_id = $2
       order by namespace, project_id, status`,
      [tenant.organizationId, tenant.spaceId]
    );
  const projectResourceFileRows = await client.query(
      `select namespace,
              coalesce(sum(files), 0)::int as files,
              coalesce(sum(bytes), 0)::bigint as bytes,
              max(latest_created_at) as latest_created_at
       from platform_project_resource_file_summary
       where organization_id = $1 and space_id = $2
       group by namespace
       order by namespace`,
      [tenant.organizationId, tenant.spaceId]
    );
  const schemaBaselineRows = await client.query(
      `select version, filename, checksum, status, applied_at, completed_at
       from platform_schema_baseline
       order by version`
    );
  const records = recordRows.rows.map((row) => ({
    namespace: String(row.namespace),
    area: String(row.area),
    recordType: String(row.record_type),
    records: Number(row.records),
    ...(row.latest_updated_at ? { latestUpdatedAt: iso(row.latest_updated_at) } : {})
  }));
  const values: PlatformPersistenceSummaryResponse["values"] = [];
  const events = eventRows.rows.map((row) => ({
    namespace: String(row.namespace),
    area: String(row.area),
    eventType: String(row.event_type),
    events: Number(row.events),
    ...(row.latest_created_at ? { latestCreatedAt: iso(row.latest_created_at) } : {})
  }));
  const assetGraphs = assetGraphRows.rows.map((row) => ({
    namespace: String(row.namespace),
    runtimeId: String(row.runtime_id),
    snapshots: Number(row.snapshots),
    nodes: Number(row.nodes),
    edges: Number(row.edges),
    ...(row.latest_snapshot_id ? { latestSnapshotId: String(row.latest_snapshot_id) } : {}),
    ...(row.latest_persisted_at ? { latestPersistedAt: iso(row.latest_persisted_at) } : {})
  }));
  const workflowLineage = workflowLineageRows.rows.map((row) => ({
    namespace: String(row.namespace),
    runtimeId: String(row.runtime_id),
    relationshipRows: Number(row.relationship_rows),
    activeRelationships: Number(row.active_relationships),
    deletedRelationships: Number(row.deleted_relationships),
    removedEdgeRows: Number(row.removed_edge_rows),
    activeRemovedEdges: Number(row.active_removed_edges),
    ...(row.latest_updated_at ? { latestUpdatedAt: iso(row.latest_updated_at) } : {})
  }));
  const ontologyDefinitions = ontologyDefinitionRows.rows.map((row) => ({
    namespace: String(row.namespace),
    status: String(row.status),
    definitionType: String(row.definition_type),
    definitions: Number(row.definitions),
    ...(row.latest_published_at ? { latestPublishedAt: iso(row.latest_published_at) } : {})
  }));
  const projectResources = projectResourceRows.rows.map((row) => ({
    namespace: String(row.namespace),
    projectId: String(row.project_id),
    resourceType: String(row.resource_type),
    status: String(row.status),
    resources: Number(row.resources),
    ...(row.latest_updated_at ? { latestUpdatedAt: iso(row.latest_updated_at) } : {})
  }));
  const logicDrafts = logicDraftRows.rows.map((row) => ({
    namespace: String(row.namespace),
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    status: String(row.status),
    drafts: Number(row.drafts),
    ...(row.latest_updated_at ? { latestUpdatedAt: iso(row.latest_updated_at) } : {})
  }));
  const projectResourceFiles = projectResourceFileRows.rows.map((row) => ({
    namespace: String(row.namespace),
    files: Number(row.files),
    bytes: Number(row.bytes),
    ...(row.latest_created_at ? { latestCreatedAt: iso(row.latest_created_at) } : {})
  }));
  const schemaBaseline = schemaBaselineRows.rows
    .filter((row) => row.status === "applied")
    .map((row) => String(row.version));
  const schemaBaselineLifecycle = schemaState
    ? platformPersistenceSchemaBaselineLifecycle(schemaState, schemaBaselineRows.rows)
    : undefined;
  return platformPersistenceSummary({
    generatedAt,
    status,
    records,
    values,
    events,
    assetGraphs,
    workflowLineage,
    ontologyDefinitions,
    projectResources,
    logicDrafts,
    projectResourceFiles,
    schemaBaseline,
    ...(schemaBaselineLifecycle ? { schemaBaselineLifecycle } : {})
  });
  });
}

export function platformPersistenceSchemaBaselineLifecycle(
  state: PostgresSchemaBaselineState,
  databaseRows: Array<Record<string, unknown>>
): PlatformPersistenceSchemaBaselineLifecycle {
  const rowsByVersion = new Map(databaseRows.map((row) => [String(row.version), row]));
  const activeVersions = new Set(state.schemas.map((schema) => schema.version));
  const retiredVersions = new Set(state.retiredModules.map((retirement) => retirement.version));
  const modules: PlatformPersistenceSchemaBaselineLifecycleModule[] = [];

  for (const schema of state.schemas) {
    const row = rowsByVersion.get(schema.version);
    const ready = row?.status === "applied"
      && row.filename === schema.filename
      && row.checksum === schema.checksum;
    modules.push(schemaLifecycleModule(schema, row, "active", ready));
  }
  for (const retirement of state.retiredModules) {
    const row = rowsByVersion.get(retirement.version);
    const ready = !row || (
      row.status === "applied"
      && row.filename === retirement.filename
      && row.checksum === retirement.checksum
    );
    modules.push({
      ...schemaLifecycleModule(retirement, row, "retired", ready),
      retiredAt: retirement.retiredAt,
      reason: retirement.reason
    });
  }
  for (const row of databaseRows) {
    const version = String(row.version);
    if (activeVersions.has(version) || retiredVersions.has(version)) continue;
    modules.push(schemaLifecycleModule({
      version,
      filename: String(row.filename ?? ""),
      checksum: String(row.checksum ?? "")
    }, row, "unregistered", false));
  }

  modules.sort((left, right) => compareSchemaBaselineVersions(left.version, right.version));
  const driftedModules = modules.filter((module) => module.health === "drift").length;
  return {
    status: driftedModules ? "drift" : "ready",
    activeModules: state.schemas.length,
    retiredModules: state.retiredModules.length,
    retiredInDatabase: state.retiredModules.filter((retirement) => rowsByVersion.has(retirement.version)).length,
    unregisteredModules: modules.filter((module) => module.lifecycle === "unregistered").length,
    driftedModules,
    modules
  };
}

function schemaLifecycleModule(
  schema: { version: string; filename: string; checksum: string },
  row: Record<string, unknown> | undefined,
  lifecycle: PlatformPersistenceSchemaBaselineLifecycleModule["lifecycle"],
  ready: boolean
): PlatformPersistenceSchemaBaselineLifecycleModule {
  return {
    version: schema.version,
    filename: schema.filename,
    checksum: schema.checksum,
    lifecycle,
    health: ready ? "ready" : "drift",
    databaseStatus: row ? String(row.status ?? "unknown") : "absent",
    ...(row?.applied_at ? { appliedAt: iso(row.applied_at as string | Date) } : {}),
    ...(row?.completed_at ? { completedAt: iso(row.completed_at as string | Date) } : {})
  };
}
