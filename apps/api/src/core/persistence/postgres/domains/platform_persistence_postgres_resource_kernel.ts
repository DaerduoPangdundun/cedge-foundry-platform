import pg from "pg";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  assertPlatformResourceKindDefinition,
  assertPlatformResourceRelationUpsert,
  assertPlatformResourceUpsert,
  type PlatformResourceKernelPersistence,
  type PlatformResourceKindDefinition,
  type PlatformResourceListOptions,
  type PlatformResourcePage,
  type PlatformResourceRecord,
  type PlatformResourceRelationListOptions,
  type PlatformResourceRelationPage,
  type PlatformResourceRelationRecord,
  type PlatformResourceRelationUpsert,
  type PlatformResourceVersionListOptions,
  type PlatformResourceVersionPage,
  type PlatformResourceVersionRecord,
  type PlatformResourceUpsert
} from "../../../../platform/resources/platform_resource_kernel.js";
import { boundedLimit, preciseCursorTimestampSql, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";

export type PostgresPlatformResourceUpsert<T = unknown> = PlatformResourceUpsert<T> & {
  expectedUpdatedAt?: string;
  foundryConfigDraftTransactionId?: string;
};

interface PlatformResourceRow {
  cursor_timestamp?: string | null;
  organization_id: string;
  space_id: string;
  namespace: string;
  resource_id: string;
  kind_id: string;
  project_id: string | null;
  name: string;
  status: PlatformResourceRecord["status"];
  schema_version: number;
  revision: string | number;
  body: unknown;
  metadata: Record<string, unknown>;
  created_at: Date | string;
  created_by: string | null;
  updated_at: Date | string;
  updated_by: string | null;
  archived_at: Date | string | null;
}

interface PlatformResourceKindRow {
  organization_id: string;
  space_id: string;
  namespace: string;
  kind_id: string;
  display_name: string;
  description: string;
  scope: PlatformResourceKindDefinition["scope"];
  lifecycle: PlatformResourceKindDefinition["lifecycle"];
  current_schema_version: number;
  json_schema: Record<string, unknown>;
  metadata: Record<string, unknown>;
  updated_at: Date | string;
}

interface PlatformResourceVersionRow {
  organization_id: string;
  space_id: string;
  namespace: string;
  resource_id: string;
  revision: string | number;
  kind_id: string;
  project_id: string | null;
  name: string;
  status: PlatformResourceRecord["status"];
  schema_version: number;
  body: unknown;
  metadata: Record<string, unknown>;
  change_kind: PlatformResourceVersionRecord["changeKind"];
  changed_at: Date | string;
  changed_by: string | null;
}

interface PlatformResourceRelationRow {
  organization_id: string;
  space_id: string;
  namespace: string;
  relation_id: string;
  relation_kind: string;
  source_resource_id: string;
  target_resource_id: string;
  metadata: Record<string, unknown>;
  created_at: Date | string;
  created_by: string | null;
}

export async function registerPostgresPlatformResourceKind(
  client: pg.PoolClient,
  input: PlatformResourceKindDefinition
): Promise<void> {
  const definition = assertPlatformResourceKindDefinition(input);
  const encodedSchema = serializedPostgresJsonbValue(
    definition.jsonSchema ?? {},
    { valueLabel: "resource kind schema" }
  ).json;
  const encodedMetadata = serializedPostgresJsonbValue(
    definition.metadata ?? {},
    { valueLabel: "resource kind metadata" }
  ).json;
  const tenant = await setPostgresTenantContext(client, definition);
  await client.query(
    `insert into platform_resource_kinds
      (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
       current_schema_version, json_schema, metadata, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, coalesce($12::timestamptz, now()), coalesce($12::timestamptz, now()))
     on conflict (organization_id, space_id, namespace, kind_id)
     do update set display_name = excluded.display_name,
                   description = excluded.description,
                   scope = excluded.scope,
                   lifecycle = excluded.lifecycle,
                   current_schema_version = excluded.current_schema_version,
                   json_schema = excluded.json_schema,
                   metadata = excluded.metadata,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      definition.namespace,
      definition.kindId,
      definition.displayName,
      definition.description ?? "",
      definition.scope,
      definition.lifecycle,
      definition.currentSchemaVersion,
      encodedSchema,
      encodedMetadata,
      definition.updatedAt ?? null
    ]
  );
}

export async function upsertPostgresPlatformResource<T>(
  client: pg.PoolClient,
  input: PostgresPlatformResourceUpsert<T>
): Promise<PlatformResourceRecord<T>> {
  const resource = assertPlatformResourceUpsert(input) as PostgresPlatformResourceUpsert<T>;
  const encodedBody = serializedPostgresJsonbValue(resource.body, { valueLabel: "resource body" }).json;
  const encodedMetadata = serializedPostgresJsonbValue(
    resource.metadata ?? {},
    { valueLabel: "resource metadata" }
  ).json;
  const tenant = await setPostgresTenantContext(client, resource);
  const result = await client.query<PlatformResourceRow>(
    `with saved as (
       insert into platform_resources
        (organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
         schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
       select $1, $2, $3, $4, $5, $6::text, $7, $8, $9, 1, $10::jsonb, $11::jsonb,
              $12::timestamptz, $13, $12::timestamptz, $13,
              case when $8 = 'archived' then $12::timestamptz else null end
       from platform_resource_kinds kinds
       where kinds.organization_id = $1
         and kinds.space_id = $2
         and kinds.namespace = $3
         and kinds.kind_id = $5
         and $9 between 1 and kinds.current_schema_version
         and ((kinds.scope = 'platform' and $6::text is null) or (kinds.scope = 'project' and $6::text is not null))
       on conflict (organization_id, space_id, namespace, resource_id)
       do update set kind_id = excluded.kind_id,
                     project_id = excluded.project_id,
                     name = excluded.name,
                     status = excluded.status,
                     schema_version = excluded.schema_version,
                     revision = platform_resources.revision + 1,
                     body = excluded.body,
                     metadata = excluded.metadata,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     archived_at = case when excluded.status = 'archived' then excluded.updated_at else null end
       where $15::timestamptz is null or platform_resources.updated_at = $15::timestamptz
       returning *
     ), versioned as (
       insert into platform_resource_versions
        (organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
         schema_version, body, metadata, change_kind, changed_at, changed_by, foundry_config_draft_body_digest)
       select saved.organization_id, saved.space_id, saved.namespace, saved.resource_id, saved.revision,
              saved.kind_id, saved.project_id, saved.name, saved.status, saved.schema_version,
              case when shared.payload_digest is null then saved.body else '{}'::jsonb end, saved.metadata,
              case when revision = 1 then 'created' else $14 end,
              saved.updated_at, saved.updated_by, shared.payload_digest
       from saved
       left join lateral (
         select receipt.payload_digest
         from platform_transaction_idempotency receipt
         join platform_transaction_payload_records blob using (organization_id, space_id, namespace, payload_digest)
         where (receipt.organization_id, receipt.space_id, receipt.namespace) =
               (saved.organization_id, saved.space_id, saved.namespace)
           and receipt.area = 'foundry-config' and receipt.stream = 'foundry-config'
           and receipt.transaction_id = $16::text
           and receipt.transaction_type in ('APPEND', 'UPDATE')
           and receipt.requested_created_at = saved.updated_at
           and saved.kind_id = 'platform.foundry-config.draft'
           and receipt.subject_id = saved.body ->> 'draftId'
           and saved.resource_id = 'foundry-config/draft/' || receipt.subject_id
           and blob.payload ->> 'operationKind' = 'foundry-config.draft.upsert'
           and (blob.payload -> 'draft')::text collate pg_catalog."C" = saved.body::text collate pg_catalog."C"
       ) shared on true
       returning resource_id
     )
     select saved.* from saved join versioned using (resource_id)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      resource.namespace,
      resource.resourceId,
      resource.kindId,
      resource.projectId ?? null,
      resource.name,
      resource.status ?? "active",
      resource.schemaVersion,
      encodedBody,
      encodedMetadata,
      resource.changedAt,
      resource.changedBy ?? null,
      resource.changeKind ?? "updated",
      resource.expectedUpdatedAt ?? null,
      resource.foundryConfigDraftTransactionId ?? null
    ]
  );
  const row = result.rows[0];
  if (!row && resource.expectedUpdatedAt) {
    throw new PlatformPersistenceConflictError(`platform resource ${resource.resourceId} changed before atomic write`);
  }
  if (!row) throw new Error(`platform resource ${resource.resourceId} was not returned after upsert`);
  return platformResourceFromRow<T>(row);
}

export async function upsertPostgresPlatformResources<T>(
  client: pg.PoolClient,
  inputs: Iterable<PlatformResourceUpsert<T>>
): Promise<void> {
  for (const group of platformResourceTenantGroups(inputs)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (resource) => {
      const tenant = platformTenantScope(resource);
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: resource.namespace,
        resource_id: resource.resourceId,
        kind_id: resource.kindId,
        project_id: resource.projectId ?? null,
        name: resource.name,
        status: resource.status ?? "active",
        schema_version: resource.schemaVersion,
        body: resource.body,
        metadata: resource.metadata ?? {},
        changed_at: resource.changedAt,
        changed_by: resource.changedBy ?? null,
        change_kind: resource.changeKind ?? "updated"
      };
    }, { rowLabel: (row) => row.resource_id })) {
      const result = await client.query(
        `with input_rows as (
           select rows.*
           from jsonb_to_recordset($1::jsonb) as rows(
             organization_id text,
             space_id text,
             namespace text,
             resource_id text,
             kind_id text,
             project_id text,
             name text,
             status text,
             schema_version integer,
             body jsonb,
             metadata jsonb,
             changed_at text,
             changed_by text,
             change_kind text
           )
         ), saved as (
           insert into platform_resources
            (organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
             schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
           select rows.organization_id, rows.space_id, rows.namespace, rows.resource_id, rows.kind_id,
                  rows.project_id, rows.name, rows.status, rows.schema_version, 1, rows.body, rows.metadata,
                  rows.changed_at::timestamptz, rows.changed_by, rows.changed_at::timestamptz, rows.changed_by,
                  case when rows.status = 'archived' then rows.changed_at::timestamptz else null end
           from input_rows rows
           join platform_resource_kinds kinds
             on kinds.organization_id = rows.organization_id
            and kinds.space_id = rows.space_id
            and kinds.namespace = rows.namespace
            and kinds.kind_id = rows.kind_id
            and rows.schema_version between 1 and kinds.current_schema_version
            and ((kinds.scope = 'platform' and rows.project_id is null)
              or (kinds.scope = 'project' and rows.project_id is not null))
           on conflict (organization_id, space_id, namespace, resource_id)
           do update set kind_id = excluded.kind_id,
                         project_id = excluded.project_id,
                         name = excluded.name,
                         status = excluded.status,
                         schema_version = excluded.schema_version,
                         revision = platform_resources.revision + 1,
                         body = excluded.body,
                         metadata = excluded.metadata,
                         updated_at = excluded.updated_at,
                         updated_by = excluded.updated_by,
                         archived_at = case when excluded.status = 'archived' then excluded.updated_at else null end
           returning *
         )
         insert into platform_resource_versions
          (organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
           schema_version, body, metadata, change_kind, changed_at, changed_by)
         select saved.organization_id, saved.space_id, saved.namespace, saved.resource_id, saved.revision,
                saved.kind_id, saved.project_id, saved.name, saved.status, saved.schema_version, saved.body,
                saved.metadata, case when saved.revision = 1 then 'created' else rows.change_kind end,
                saved.updated_at, saved.updated_by
         from saved
         join input_rows rows
           on rows.organization_id = saved.organization_id
          and rows.space_id = saved.space_id
          and rows.namespace = saved.namespace
          and rows.resource_id = saved.resource_id`,
        [batch.json]
      );
      if (result.rowCount !== batch.rowCount) {
        throw new Error(`platform resource bulk upsert saved ${result.rowCount ?? 0} of ${batch.rowCount} resources`);
      }
    }
  }
}

function platformResourceTenantGroups<T>(
  inputs: Iterable<PlatformResourceUpsert<T>>
): PlatformResourceUpsert<T>[][] {
  const groups = new Map<string, PlatformResourceUpsert<T>[]>();
  for (const input of inputs) {
    const resource = assertPlatformResourceUpsert(input);
    const tenant = platformTenantScope(resource);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(resource);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export async function upsertPostgresPlatformResourceRelation(
  client: pg.PoolClient,
  input: PlatformResourceRelationUpsert
): Promise<PlatformResourceRelationRecord> {
  const relation = assertPlatformResourceRelationUpsert(input);
  const encodedMetadata = serializedPostgresJsonbValue(
    relation.metadata ?? {},
    { valueLabel: "resource relation metadata" }
  ).json;
  const tenant = await setPostgresTenantContext(client, relation);
  const result = await client.query<PlatformResourceRelationRow>(
    `insert into platform_resource_relations
      (organization_id, space_id, namespace, relation_id, relation_kind, source_resource_id,
       target_resource_id, metadata, created_at, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz, $10)
     on conflict (organization_id, space_id, namespace, relation_id)
     do update set relation_kind = excluded.relation_kind,
                   source_resource_id = excluded.source_resource_id,
                   target_resource_id = excluded.target_resource_id,
                   metadata = excluded.metadata
     returning *`,
    [
      tenant.organizationId,
      tenant.spaceId,
      relation.namespace,
      relation.relationId,
      relation.relationKind,
      relation.sourceResourceId,
      relation.targetResourceId,
      encodedMetadata,
      relation.createdAt,
      relation.createdBy ?? null
    ]
  );
  const row = result.rows[0];
  if (!row) throw new Error(`platform resource relation ${relation.relationId} was not returned after upsert`);
  return platformResourceRelationFromRow(row);
}

export async function upsertPostgresPlatformResourceRelations(
  client: pg.PoolClient,
  inputs: Iterable<PlatformResourceRelationUpsert>
): Promise<void> {
  for (const group of platformResourceRelationTenantGroups(inputs)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (relation) => {
      const tenant = platformTenantScope(relation);
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: relation.namespace,
        relation_id: relation.relationId,
        relation_kind: relation.relationKind,
        source_resource_id: relation.sourceResourceId,
        target_resource_id: relation.targetResourceId,
        metadata: relation.metadata ?? {},
        created_at: relation.createdAt,
        created_by: relation.createdBy ?? null
      };
    }, { rowLabel: (row) => row.relation_id })) {
      const result = await client.query(
        `insert into platform_resource_relations
          (organization_id, space_id, namespace, relation_id, relation_kind, source_resource_id,
           target_resource_id, metadata, created_at, created_by)
         select rows.organization_id, rows.space_id, rows.namespace, rows.relation_id, rows.relation_kind,
                rows.source_resource_id, rows.target_resource_id, rows.metadata, rows.created_at::timestamptz,
                rows.created_by
         from jsonb_to_recordset($1::jsonb) as rows(
           organization_id text,
           space_id text,
           namespace text,
           relation_id text,
           relation_kind text,
           source_resource_id text,
           target_resource_id text,
           metadata jsonb,
           created_at text,
           created_by text
         )
         on conflict (organization_id, space_id, namespace, relation_id)
         do update set relation_kind = excluded.relation_kind,
                       source_resource_id = excluded.source_resource_id,
                       target_resource_id = excluded.target_resource_id,
                       metadata = excluded.metadata`,
        [batch.json]
      );
      if (result.rowCount !== batch.rowCount) {
        throw new Error(`platform resource relation batch persisted ${result.rowCount ?? 0} of ${batch.rowCount} rows`);
      }
    }
  }
}

function platformResourceRelationTenantGroups(
  inputs: Iterable<PlatformResourceRelationUpsert>
): PlatformResourceRelationUpsert[][] {
  const groups = new Map<string, PlatformResourceRelationUpsert[]>();
  for (const input of inputs) {
    const relation = assertPlatformResourceRelationUpsert(input);
    const tenant = platformTenantScope(relation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(relation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformResourceKernelPersistence implements PlatformResourceKernelPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async registerKind(definition: PlatformResourceKindDefinition): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await registerPostgresPlatformResourceKind(client, definition);
    } catch (error) {
      operationFailed = true;
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getKind(
    namespace: string,
    kindId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformResourceKindDefinition | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformResourceKindRow>(
      this.pool,
      tenant,
      `select * from platform_resource_kinds
       where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, kindId]
    );
    const row = result.rows[0];
    return row ? {
      organizationId: row.organization_id,
      spaceId: row.space_id,
      namespace: row.namespace,
      kindId: row.kind_id,
      displayName: row.display_name,
      description: row.description,
      scope: row.scope,
      lifecycle: row.lifecycle,
      currentSchemaVersion: row.current_schema_version,
      jsonSchema: row.json_schema,
      metadata: row.metadata,
      updatedAt: isoString(row.updated_at)
    } : null;
  }

  async upsertResource<T>(resource: PlatformResourceUpsert<T>): Promise<PlatformResourceRecord<T>> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const saved = await upsertPostgresPlatformResource(client, resource);
      await client.query("commit");
      return saved;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async upsertResources<T>(resources: PlatformResourceUpsert<T>[]): Promise<void> {
    if (!resources.length) return;
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResources(client, resources);
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getResource<T>(
    namespace: string,
    resourceId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformResourceRecord<T> | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformResourceRow>(
      this.pool,
      tenant,
      `select * from platform_resources
       where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, resourceId]
    );
    return result.rows[0] ? platformResourceFromRow<T>(result.rows[0]) : null;
  }

  async listResources<T>(options: PlatformResourceListOptions): Promise<PlatformResourcePage<T>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, options.namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.kindId) {
      params.push(options.kindId);
      where.push(`kind_id = $${params.length}`);
    }
    if (options.projectId) {
      params.push(options.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.bodyContains && Object.keys(options.bodyContains).length > 0) {
      params.push(serializedPostgresJsonbValue(options.bodyContains, { valueLabel: "resource body filter" }).json);
      where.push(`body @> $${params.length}::jsonb`);
    }
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.resourceId);
      const updatedAtParam = params.length - 1;
      const resourceIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and resource_id > $${resourceIdParam})
      )`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<PlatformResourceRow>(
      this.pool,
      tenant,
      `select *, ${preciseCursorTimestampSql("updated_at")} from platform_resources
       where ${where.join(" and ")}
       order by updated_at desc, resource_id asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      resources: rows.map((row) => platformResourceFromRow<T>(row)),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? isoString(last.updated_at), resourceId: last.resource_id } } : {})
    };
  }

  async getResourceVersion<T>(
    namespace: string,
    resourceId: string,
    revision: number,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformResourceVersionRecord<T> | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformResourceVersionRow>(
      this.pool,
      tenant,
      `select * from platform_resource_version_records
       where organization_id = $1 and space_id = $2 and namespace = $3
         and resource_id = $4 and revision = $5
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, resourceId, revision]
    );
    return result.rows[0] ? platformResourceVersionFromRow<T>(result.rows[0]) : null;
  }

  async listResourceVersions<T>(
    namespace: string,
    resourceId: string,
    options: PlatformResourceVersionListOptions = {}
  ): Promise<PlatformResourceVersionPage<T>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, resourceId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "resource_id = $4"
    ];
    if (options.cursor) {
      params.push(options.cursor.revision);
      where.push(`revision < $${params.length}`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<PlatformResourceVersionRow>(
      this.pool,
      tenant,
      `select * from platform_resource_version_records
       where ${where.join(" and ")}
       order by revision desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      versions: rows.map((row) => platformResourceVersionFromRow<T>(row)),
      ...(last ? { nextCursor: { revision: Number(last.revision) } } : {})
    };
  }

  async upsertRelation(relation: PlatformResourceRelationUpsert): Promise<PlatformResourceRelationRecord> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const saved = await upsertPostgresPlatformResourceRelation(client, relation);
      await client.query("commit");
      return saved;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async deleteRelation(
    namespace: string,
    relationId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<boolean> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `delete from platform_resource_relations
       where organization_id = $1 and space_id = $2 and namespace = $3 and relation_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, relationId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listRelations(options: PlatformResourceRelationListOptions): Promise<PlatformResourceRelationPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    const endpointColumn = options.direction === "outgoing" ? "source_resource_id" : "target_resource_id";
    const otherColumn = options.direction === "outgoing" ? "target_resource_id" : "source_resource_id";
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, options.namespace, options.resourceId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      `${endpointColumn} = $4`
    ];
    if (options.relationKind) {
      params.push(options.relationKind);
      where.push(`relation_kind = $${params.length}`);
    }
    if (options.cursor) {
      params.push(options.cursor.relationKind, options.cursor.otherResourceId);
      const kindParam = params.length - 1;
      const otherParam = params.length;
      where.push(`(relation_kind, ${otherColumn}) > ($${kindParam}, $${otherParam})`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<PlatformResourceRelationRow>(
      this.pool,
      tenant,
      `select * from platform_resource_relations
       where ${where.join(" and ")}
       order by relation_kind asc, ${otherColumn} asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      relations: rows.map(platformResourceRelationFromRow),
      ...(last ? {
        nextCursor: {
          relationKind: last.relation_kind,
          otherResourceId: options.direction === "outgoing" ? last.target_resource_id : last.source_resource_id
        }
      } : {})
    };
  }
}

function platformResourceFromRow<T>(row: PlatformResourceRow): PlatformResourceRecord<T> {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    resourceId: row.resource_id,
    kindId: row.kind_id,
    ...(row.project_id ? { projectId: row.project_id } : {}),
    name: row.name,
    status: row.status,
    schemaVersion: Number(row.schema_version),
    revision: Number(row.revision),
    body: row.body as T,
    metadata: row.metadata ?? {},
    createdAt: isoString(row.created_at),
    ...(row.created_by ? { createdBy: row.created_by } : {}),
    updatedAt: isoString(row.updated_at),
    ...(row.updated_by ? { updatedBy: row.updated_by } : {}),
    ...(row.archived_at ? { archivedAt: isoString(row.archived_at) } : {})
  };
}

function platformResourceVersionFromRow<T>(row: PlatformResourceVersionRow): PlatformResourceVersionRecord<T> {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    resourceId: row.resource_id,
    revision: Number(row.revision),
    kindId: row.kind_id,
    ...(row.project_id ? { projectId: row.project_id } : {}),
    name: row.name,
    status: row.status,
    schemaVersion: Number(row.schema_version),
    body: row.body as T,
    metadata: row.metadata ?? {},
    changeKind: row.change_kind,
    changedAt: isoString(row.changed_at),
    ...(row.changed_by ? { changedBy: row.changed_by } : {})
  };
}

function platformResourceRelationFromRow(row: PlatformResourceRelationRow): PlatformResourceRelationRecord {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    relationId: row.relation_id,
    relationKind: row.relation_kind,
    sourceResourceId: row.source_resource_id,
    targetResourceId: row.target_resource_id,
    metadata: row.metadata ?? {},
    createdAt: isoString(row.created_at),
    ...(row.created_by ? { createdBy: row.created_by } : {})
  };
}

function isoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
