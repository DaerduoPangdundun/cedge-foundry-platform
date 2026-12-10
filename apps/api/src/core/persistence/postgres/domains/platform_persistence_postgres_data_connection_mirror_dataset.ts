import pg from 'pg';
import type {
  DataConnectionOperationRecord,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorGovernanceSummary,
  DataConnectionSourceMirrorHealthSummary,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionWriteBackProposalRecord
} from '#shared/data-connection';
import type {
  DataConnectionAuditPersistence,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewUpsertOperation,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaSnapshotUpsertOperation,
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointUpsertOperation,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSourceMirrorUpsertOperation,
  DataConnectionSyncScheduleUpsertOperation,
  DataConnectionSyncSnapshotUpsertOperation,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionWriteBackProposalUpsertOperation
} from '../../platform_persistence_extensions.js';
import type {
  DataConnectionLegacyImportedRowEventScope,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowEventFilters,
  DataConnectionMirroredDatasetRowFilters,
  DataConnectionMirroredDatasetRowPage,
  DataConnectionMirroredDatasetRowPageOptions,
  DataConnectionMirroredDatasetRowPageReader,
  DataConnectionMirrorDatasetPersistence
} from '../../platform_persistence_extensions.js';
import type { DataConnectionProjectScope } from '../../platform_persistence_extensions.js';
import { platformTenantScope, type PlatformTenantScope } from '../../../../platform/tenancy/platform_tenant_scope.js';
import { boundedLimit, iso } from '../platform_persistence_postgres_model.js';
import { mirrorGenerationRowPayloadJoinSql } from './platform_persistence_postgres_data_connection_mirror_generation_stage_sql.js';
import { mirroredDatasetRowFromResultRow, readPostgresLegacyImportedMirrorRowEvents } from './platform_persistence_postgres_data_connection_mirror_rows.js';
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from '../platform_persistence_postgres_tenant.js';

function appendMirroredDatasetProjectFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionProjectScope
): void {
  appendDataConnectionProjectFilters(where, params, filters);
}

function appendDataConnectionProjectFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionProjectScope
): void {
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  if (filters.resourceType) {
    params.push(filters.resourceType);
    where.push(`resource_type = $${params.length}`);
  }
}

function appendMirroredDatasetRowFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionMirroredDatasetRowFilters
): void {
  appendMirroredDatasetProjectFilters(where, params, filters);
  if (filters.mirrorId) {
    params.push(filters.mirrorId);
    where.push(`mirror_id = $${params.length}`);
  }
  if (filters.rowId) {
    params.push(filters.rowId);
    where.push(`row_id = $${params.length}`);
  }
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (filters.sourceInstanceId) {
    params.push(filters.sourceInstanceId);
    where.push(`source_instance_id = $${params.length}`);
  }
  if (filters.sourcePrimaryKey) {
    params.push(filters.sourcePrimaryKey);
    where.push(`source_primary_key = $${params.length}`);
  }
  if (filters.targetDatasetId) {
    params.push(filters.targetDatasetId);
    where.push(`target_dataset_id = $${params.length}`);
  }
  if (filters.targetObjectTypeId) {
    params.push(filters.targetObjectTypeId);
    where.push(`target_object_type_id = $${params.length}`);
  }
  if (filters.schemaDigest) {
    params.push(filters.schemaDigest);
    where.push(`schema_digest = $${params.length}`);
  }
}

function appendMirroredDatasetRowEventFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionMirroredDatasetRowEventFilters
): void {
  appendMirroredDatasetRowFilters(where, params, filters);
  if (filters.eventIds !== undefined) {
    const eventIds = [...new Set(filters.eventIds.filter((eventId) => eventId.trim().length > 0))];
    params.push(eventIds);
    where.push(`event_id = any($${params.length}::text[])`);
  }
  if (typeof filters.active === "boolean") {
    params.push(filters.active ? "upsert" : "delete");
    where.push(`operation = $${params.length}`);
  }
  if (filters.runId) {
    params.push(filters.runId);
    where.push(`run_id = $${params.length}`);
  }
  if (filters.operation) {
    params.push(filters.operation);
    where.push(`operation = $${params.length}`);
  }
}

function mirroredDatasetRowsSql(
  active: boolean | undefined,
  conditions: string[],
  limitParameter: number,
  columns = "*"
): string {
  const activeRows = `select organization_id, space_id, namespace, mirror_id, row_id,
                             project_id, resource_id, resource_type, source_id, source_instance_id,
                             source_primary_key, generation_rows.target_dataset_id, generation_rows.target_object_type_id,
                             schema_version, schema_digest, content_digest,
                             coalesce(generation_rows.row_payload, active_payload.payload) as row_payload, search_text,
                             latest_event_id, last_run_id, first_seen_at, updated_at,
                             null::timestamptz as deleted_at, true as active,
                             security, diagnostics, coalesce(generation_rows.provenance, generation.row_provenance_default) as provenance
                      from platform_data_connection_mirror_generation_rows generation_rows
                      join platform_data_connection_mirror_heads heads
                        using (organization_id, space_id, namespace, mirror_id)
                      join platform_data_connection_mirror_generations generation
                        using (organization_id, space_id, namespace, mirror_id, generation_id)
                      ${mirrorGenerationRowPayloadJoinSql("generation_rows", "active_payload")}
                     where generation_rows.generation_id = heads.active_generation_id`;
  const tombstones = `select events.organization_id, events.space_id, events.namespace,
                             events.mirror_id, events.row_id,
                             events.project_id, events.resource_id, events.resource_type,
                             events.source_id, events.source_instance_id,
                             events.source_primary_key,
                             events.target_dataset_id, events.target_object_type_id,
                             events.event_payload ->> 'schemaVersion' as schema_version,
                             events.schema_digest, events.content_digest,
                             '{}'::jsonb as row_payload, null::text as search_text,
                             events.event_id as latest_event_id,
                             events.run_id as last_run_id,
                             coalesce(base.first_seen_at, events.committed_at) as first_seen_at,
                             events.committed_at as updated_at, events.committed_at as deleted_at,
                             false as active, events.event_payload -> 'security' as security,
                             coalesce(events.event_payload -> 'diagnostics', '[]'::jsonb) as diagnostics,
                             events.event_payload -> 'provenance' as provenance
                        from platform_data_connection_mirror_generation_events events
                        join platform_data_connection_mirror_heads heads
                          using (organization_id, space_id, namespace, mirror_id)
                        join platform_data_connection_mirror_generations generations
                          on generations.organization_id = events.organization_id
                         and generations.space_id = events.space_id
                         and generations.namespace = events.namespace
                         and generations.mirror_id = events.mirror_id
                         and generations.generation_id = events.generation_id
                        left join platform_data_connection_mirror_generation_rows base
                          on base.organization_id = events.organization_id
                         and base.space_id = events.space_id
                         and base.namespace = events.namespace
                         and base.mirror_id = events.mirror_id
                         and base.generation_id = generations.base_generation_id
                         and base.row_id = events.row_id
                       where events.generation_id = heads.active_generation_id
                         and events.operation = 'delete'`;
  const window = `order by updated_at desc, row_id asc, mirror_id asc limit $${limitParameter}`;
  const branch = (source: string, projection = "*") => `select ${projection}
    from (${source}) mirrored_rows where ${conditions.join(" and ")} ${window}`;
  if (active === true) return branch(activeRows, columns);
  if (active === false) return branch(tombstones, columns);
  // Only the top page from either source can contribute to the merged page.
  return `select ${columns} from ((${branch(activeRows)}) union all (${branch(tombstones)})) mirrored_rows ${window}`;
}

function mirroredDatasetRowEventFromResultRow(
  row: pg.QueryResultRow
): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: String(row.event_id),
    rowId: String(row.row_id),
    mirrorId: String(row.mirror_id),
    runId: String(row.run_id),
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
    ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
    sourceId: String(row.source_id),
    ...(row.source_instance_id ? { sourceInstanceId: String(row.source_instance_id) } : {}),
    sourcePrimaryKey: String(row.source_primary_key),
    operation: row.operation as DataConnectionMirroredDatasetRowEventRecord["operation"],
    ...(row.target_dataset_id ? { targetDatasetId: String(row.target_dataset_id) } : {}),
    ...(row.target_object_type_id ? { targetObjectTypeId: String(row.target_object_type_id) } : {}),
    ...(row.schema_version ? { schemaVersion: String(row.schema_version) } : {}),
    ...(row.schema_digest ? { schemaDigest: String(row.schema_digest) } : {}),
    contentDigest: String(row.content_digest),
    payload: (row.row_payload ?? {}) as Record<string, unknown>,
    ...(row.search_text !== null && row.search_text !== undefined
      ? { searchText: String(row.search_text) }
      : {}),
    committedAt: iso(row.committed_at),
    ingestedAt: iso(row.ingested_at),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {}),
    ...(row.security
      ? { security: row.security as NonNullable<DataConnectionMirroredDatasetRowEventRecord["security"]> }
      : {}),
    diagnostics: (row.diagnostics ?? []) as string[],
    provenance: row.provenance as DataConnectionMirroredDatasetRowEventRecord["provenance"]
  };
}

function mirroredDatasetRowCursorFromResultRow(
  row: pg.QueryResultRow | undefined
): DataConnectionMirroredDatasetRowCursor | undefined {
  if (!row) return undefined;
  return {
    updatedAt: String(row.cursor_updated_at),
    rowId: String(row.row_id),
    mirrorId: String(row.mirror_id)
  };
}

export class PostgresDataConnectionMirrorDatasetPersistence implements DataConnectionMirrorDatasetPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listRows(
    namespace: string,
    limit = 50,
    filters: DataConnectionMirroredDatasetRowFilters = {}
  ): Promise<DataConnectionMirroredDatasetRowRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirroredDatasetRowFilters(where, params, filters);
    params.push(boundedLimit(limit, 50, 1000));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      mirroredDatasetRowsSql(filters.active, where, params.length),
      params
    );
    return result.rows.map(mirroredDatasetRowFromResultRow);
  }

  async listRowsPage(
    namespace: string,
    options: DataConnectionMirroredDatasetRowPageOptions = {}
  ): Promise<DataConnectionMirroredDatasetRowPage> {
    await this.ready();
    return this.readRowsPage(namespace, options);
  }

  async withRowsSnapshot<T>(
    namespace: string,
    scope: PlatformTenantScope,
    read: (listRowsPage: DataConnectionMirroredDatasetRowPageReader) => Promise<T>
  ): Promise<T> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin transaction isolation level repeatable read read only");
      try {
        const result = await read((options = {}) => this.readRowsPage(namespace, {
          ...options,
          filters: { ...options.filters, ...tenant }
        }, client));
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  private async readRowsPage(
    namespace: string,
    options: DataConnectionMirroredDatasetRowPageOptions,
    client?: pg.PoolClient
  ): Promise<DataConnectionMirroredDatasetRowPage> {
    const limit = boundedLimit(options.limit ?? 500, 500, 1000);
    const filters = options.activeOnly
      ? { ...(options.filters ?? {}), active: true }
      : options.filters ?? {};
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirroredDatasetRowFilters(where, params, filters);
    if (options.cursor) {
      const updatedAtParam = params.push(options.cursor.updatedAt);
      const rowIdParam = params.push(options.cursor.rowId);
      const afterRow = options.cursor.mirrorId
        ? `(row_id, mirror_id) > ($${rowIdParam}, $${params.push(options.cursor.mirrorId)})`
        : `row_id > $${rowIdParam}`;
      where.push(
        `(updated_at < $${updatedAtParam}::timestamptz or (updated_at = $${updatedAtParam}::timestamptz and ${afterRow}))`
      );
    }
    params.push(limit + 1);
    const sql = mirroredDatasetRowsSql(filters.active, where, params.length,
      `*, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_updated_at`);
    const result = client
      ? await client.query(sql, params)
      : await queryPostgresTenant(this.pool, tenant, sql, params);
    const pageRows = result.rows;
    const hasMore = pageRows.length > limit;
    const rows = pageRows.slice(0, limit);
    const nextCursor = hasMore ? mirroredDatasetRowCursorFromResultRow(rows[rows.length - 1]) : undefined;
    return {
      rows: rows.map(mirroredDatasetRowFromResultRow),
      limit,
      ...(nextCursor ? { nextCursor } : {}),
      summary: {
        total: pageRows.length,
        active: pageRows.filter((row) => row.active === true).length,
        deleted: pageRows.filter((row) => row.active === false).length,
        totalMode: options.cursor || hasMore ? "lower_bound" : "exact"
      }
    };
  }

  async listRowEvents(
    namespace: string,
    limit = 50,
    filters: DataConnectionMirroredDatasetRowEventFilters = {}
  ): Promise<DataConnectionMirroredDatasetRowEventRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirroredDatasetRowEventFilters(where, params, filters);
    params.push(boundedLimit(limit, 50, 1000));
    const historyOrder = "committed_at desc, event_id desc, mirror_id asc, generation_id asc";
    const events = `select events.*
           from platform_data_connection_mirror_generation_events events
           join platform_data_connection_mirror_generations generations
             using (organization_id, space_id, namespace, mirror_id, generation_id)
          where generations.status in ('published', 'retired')`;
    const matchingEvents = `from (${events}) mirrored_events where ${where.join(" and ")}`;
    // A copied event must not consume another ID's slot in the replay batch.
    const rowEventSource = filters.eventIds === undefined ? matchingEvents :
      `from (
         select distinct on (mirror_id, event_id) event_payload, committed_at, event_id, mirror_id, generation_id
         ${matchingEvents}
         order by mirror_id, event_id, committed_at desc, generation_id asc
       ) distinct_events`;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select event_payload
       ${rowEventSource}
       order by ${historyOrder}
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.event_payload as DataConnectionMirroredDatasetRowEventRecord);
  }

  async readLegacyImportedRowEvents(
    namespace: string,
    scope: DataConnectionLegacyImportedRowEventScope
  ): Promise<DataConnectionMirroredDatasetRowEventRecord[]> {
    await this.ready();
    return readPostgresLegacyImportedMirrorRowEvents(this.pool, namespace, { ...scope, ...platformTenantScope(scope) });
  }

  private async listPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    filters: DataConnectionProjectScope,
    payloadExpression = "payload"
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select ${payloadExpression} as payload
       from ${table}
       where ${where.join(" and ")}
       order by ${orderBy}
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as T);
  }
}
