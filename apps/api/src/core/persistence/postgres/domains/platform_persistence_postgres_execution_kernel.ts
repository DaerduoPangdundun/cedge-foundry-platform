import pg from "pg";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  assertPlatformExecutionKindDefinition,
  assertPlatformExecutionUpsert,
  assertPlatformExecutionExpectedRevision,
  type PlatformExecutionAttemptRecord,
  type PlatformExecutionKernelPersistence,
  type PlatformExecutionKindDefinition,
  type PlatformExecutionListOptions,
  type PlatformExecutionPage,
  type PlatformExecutionRecord,
  type PlatformExecutionReadPair,
  type PlatformExecutionUpsert
} from "../../../../platform/executions/platform_execution_kernel.js";
import { boundedLimit, preciseCursorTimestampSql, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  encodedPostgresJsonbPayload,
  type EncodedPostgresJsonbPayload
} from "../platform_persistence_postgres_content_addressed_jsonb.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

interface PlatformExecutionRow {
  cursor_timestamp?: string | null;
  organization_id: string;
  space_id: string;
  namespace: string;
  execution_id: string;
  kind_id: string;
  parent_execution_id: string | null;
  project_id: string | null;
  resource_id: string | null;
  correlation_id: string | null;
  status: string;
  current_attempt: number;
  max_attempts: number;
  priority: number;
  queued_at: Date | string;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  body: unknown;
  metadata: Record<string, unknown>;
  revision: string | number;
  created_at: Date | string;
  created_by: string | null;
  updated_at: Date | string;
  updated_by: string | null;
}

interface PlatformExecutionKindRow {
  organization_id: string;
  space_id: string;
  namespace: string;
  kind_id: string;
  display_name: string;
  description: string;
  scope: PlatformExecutionKindDefinition["scope"];
  lifecycle: PlatformExecutionKindDefinition["lifecycle"];
  allowed_statuses: string[];
  terminal_statuses: string[];
  default_max_attempts: number;
  json_schema: Record<string, unknown>;
  metadata: Record<string, unknown>;
  updated_at: Date | string;
}

interface PlatformExecutionAttemptRow {
  organization_id: string;
  space_id: string;
  namespace: string;
  execution_id: string;
  attempt: number;
  kind_id: string;
  status: string;
  started_at: Date | string;
  finished_at: Date | string | null;
  body: unknown;
  metadata: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
  updated_by: string | null;
}

type EncodedExecutionPayloads = {
  body: EncodedPostgresJsonbPayload;
  attemptBody: EncodedPostgresJsonbPayload;
};

function encodedExecutionPayloads<T>(execution: PlatformExecutionUpsert<T>): EncodedExecutionPayloads {
  const body = encodedPostgresJsonbPayload(execution.body, "execution body");
  const attemptBody = execution.attemptBody === undefined
    ? body
    : encodedPostgresJsonbPayload(execution.attemptBody, "execution attempt body");
  return { body, attemptBody };
}

async function ensurePostgresExecutionPayloads(
  client: pg.PoolClient,
  tenant: ReturnType<typeof platformTenantScope>,
  namespace: string,
  payloads: EncodedExecutionPayloads
): Promise<void> {
  const unique = new Map<string, EncodedPostgresJsonbPayload>();
  for (const payload of [payloads.body, payloads.attemptBody]) unique.set(payload.digest, payload);
  for (const payload of unique.values()) {
    await client.query(
      `insert into platform_execution_payload_blobs
        (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
       values ($1, $2, $3, $4, $5::jsonb, $6)
       on conflict (organization_id, space_id, namespace, payload_digest) do nothing`,
      [tenant.organizationId, tenant.spaceId, namespace, payload.digest, payload.json, payload.logicalBytes]
    );
  }
}

async function ensurePostgresExecutionPayloadBatch(client: pg.PoolClient, batchJson: string): Promise<void> {
  await client.query(
    `with input_rows as (
       select rows.*
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text, space_id text, namespace text,
         body jsonb, body_digest text, body_logical_bytes bigint,
         attempt_body jsonb, attempt_body_digest text, attempt_body_logical_bytes bigint
       )
     ), payload_rows as (
       select organization_id, space_id, namespace, body_digest as payload_digest,
              body as payload, body_logical_bytes as logical_bytes
       from input_rows
       union all
       select organization_id, space_id, namespace, attempt_body_digest,
              coalesce(attempt_body, body), attempt_body_logical_bytes
       from input_rows
     ), unique_payloads as (
       select distinct on (organization_id, space_id, namespace, payload_digest)
              organization_id, space_id, namespace, payload_digest, payload, logical_bytes
       from payload_rows
       order by organization_id, space_id, namespace, payload_digest
     )
     insert into platform_execution_payload_blobs
       (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
     select organization_id, space_id, namespace, payload_digest, payload, logical_bytes
     from unique_payloads
     on conflict (organization_id, space_id, namespace, payload_digest) do nothing`,
    [batchJson]
  );
}

export async function registerPostgresPlatformExecutionKind(
  client: pg.PoolClient,
  input: PlatformExecutionKindDefinition
): Promise<void> {
  const definition = assertPlatformExecutionKindDefinition(input);
  const encodedSchema = serializedPostgresJsonbValue(
    definition.jsonSchema ?? {},
    { valueLabel: "execution kind schema" }
  ).json;
  const encodedMetadata = serializedPostgresJsonbValue(
    definition.metadata ?? {},
    { valueLabel: "execution kind metadata" }
  ).json;
  const tenant = await setPostgresTenantContext(client, definition);
  // Workers re-register their definitions while polling. Preserve the change time
  // for identical definitions unless the caller explicitly supplies a new time.
  await client.query(
    `insert into platform_execution_kinds
      (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
       allowed_statuses, terminal_statuses, default_max_attempts, json_schema, metadata, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::text[], $11, $12::jsonb, $13::jsonb,
             coalesce($14::timestamptz, now()), coalesce($14::timestamptz, now()))
     on conflict (organization_id, space_id, namespace, kind_id)
     do update set display_name = excluded.display_name,
                   description = excluded.description,
                   scope = excluded.scope,
                   lifecycle = excluded.lifecycle,
                   allowed_statuses = excluded.allowed_statuses,
                   terminal_statuses = excluded.terminal_statuses,
                   default_max_attempts = excluded.default_max_attempts,
                   json_schema = excluded.json_schema,
                   metadata = excluded.metadata,
                   updated_at = excluded.updated_at
     where (platform_execution_kinds.display_name, platform_execution_kinds.description,
            platform_execution_kinds.scope, platform_execution_kinds.lifecycle,
            platform_execution_kinds.allowed_statuses, platform_execution_kinds.terminal_statuses,
            platform_execution_kinds.default_max_attempts, platform_execution_kinds.json_schema,
            platform_execution_kinds.metadata)
       is distinct from
           (excluded.display_name, excluded.description, excluded.scope, excluded.lifecycle,
            excluded.allowed_statuses, excluded.terminal_statuses, excluded.default_max_attempts,
            excluded.json_schema, excluded.metadata)
        or ($14::timestamptz is not null and platform_execution_kinds.updated_at is distinct from excluded.updated_at)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      definition.namespace,
      definition.kindId,
      definition.displayName,
      definition.description ?? "",
      definition.scope,
      definition.lifecycle,
      definition.allowedStatuses,
      definition.terminalStatuses,
      definition.defaultMaxAttempts,
      encodedSchema,
      encodedMetadata,
      definition.updatedAt ?? null
    ]
  );
}

export async function upsertPostgresPlatformExecution<T>(
  client: pg.PoolClient,
  input: PlatformExecutionUpsert<T>
): Promise<PlatformExecutionRecord<T>> {
  const result = await writePostgresPlatformExecution(client, input);
  if (!result) throw new Error(`platform execution ${input.executionId} was rejected by its kind or attempt contract`);
  return result;
}

export async function compareAndSetPostgresPlatformExecution<T>(client: pg.PoolClient, input: PlatformExecutionUpsert<T>, expectedRevision: number | null): Promise<PlatformExecutionRecord<T> | null> {
  assertPlatformExecutionExpectedRevision(expectedRevision);
  return writePostgresPlatformExecution(client, input, { expectedRevision });
}

async function writePostgresPlatformExecution<T>(client: pg.PoolClient, input: PlatformExecutionUpsert<T>, cas?: { expectedRevision: number | null }): Promise<PlatformExecutionRecord<T> | null> {
  const execution = assertPlatformExecutionUpsert(input);
  const tenantScope = platformTenantScope(execution);
  const payloads = encodedExecutionPayloads(execution);
  const params = executionParams(tenantScope, execution, payloads);
  params.push(Boolean(cas), cas?.expectedRevision ?? null);
  await setPostgresTenantContext(client, execution);
  await ensurePostgresExecutionPayloads(client, tenantScope, execution.namespace, payloads);
  const result = await client.query<PlatformExecutionRow>(
    `with kind as (
       select *
       from platform_execution_kinds
       where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $5
         and $8 = any(allowed_statuses)
         and ((scope = 'platform' and $7::text is null)
           or (scope = 'project' and $7::text is not null)
           or scope = 'mixed')
     ), saved as (
       insert into platform_executions
         (organization_id, space_id, namespace, execution_id, kind_id, parent_execution_id, project_id, resource_id, correlation_id,
         status, current_attempt, max_attempts, priority, queued_at, started_at, finished_at, body, body_digest, metadata,
          revision, created_at, created_by, updated_at, updated_by)
         select $1, $2, $3, $4, $5, $6::text, $7::text, $9::text, $20::text, $8, $10,
               coalesce($11::integer, kind.default_max_attempts), $12, $13::timestamptz, $14::timestamptz,
               $15::timestamptz, null, $22, $17::jsonb, 1, $14::timestamptz, $19, $18::timestamptz, $19
       from kind
       join platform_execution_payload_blobs body_payload
         on body_payload.organization_id = $1 and body_payload.space_id = $2
        and body_payload.namespace = $3 and body_payload.payload_digest = $22
        and body_payload.payload = $16::jsonb
       join platform_execution_payload_blobs attempt_payload
         on attempt_payload.organization_id = $1 and attempt_payload.space_id = $2
        and attempt_payload.namespace = $3 and attempt_payload.payload_digest = $23
        and attempt_payload.payload = coalesce($21::jsonb, $16::jsonb)
       where coalesce($11::integer, kind.default_max_attempts) >= $10
         and (not $24::boolean or $25::bigint is null or exists (
           select 1 from platform_executions current
           where current.organization_id=$1 and current.space_id=$2 and current.namespace=$3 and current.execution_id=$4
             and current.revision=$25 and current.kind_id=$5 and current.project_id is not distinct from $7::text
         ))
       on conflict (organization_id, space_id, namespace, execution_id)
       do update set kind_id = excluded.kind_id,
                     parent_execution_id = excluded.parent_execution_id,
                      project_id = excluded.project_id,
                      resource_id = excluded.resource_id,
                      correlation_id = excluded.correlation_id,
                     status = excluded.status,
                     current_attempt = excluded.current_attempt,
                     max_attempts = excluded.max_attempts,
                     priority = excluded.priority,
                     queued_at = excluded.queued_at,
                      started_at = excluded.started_at,
                      finished_at = excluded.finished_at,
                      body = excluded.body,
                      body_digest = excluded.body_digest,
                      metadata = excluded.metadata,
                     revision = platform_executions.revision + 1,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by
       where excluded.current_attempt >= platform_executions.current_attempt
         and (not $24::boolean or ($25::bigint is not null and platform_executions.revision=$25
           and platform_executions.kind_id=excluded.kind_id
           and platform_executions.project_id is not distinct from excluded.project_id))
       returning organization_id, space_id, namespace, execution_id, kind_id, parent_execution_id,
                 project_id, resource_id, correlation_id, status, current_attempt, max_attempts,
                 priority, queued_at, started_at, finished_at, revision, created_at, created_by,
                 updated_at, updated_by
     ), claimed as (
       insert into platform_execution_attempt_refs
        (organization_id, space_id, namespace, execution_id, attempt, attempt_started_at)
       select organization_id, space_id, namespace, execution_id, current_attempt, $14::timestamptz
       from saved
       on conflict (organization_id, space_id, namespace, execution_id, attempt) do nothing
       returning organization_id, space_id, namespace, execution_id, attempt, attempt_started_at
     ), routed as (
       select saved.*, coalesce(claimed.attempt_started_at, refs.attempt_started_at) as attempt_started_at
       from saved
       left join claimed
         on claimed.organization_id = saved.organization_id
        and claimed.space_id = saved.space_id
        and claimed.namespace = saved.namespace
        and claimed.execution_id = saved.execution_id
        and claimed.attempt = saved.current_attempt
       left join platform_execution_attempt_refs refs
         on refs.organization_id = saved.organization_id
        and refs.space_id = saved.space_id
        and refs.namespace = saved.namespace
        and refs.execution_id = saved.execution_id
        and refs.attempt = saved.current_attempt
     ), attempted as (
       insert into platform_execution_attempts
         (organization_id, space_id, namespace, execution_id, attempt, kind_id, status, started_at, finished_at,
          body, body_digest, metadata, created_at, updated_at, updated_by)
        select organization_id, space_id, namespace, execution_id, current_attempt, kind_id, status,
               attempt_started_at, finished_at, null, $23, $17::jsonb,
               attempt_started_at, updated_at, updated_by
       from routed
       on conflict (organization_id, space_id, namespace, execution_id, attempt, started_at)
        do update set kind_id = excluded.kind_id,
                      status = excluded.status,
                      finished_at = excluded.finished_at,
                      body = excluded.body,
                      body_digest = excluded.body_digest,
                      metadata = excluded.metadata,
                      updated_at = excluded.updated_at,
                      updated_by = excluded.updated_by
        where not platform_execution_attempt_status_is_terminal(
          platform_execution_attempts.organization_id,
          platform_execution_attempts.space_id,
          platform_execution_attempts.namespace,
          platform_execution_attempts.kind_id,
          platform_execution_attempts.status
        )
        returning execution_id
      )
      select saved.* from saved join routed using (execution_id)`,
    params
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return platformExecutionFromRow<T>({
    ...row,
    body: execution.body,
    metadata: execution.metadata ?? {}
  });
}

export async function upsertPostgresPlatformExecutions<T>(
  client: pg.PoolClient,
  inputs: Iterable<PlatformExecutionUpsert<T>>
): Promise<void> {
  for (const group of platformExecutionTenantGroups(inputs)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, platformExecutionBulkRow, {
      rowLabel: (row) => String(row.execution_id)
    })) {
      await ensurePostgresExecutionPayloadBatch(client, batch.json);
      const result = await client.query<{ saved_count: number }>(
        `with input_rows as (
           select rows.*
           from jsonb_to_recordset($1::jsonb) as rows(
             organization_id text, space_id text, namespace text, execution_id text, kind_id text,
              parent_execution_id text, project_id text, resource_id text, correlation_id text, status text, attempt integer,
             max_attempts integer, priority integer, queued_at text, started_at text, finished_at text,
              body jsonb, body_digest text, body_logical_bytes bigint,
              attempt_body jsonb, attempt_body_digest text, attempt_body_logical_bytes bigint,
              metadata jsonb, changed_at text, changed_by text
            )
          ), valid_rows as (
            select rows.*, coalesce(rows.max_attempts, kinds.default_max_attempts) as resolved_max_attempts
            from input_rows rows
           join platform_execution_kinds kinds
             on kinds.organization_id = rows.organization_id
            and kinds.space_id = rows.space_id
            and kinds.namespace = rows.namespace
            and kinds.kind_id = rows.kind_id
             and rows.status = any(kinds.allowed_statuses)
             and ((kinds.scope = 'platform' and rows.project_id is null)
               or (kinds.scope = 'project' and rows.project_id is not null)
               or kinds.scope = 'mixed')
            join platform_execution_payload_blobs body_payload
              on body_payload.organization_id = rows.organization_id
             and body_payload.space_id = rows.space_id
             and body_payload.namespace = rows.namespace
             and body_payload.payload_digest = rows.body_digest
             and body_payload.payload = rows.body
            join platform_execution_payload_blobs attempt_payload
              on attempt_payload.organization_id = rows.organization_id
             and attempt_payload.space_id = rows.space_id
             and attempt_payload.namespace = rows.namespace
             and attempt_payload.payload_digest = rows.attempt_body_digest
             and attempt_payload.payload = coalesce(rows.attempt_body, rows.body)
            where coalesce(rows.max_attempts, kinds.default_max_attempts) >= rows.attempt
          ), saved as (
            insert into platform_executions
              (organization_id, space_id, namespace, execution_id, kind_id, parent_execution_id, project_id, resource_id, correlation_id,
              status, current_attempt, max_attempts, priority, queued_at, started_at, finished_at, body, body_digest, metadata,
              revision, created_at, created_by, updated_at, updated_by)
           select organization_id, space_id, namespace, execution_id, kind_id, parent_execution_id, project_id,
                   resource_id, correlation_id, status, attempt, resolved_max_attempts, priority, queued_at::timestamptz,
                   started_at::timestamptz, finished_at::timestamptz, null, body_digest, metadata, 1,
                  started_at::timestamptz, changed_by, changed_at::timestamptz, changed_by
           from valid_rows
           on conflict (organization_id, space_id, namespace, execution_id)
           do update set kind_id = excluded.kind_id,
                         parent_execution_id = excluded.parent_execution_id,
                          project_id = excluded.project_id,
                          resource_id = excluded.resource_id,
                          correlation_id = excluded.correlation_id,
                         status = excluded.status,
                         current_attempt = excluded.current_attempt,
                         max_attempts = excluded.max_attempts,
                         priority = excluded.priority,
                         queued_at = excluded.queued_at,
                          started_at = excluded.started_at,
                          finished_at = excluded.finished_at,
                          body = excluded.body,
                          body_digest = excluded.body_digest,
                          metadata = excluded.metadata,
                         revision = platform_executions.revision + 1,
                         updated_at = excluded.updated_at,
                         updated_by = excluded.updated_by
           where excluded.current_attempt >= platform_executions.current_attempt
           returning organization_id, space_id, namespace, execution_id, current_attempt, started_at
         ), claimed as (
           insert into platform_execution_attempt_refs
            (organization_id, space_id, namespace, execution_id, attempt, attempt_started_at)
           select organization_id, space_id, namespace, execution_id, current_attempt, started_at
           from saved
           on conflict (organization_id, space_id, namespace, execution_id, attempt) do nothing
           returning organization_id, space_id, namespace, execution_id, attempt, attempt_started_at
         ), routed as (
           select saved.*, rows.kind_id, rows.status,
                   coalesce(claimed.attempt_started_at, refs.attempt_started_at) as attempt_started_at,
                   rows.finished_at::timestamptz as finished_at, rows.body, rows.attempt_body,
                   rows.attempt_body_digest, rows.metadata,
                  rows.changed_at::timestamptz as updated_at, rows.changed_by as updated_by
           from saved
           join valid_rows rows
             on rows.organization_id = saved.organization_id
            and rows.space_id = saved.space_id
            and rows.namespace = saved.namespace
            and rows.execution_id = saved.execution_id
           left join claimed
             on claimed.organization_id = saved.organization_id
            and claimed.space_id = saved.space_id
            and claimed.namespace = saved.namespace
            and claimed.execution_id = saved.execution_id
            and claimed.attempt = saved.current_attempt
           left join platform_execution_attempt_refs refs
             on refs.organization_id = saved.organization_id
            and refs.space_id = saved.space_id
            and refs.namespace = saved.namespace
            and refs.execution_id = saved.execution_id
            and refs.attempt = saved.current_attempt
         ), attempted as (
            insert into platform_execution_attempts
             (organization_id, space_id, namespace, execution_id, attempt, kind_id, status, started_at, finished_at,
              body, body_digest, metadata, created_at, updated_at, updated_by)
           select organization_id, space_id, namespace, execution_id, current_attempt, kind_id, status,
                   attempt_started_at, finished_at, null, attempt_body_digest, metadata,
                   attempt_started_at, updated_at, updated_by
           from routed
           on conflict (organization_id, space_id, namespace, execution_id, attempt, started_at)
            do update set kind_id = excluded.kind_id,
                           status = excluded.status,
                           finished_at = excluded.finished_at,
                           body = excluded.body,
                           body_digest = excluded.body_digest,
                           metadata = excluded.metadata,
                          updated_at = excluded.updated_at,
                          updated_by = excluded.updated_by
            where not platform_execution_attempt_status_is_terminal(
              platform_execution_attempts.organization_id,
              platform_execution_attempts.space_id,
              platform_execution_attempts.namespace,
              platform_execution_attempts.kind_id,
              platform_execution_attempts.status
            )
            returning execution_id
          )
          select count(*)::int as saved_count from saved`,
        [batch.json]
      );
      if (result.rows[0]?.saved_count !== batch.rowCount) {
        throw new Error(`platform execution bulk upsert saved ${result.rows[0]?.saved_count ?? 0} of ${batch.rowCount} executions`);
      }
    }
  }
}

export class PostgresPlatformExecutionKernelPersistence implements PlatformExecutionKernelPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async registerKind(definition: PlatformExecutionKindDefinition): Promise<void> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await registerPostgresPlatformExecutionKind(client, definition);
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getKind(
    namespace: string,
    kindId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformExecutionKindDefinition | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformExecutionKindRow>(
      this.pool,
      tenant,
      `select * from platform_execution_kinds
       where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, kindId]
    );
    return result.rows[0] ? platformExecutionKindFromRow(result.rows[0]) : null;
  }

  async upsertExecution<T>(execution: PlatformExecutionUpsert<T>): Promise<PlatformExecutionRecord<T>> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const saved = await upsertPostgresPlatformExecution(client, execution);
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

  async compareAndSetExecution<T>(execution: PlatformExecutionUpsert<T>, expectedRevision: number | null): Promise<PlatformExecutionRecord<T> | null> {
    await this.ready();
    assertPlatformExecutionExpectedRevision(expectedRevision);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const saved = await compareAndSetPostgresPlatformExecution(client, execution, expectedRevision);
      // A rejected CAS must not leave unreferenced payload blobs behind.
      await client.query(saved ? "commit" : "rollback");
      return saved;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally { await releasePostgresTenantClient(client, operationFailed); }
  }

  async upsertExecutions<T>(executions: PlatformExecutionUpsert<T>[]): Promise<void> {
    if (!executions.length) return;
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformExecutions(client, executions);
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getExecution<T>(
    namespace: string,
    executionId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformExecutionRecord<T> | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformExecutionRow>(
      this.pool,
      tenant,
      `select * from platform_execution_records
       where organization_id = $1 and space_id = $2 and namespace = $3 and execution_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, executionId]
    );
    return result.rows[0] ? platformExecutionFromRow<T>(result.rows[0]) : null;
  }

  /** Two fresh autocommit reads, one captured tenant, and no callback-owned client. */
  async withExecutionReadPair<T>(namespace: string, firstExecutionId: string, tenantScope: PlatformTenantScope,
    work: (reader: PlatformExecutionReadPair) => Promise<T>): Promise<T> {
    const captured = platformTenantScope({...tenantScope});
    const tenant = {organizationId: captured.organizationId, spaceId: captured.spaceId};
    const boundNamespace = namespace, boundFirstId = firstExecutionId;
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await setPostgresTenantContext(client, tenant);
      let active = true, busy = false, phase = 0, failed = false, failure: unknown;
      const pending = new Set<Promise<unknown>>();
      const fail = (error: unknown) => {if (!failed) {failed = true; failure = error;} return failure;};
      const read = <V>(expected: number, executionId: string): Promise<PlatformExecutionRecord<V> | null> => {
        if (!active) return Promise.reject(new Error("Execution read pair is closed"));
        if (failed) return Promise.reject(failure);
        if (busy || phase !== expected) return Promise.reject(fail(new Error("Execution read pair order is invalid")));
        busy = true;
        const task = (async () => {
          try {
            const result = await client.query<PlatformExecutionRow>(
              `select * from platform_execution_records
       where organization_id = $1 and space_id = $2 and namespace = $3 and execution_id = $4`,
              [tenant.organizationId, tenant.spaceId, boundNamespace, executionId]
            );
            const value = result.rows[0] ? platformExecutionFromRow<V>(result.rows[0]) : null;
            phase++;
            return value;
          } catch (error) {fail(error); throw error;} finally {busy = false;}
        })();
        pending.add(task);
        void task.then(() => pending.delete(task), () => pending.delete(task));
        return task;
      };
      const reader: PlatformExecutionReadPair = Object.freeze({
        readFirst: <V = unknown>() => read<V>(0, boundFirstId),
        readSecond: <V = unknown>(executionId: string) => read<V>(1, executionId)
      });
      try {
        const value = await work(reader);
        if (failed) throw failure;
        if (phase !== 2 || busy) throw fail(new Error("Execution read pair must complete both reads"));
        return value;
      } finally {
        active = false;
        await Promise.allSettled([...pending]);
      }
    } catch (error) {operationFailed = true; throw error;}
    finally {
      // A cleanup failure must not replace the original callback/query/abort reason.
      try {await releasePostgresTenantClient(client, operationFailed);}
      catch (error) {if (!operationFailed) throw error;}
    }
  }

  async listExecutions<T>(options: PlatformExecutionListOptions): Promise<PlatformExecutionPage<T>> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, options.namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    for (const [column, value] of [
      ["kind_id", options.kindId],
      ["project_id", options.projectId],
      ["resource_id", options.resourceId],
      ["correlation_id", options.correlationId],
      ["parent_execution_id", options.parentExecutionId],
      ["status", options.status]
    ] as const) {
      if (!value) continue;
      params.push(value);
      where.push(`${column} = $${params.length}`);
    }
    if (options.statuses !== undefined) {
      params.push(options.statuses);
      where.push(`status = any($${params.length}::text[])`);
    }
    if (options.bodyContains && Object.keys(options.bodyContains).length) {
      params.push(serializedPostgresJsonbValue(options.bodyContains, { valueLabel: "execution body filter" }).json);
      where.push(`body @> $${params.length}::jsonb`);
    }
    if (options.updatedAtOrAfter) {
      params.push(options.updatedAtOrAfter);
      where.push(`updated_at >= $${params.length}::timestamptz`);
    }
    const ascending = options.order === "oldest";
    const direction = ascending ? "asc" : "desc";
    const cursorComparison = ascending ? ">" : "<";
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.executionId);
      where.push(`(updated_at ${cursorComparison} $${params.length - 1}::timestamptz
        or (updated_at = $${params.length - 1}::timestamptz and execution_id ${cursorComparison} $${params.length}))`);
    }
    params.push(limit + 1);
    const result = await queryPostgresTenant<PlatformExecutionRow>(
      this.pool,
      tenant,
      `select *, ${preciseCursorTimestampSql("updated_at")} from platform_execution_records
       where ${where.join(" and ")}
       order by updated_at ${direction}, execution_id ${direction}
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      executions: rows.map(platformExecutionFromRow<T>),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), executionId: last.execution_id } } : {})
    };
  }

  async getAttempt<T>(
    namespace: string,
    executionId: string,
    attempt: number,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformExecutionAttemptRecord<T> | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<PlatformExecutionAttemptRow>(
      this.pool,
      tenant,
      `select attempts.*
       from platform_execution_attempt_refs refs
       join platform_execution_attempt_records attempts
         on attempts.organization_id = refs.organization_id
        and attempts.space_id = refs.space_id
        and attempts.namespace = refs.namespace
        and attempts.execution_id = refs.execution_id
        and attempts.attempt = refs.attempt
        and attempts.started_at = refs.attempt_started_at
       where refs.organization_id = $1 and refs.space_id = $2 and refs.namespace = $3
         and refs.execution_id = $4 and refs.attempt = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, executionId, attempt]
    );
    return result.rows[0] ? platformExecutionAttemptFromRow<T>(result.rows[0]) : null;
  }
}

function executionParams<T>(
  tenant: ReturnType<typeof platformTenantScope>,
  execution: PlatformExecutionUpsert<T>,
  payloads: EncodedExecutionPayloads
): unknown[] {
  return [
    tenant.organizationId,
    tenant.spaceId,
    execution.namespace,
    execution.executionId,
    execution.kindId,
    execution.parentExecutionId ?? null,
    execution.projectId ?? null,
    execution.status,
    execution.resourceId ?? null,
    execution.attempt,
    execution.maxAttempts ?? null,
    execution.priority ?? 0,
    execution.queuedAt,
    execution.startedAt,
    execution.finishedAt ?? null,
    payloads.body.json,
    serializedPostgresJsonbValue(execution.metadata ?? {}, { valueLabel: "execution metadata" }).json,
    execution.changedAt,
    execution.changedBy ?? null,
    execution.correlationId ?? null,
    execution.attemptBody === undefined
      ? null
      : payloads.attemptBody.json,
    payloads.body.digest,
    payloads.attemptBody.digest
  ];
}

function platformExecutionBulkRow<T>(execution: PlatformExecutionUpsert<T>): Record<string, unknown> {
  const tenant = platformTenantScope(execution);
  const payloads = encodedExecutionPayloads(execution);
  return {
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: execution.namespace,
    execution_id: execution.executionId,
    kind_id: execution.kindId,
    parent_execution_id: execution.parentExecutionId ?? null,
    project_id: execution.projectId ?? null,
    resource_id: execution.resourceId ?? null,
    correlation_id: execution.correlationId ?? null,
    status: execution.status,
    attempt: execution.attempt,
    max_attempts: execution.maxAttempts ?? null,
    priority: execution.priority ?? 0,
    queued_at: execution.queuedAt,
    started_at: execution.startedAt,
    finished_at: execution.finishedAt ?? null,
    body: execution.body,
    body_digest: payloads.body.digest,
    body_logical_bytes: payloads.body.logicalBytes,
    attempt_body: execution.attemptBody ?? null,
    attempt_body_digest: payloads.attemptBody.digest,
    attempt_body_logical_bytes: payloads.attemptBody.logicalBytes,
    metadata: execution.metadata ?? {},
    changed_at: execution.changedAt,
    changed_by: execution.changedBy ?? null
  };
}

function platformExecutionTenantGroups<T>(
  inputs: Iterable<PlatformExecutionUpsert<T>>
): PlatformExecutionUpsert<T>[][] {
  const groups = new Map<string, PlatformExecutionUpsert<T>[]>();
  for (const input of inputs) {
    const execution = assertPlatformExecutionUpsert(input);
    const tenant = platformTenantScope(execution);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(execution);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function platformExecutionFromRow<T>(row: PlatformExecutionRow): PlatformExecutionRecord<T> {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    executionId: row.execution_id,
    kindId: row.kind_id,
    ...(row.parent_execution_id ? { parentExecutionId: row.parent_execution_id } : {}),
    ...(row.project_id ? { projectId: row.project_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    ...(row.correlation_id ? { correlationId: row.correlation_id } : {}),
    status: row.status,
    currentAttempt: Number(row.current_attempt),
    maxAttempts: Number(row.max_attempts),
    priority: Number(row.priority),
    queuedAt: iso(row.queued_at),
    ...(row.started_at ? { startedAt: iso(row.started_at) } : {}),
    ...(row.finished_at ? { finishedAt: iso(row.finished_at) } : {}),
    body: row.body as T,
    metadata: row.metadata ?? {},
    revision: Number(row.revision),
    createdAt: iso(row.created_at),
    ...(row.created_by ? { createdBy: row.created_by } : {}),
    updatedAt: iso(row.updated_at),
    ...(row.updated_by ? { updatedBy: row.updated_by } : {})
  };
}

function platformExecutionAttemptFromRow<T>(row: PlatformExecutionAttemptRow): PlatformExecutionAttemptRecord<T> {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    executionId: row.execution_id,
    attempt: Number(row.attempt),
    kindId: row.kind_id,
    status: row.status,
    startedAt: iso(row.started_at),
    ...(row.finished_at ? { finishedAt: iso(row.finished_at) } : {}),
    body: row.body as T,
    metadata: row.metadata ?? {},
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.updated_by ? { updatedBy: row.updated_by } : {})
  };
}

function platformExecutionKindFromRow(row: PlatformExecutionKindRow): PlatformExecutionKindDefinition {
  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    kindId: row.kind_id,
    displayName: row.display_name,
    description: row.description,
    scope: row.scope,
    lifecycle: row.lifecycle,
    allowedStatuses: row.allowed_statuses,
    terminalStatuses: row.terminal_statuses,
    defaultMaxAttempts: Number(row.default_max_attempts),
    jsonSchema: row.json_schema ?? {},
    metadata: row.metadata ?? {},
    updatedAt: iso(row.updated_at)
  };
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
