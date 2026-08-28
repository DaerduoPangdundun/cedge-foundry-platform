import pg from "pg";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelRowEventFromDataConnectionMirror
} from "#shared/platform-dataset-kernel";
import type {
  DataConnectionMirrorGenerationAbortInput,
  DataConnectionMirrorGenerationBeginInput,
  DataConnectionMirrorGenerationBeginResult,
  DataConnectionMirrorGenerationPersistence,
  DataConnectionMirrorGenerationSealInput,
  DataConnectionMirrorGenerationStageDeletesInput,
  DataConnectionMirrorGenerationStageDeletesResult,
  DataConnectionMirrorGenerationStageRowsInput,
  DataConnectionMirrorGenerationStageRowsResult,
  DataConnectionMirrorGenerationSummary
} from "../../platform_persistence_extensions.js";
import {
  boundedLimit,
  iso,
  writeBatchTransactionGuardStatements
} from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import { upsertPostgresRecords } from "../platform_persistence_postgres_core_store.js";
import { platformDatasetKernelStreamingProjectionRowEventWriteOperation } from "../../platform_dataset_kernel_projection_primitive_writer.js";
import {
  canonicalMirrorGenerationDigest as canonicalDigest,
  mirrorGenerationConflict as conflict,
  type SealableMirrorGeneration
} from "./platform_persistence_postgres_data_connection_mirror_generation_support.js";

const MAX_STAGE_ROWS = 1_000;
const MAX_STAGE_ENCODED_BYTES = 24 * 1024 * 1024;

export class PostgresDataConnectionMirrorGenerationPersistence
  implements DataConnectionMirrorGenerationPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async begin(input: DataConnectionMirrorGenerationBeginInput): Promise<DataConnectionMirrorGenerationBeginResult> {
    assertGenerationBegin(input);
    return this.transaction(input, async (client, tenant) => {
      await lockMirror(client, tenant, input.namespace, input.mirrorId);
      const head = await client.query<{ active_generation_id: string }>(
        `select active_generation_id
           from platform_data_connection_mirror_heads
          where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId]
      );
      const baseGenerationId = head.rows[0]?.active_generation_id;
      const accepted = await client.query<{ base_generation_id: string | null }>(
        `insert into platform_data_connection_mirror_generations
           (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
            base_generation_id, target_dataset_id, target_object_type_id, mode, status,
            expected_row_count, artifact_sha256, artifact_size_bytes, created_at, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'snapshot', 'staging',
                 $10, $11, $12, $13::timestamptz, $14::timestamptz)
         on conflict (organization_id, space_id, namespace, mirror_id, generation_id)
         do update set generation_id = excluded.generation_id
           where platform_data_connection_mirror_generations.run_id = excluded.run_id
             and platform_data_connection_mirror_generations.base_generation_id is not distinct from excluded.base_generation_id
             and platform_data_connection_mirror_generations.target_dataset_id = excluded.target_dataset_id
             and platform_data_connection_mirror_generations.target_object_type_id is not distinct from excluded.target_object_type_id
             and platform_data_connection_mirror_generations.expected_row_count = excluded.expected_row_count
             and platform_data_connection_mirror_generations.artifact_sha256 is not distinct from excluded.artifact_sha256
             and platform_data_connection_mirror_generations.artifact_size_bytes is not distinct from excluded.artifact_size_bytes
             and platform_data_connection_mirror_generations.created_at = excluded.created_at
             and platform_data_connection_mirror_generations.expires_at = excluded.expires_at
             and platform_data_connection_mirror_generations.status = 'staging'
         returning base_generation_id`,
        [
          tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
          input.generationId, input.runId, baseGenerationId ?? null, input.targetDatasetId,
          input.targetObjectTypeId ?? null, input.expectedRowCount, input.artifactSha256 ?? null,
          input.artifactSizeBytes ?? null, input.createdAt, input.expiresAt
        ]
      );
      if (!accepted.rows[0]) throw conflict(`Mirror generation ${input.generationId} conflicts with an existing manifest`);
      return {
        generationId: input.generationId,
        ...(accepted.rows[0].base_generation_id
          ? { baseGenerationId: accepted.rows[0].base_generation_id }
          : {})
      };
    });
  }

  async stageRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<DataConnectionMirrorGenerationStageRowsResult> {
    assertStageEvents(input);
    if (!input.events.length) {
      return { acceptedRows: 0, insertedRows: 0, updatedRows: 0, unchangedRows: 0, publishEvents: [] };
    }
    return this.transaction(input, async (client, tenant) => {
      const manifest = await lockStagingGeneration(client, tenant, input);
      for (const event of input.events) {
        if (event.runId !== manifest.run_id) {
          throw new Error(`Mirror event ${event.eventId} has the wrong generation run identity`);
        }
        if ((event.targetDatasetId ?? event.mirrorId) !== manifest.target_dataset_id) {
          throw new Error(`Mirror event ${event.eventId} has the wrong generation dataset identity`);
        }
        if ((event.targetObjectTypeId ?? null) !== (manifest.target_object_type_id ?? null)) {
          throw new Error(`Mirror event ${event.eventId} has the wrong generation object type identity`);
        }
      }
      const rows = uniqueEvents(input.events).map((event) => ({
        event_id: event.eventId,
        row_id: event.rowId,
        project_id: event.projectId ?? null,
        resource_id: event.resourceId ?? null,
        resource_type: event.resourceType ?? null,
        source_id: event.sourceId,
        source_instance_id: event.sourceInstanceId ?? null,
        source_primary_key: event.sourcePrimaryKey,
        target_dataset_id: event.targetDatasetId ?? event.mirrorId,
        target_object_type_id: event.targetObjectTypeId ?? null,
        schema_version: event.schemaVersion ?? null,
        schema_digest: event.schemaDigest ?? null,
        content_digest: event.contentDigest,
        row_payload: event.payload,
        search_text: event.searchText ?? null,
        security: event.security ?? null,
        diagnostics: event.diagnostics,
        provenance: event.provenance,
        committed_at: event.committedAt,
        row_digest: canonicalDigest(event),
        event_digest: canonicalDigest(event),
        event_payload: event
      }));
      const encodedRows = serializedPostgresJsonbValue(rows, {
        maxBytes: MAX_STAGE_ENCODED_BYTES,
        valueLabel: "mirror generation row stage"
      }).json;
      const result = await client.query<{
        event_payload: DataConnectionMirroredDatasetRowEventRecord;
        classification: "inserted" | "updated" | "unchanged";
      }>(
        `with incoming as materialized (
           select *
             from jsonb_to_recordset($6::jsonb) as rows(
               event_id text, row_id text, project_id text, resource_id text, resource_type text,
               source_id text, source_instance_id text, source_primary_key text,
               target_dataset_id text, target_object_type_id text, schema_version text,
               schema_digest text, content_digest text, row_payload jsonb, search_text text,
               security jsonb, diagnostics jsonb, provenance jsonb, committed_at timestamptz,
               row_digest text, event_digest text, event_payload jsonb
             )
         ),
         conflicting as materialized (
           select incoming.row_id
             from incoming
             join platform_data_connection_mirror_generation_rows existing
               on existing.organization_id = $1 and existing.space_id = $2
              and existing.namespace = $3 and existing.mirror_id = $4
              and existing.generation_id = $5 and existing.row_id = incoming.row_id
            where existing.row_digest <> incoming.row_digest
         ),
         inserted as (
           insert into platform_data_connection_mirror_generation_rows
             (organization_id, space_id, namespace, mirror_id, generation_id, row_id,
              project_id, resource_id, resource_type, source_id, source_instance_id,
              source_primary_key, target_dataset_id, target_object_type_id, schema_version,
              schema_digest, content_digest, row_payload, search_text, security, provenance,
              latest_event_id, last_run_id, first_seen_at, updated_at, diagnostics, row_digest)
           select $1, $2, $3, $4, $5, incoming.row_id, incoming.project_id,
                  incoming.resource_id, incoming.resource_type, incoming.source_id,
                  incoming.source_instance_id, incoming.source_primary_key,
                  incoming.target_dataset_id, incoming.target_object_type_id,
                  incoming.schema_version, incoming.schema_digest, incoming.content_digest,
                  incoming.row_payload, incoming.search_text, incoming.security,
                  incoming.provenance, incoming.event_id, $7,
                  coalesce(base.first_seen_at, incoming.committed_at), incoming.committed_at,
                  incoming.diagnostics, incoming.row_digest
             from incoming
             left join platform_data_connection_mirror_generation_rows base
               on base.organization_id = $1 and base.space_id = $2 and base.namespace = $3
              and base.mirror_id = $4 and base.generation_id = $8
              and base.row_id = incoming.row_id
            where not exists (select 1 from conflicting)
           on conflict (organization_id, space_id, namespace, mirror_id, generation_id, row_id) do nothing
           returning row_id
         ),
         classified as materialized (
           select incoming.*,
                  case when base.row_id is null then 'inserted'
                       when base.source_primary_key <> incoming.source_primary_key
                         or base.content_digest <> incoming.content_digest
                         or base.schema_digest is distinct from incoming.schema_digest
                         or base.security is distinct from incoming.security
                       then 'updated' else 'unchanged' end as classification
             from incoming
             join inserted using (row_id)
             left join platform_data_connection_mirror_generation_rows base
               on base.organization_id = $1 and base.space_id = $2 and base.namespace = $3
              and base.mirror_id = $4 and base.generation_id = $8
              and base.row_id = incoming.row_id
         ),
         staged_events as (
           insert into platform_data_connection_mirror_generation_events
             (organization_id, space_id, namespace, mirror_id, generation_id, event_id,
              row_id, run_id, project_id, resource_id, resource_type, source_id,
              source_instance_id, source_primary_key, operation, target_dataset_id,
              target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
              committed_at, ingested_at, deleted_at)
           select $1, $2, $3, $4, $5, event_id, row_id, $7, project_id,
                  resource_id, resource_type, source_id, source_instance_id,
                  source_primary_key, 'upsert', target_dataset_id,
                  target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
                  committed_at, committed_at, null
             from classified where classification <> 'unchanged'
           returning event_id
         )
         select classified.event_payload, classified.classification
           from classified
          order by classified.row_id`,
        [
          tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
          input.generationId, encodedRows, manifest.run_id,
          manifest.base_generation_id ?? ""
        ]
      );
      if (result.rows.length === 0) {
        const conflicts = await conflictingGenerationRows(client, tenant, input, rows);
        if (conflicts > 0) throw conflict(`Mirror generation ${input.generationId} contains a conflicting row retry`);
      }
      await incrementStagedRows(client, tenant, input, result.rows.length);
      const publishRows = result.rows.filter((row) => row.classification !== "unchanged");
      await stageKernelRowEventProofs(
        client,
        tenant,
        input.namespace,
        manifest.run_id,
        publishRows.map((row) => row.event_payload)
      );
      return {
        acceptedRows: result.rows.length,
        insertedRows: publishRows.filter((row) => row.classification === "inserted").length,
        updatedRows: publishRows.filter((row) => row.classification === "updated").length,
        unchangedRows: result.rows.filter((row) => row.classification === "unchanged").length,
        publishEvents: publishRows.map((row) => row.event_payload)
      };
    });
  }

  async stageDeletes(input: DataConnectionMirrorGenerationStageDeletesInput): Promise<DataConnectionMirrorGenerationStageDeletesResult> {
    const limit = boundedLimit(input.limit ?? MAX_STAGE_ROWS, MAX_STAGE_ROWS, MAX_STAGE_ROWS);
    return this.transaction(input, async (client, tenant) => {
      const manifest = await lockStagingGeneration(client, tenant, input);
      if (!manifest.base_generation_id) return { deletedRows: 0, publishEvents: [] };
      const page = await client.query(
        `select base.*
           from platform_data_connection_mirror_generation_rows base
          where base.organization_id = $1 and base.space_id = $2 and base.namespace = $3
            and base.mirror_id = $4 and base.generation_id = $5
            and ($6::text is null or base.row_id > $6)
            and not exists (
              select 1 from platform_data_connection_mirror_generation_rows next
               where next.organization_id = base.organization_id and next.space_id = base.space_id
                 and next.namespace = base.namespace and next.mirror_id = base.mirror_id
                 and next.generation_id = $7 and next.row_id = base.row_id
            )
          order by base.row_id
          limit $8`,
        [
          tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
          manifest.base_generation_id, input.cursor?.rowId ?? null, input.generationId, limit + 1
        ]
      );
      const hasMore = page.rows.length > limit;
      const selected = page.rows.slice(0, limit);
      const events = selected.map((row) => deleteEvent(row, manifest.run_id, input.deletedAt));
      if (events.length) {
        await client.query(
          `insert into platform_data_connection_mirror_generation_events
             (organization_id, space_id, namespace, mirror_id, generation_id, event_id,
              row_id, run_id, project_id, resource_id, resource_type, source_id,
              source_instance_id, source_primary_key, operation, target_dataset_id,
              target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
              committed_at, ingested_at, deleted_at)
           select $1, $2, $3, $4, $5, events.event_id, events.row_id,
                  events.run_id, events.project_id, events.resource_id, events.resource_type,
                  events.source_id, events.source_instance_id, events.source_primary_key,
                  'delete', events.target_dataset_id, events.target_object_type_id,
                  events.schema_digest, events.content_digest, events.event_digest, events.event_payload,
                  events.committed_at, events.ingested_at, events.deleted_at
             from jsonb_to_recordset($6::jsonb) as events(
               event_id text, row_id text, run_id text, project_id text, resource_id text,
               resource_type text, source_id text, source_instance_id text,
               source_primary_key text, target_dataset_id text, target_object_type_id text,
               schema_digest text, content_digest text, event_digest text, event_payload jsonb,
               committed_at timestamptz, ingested_at timestamptz, deleted_at timestamptz
             )
           on conflict (organization_id, space_id, namespace, mirror_id, generation_id, event_id)
           do update set event_digest = excluded.event_digest
             where platform_data_connection_mirror_generation_events.event_digest = excluded.event_digest`,
          [
            tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
            input.generationId, serializedPostgresJsonbValue(events.map((event) => ({
              event_id: event.eventId,
              row_id: event.rowId,
              run_id: event.runId,
              project_id: event.projectId ?? null,
              resource_id: event.resourceId ?? null,
              resource_type: event.resourceType ?? null,
              source_id: event.sourceId,
              source_instance_id: event.sourceInstanceId ?? null,
              source_primary_key: event.sourcePrimaryKey,
              target_dataset_id: event.targetDatasetId ?? event.mirrorId,
              target_object_type_id: event.targetObjectTypeId ?? null,
              schema_digest: event.schemaDigest ?? null,
              content_digest: event.contentDigest,
              event_digest: canonicalDigest(event),
              event_payload: event,
              committed_at: event.committedAt,
              ingested_at: event.ingestedAt,
              deleted_at: event.deletedAt ?? event.committedAt
            })), {
              maxBytes: MAX_STAGE_ENCODED_BYTES,
              valueLabel: "mirror generation delete stage"
            }).json
          ]
        );
        await stageKernelRowEventProofs(client, tenant, input.namespace, manifest.run_id, events);
      }
      return {
        deletedRows: events.length,
        publishEvents: events,
        ...(hasMore && selected.length
          ? { nextCursor: { rowId: String(selected[selected.length - 1]?.row_id) } }
          : {})
      };
    });
  }

  async seal(input: DataConnectionMirrorGenerationSealInput): Promise<DataConnectionMirrorGenerationSummary> {
    if (!input.activeViewContentDigest.trim()) throw new Error("Mirror generation active view digest is required");
    const frozen = await this.transaction(input, async (client, tenant) => {
      const manifest = await lockSealableGeneration(client, tenant, input);
      if (Number(manifest.staged_row_count) !== Number(manifest.expected_row_count)) {
        throw conflict(
          `Mirror generation ${input.generationId} is incomplete: expected ${manifest.expected_row_count} rows, staged ${manifest.staged_row_count}`
        );
      }
      if (
        manifest.active_view_content_digest
        && manifest.active_view_content_digest !== input.activeViewContentDigest
      ) {
        throw conflict(`Mirror generation ${input.generationId} was sealed with a different active view digest`);
      }
      if (manifest.status === "sealed") return manifest;
      const sealed = await client.query<SealableMirrorGeneration>(
        `update platform_data_connection_mirror_generations
            set status = 'sealed', active_view_content_digest = $6, sealed_at = $7::timestamptz
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5 and status = 'staging'
          returning *`,
        [
          tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
          input.generationId, input.activeViewContentDigest, input.sealedAt
        ]
      );
      if (!sealed.rows[0]) throw conflict(`Mirror generation ${input.generationId} could not be frozen for sealing`);
      return sealed.rows[0];
    });
    if (frozen.row_event_record_ids_digest) return generationSummary(frozen);

    const eventIds = await this.connection(input, (client, tenant) =>
      mirrorGenerationEventIdsDigest(client, tenant, input)
    );
    return this.transaction(input, async (client, tenant) => {
      const manifest = await lockFrozenGeneration(client, tenant, input);
      if (manifest.active_view_content_digest !== input.activeViewContentDigest) {
        throw conflict(`Mirror generation ${input.generationId} active view digest changed while sealing`);
      }
      if (manifest.row_event_record_ids_digest) {
        if (
          manifest.row_event_record_ids_digest !== eventIds.digest
          || Number(manifest.publish_event_count) !== eventIds.count
        ) {
          throw conflict(`Mirror generation ${input.generationId} has conflicting sealed event evidence`);
        }
        return generationSummary(manifest);
      }
      const sealed = await client.query<SealableMirrorGeneration>(
        `update platform_data_connection_mirror_generations
            set publish_event_count = $6, row_event_record_ids_digest = $7
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5 and status = 'sealed'
            and active_view_content_digest = $8
            and row_event_record_ids_digest is null
          returning *`,
        [
          tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
          input.generationId, eventIds.count, eventIds.digest, input.activeViewContentDigest
        ]
      );
      if (!sealed.rows[0]) throw conflict(`Mirror generation ${input.generationId} could not finalize sealing`);
      return generationSummary(sealed.rows[0]);
    });
  }

  async abort(input: DataConnectionMirrorGenerationAbortInput): Promise<void> {
    await this.transaction(input, async (client, tenant) => {
      const abortable = await client.query<{ status: string }>(
        `select status from platform_data_connection_mirror_generations
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5
          for update`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
      );
      if (!abortable.rows[0] || !["staging", "sealed", "aborted"].includes(abortable.rows[0].status)) {
        throw conflict(`Mirror generation ${input.generationId} cannot be aborted`);
      }
      if (abortable.rows[0].status === "aborted") return;
      await client.query(
        `delete from platform_dataset_kernel_primitives primitives
          using platform_data_connection_mirror_generation_events events
         where events.organization_id = $1 and events.space_id = $2 and events.namespace = $3
           and events.mirror_id = $4 and events.generation_id = $5
           and primitives.organization_id = events.organization_id
           and primitives.space_id = events.space_id
           and primitives.namespace = events.namespace
           and primitives.primitive_type = 'platform_storage_kernel.primitive.row_event'
           and primitives.primitive_id = events.event_id`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
      );
      const result = await client.query(
        `update platform_data_connection_mirror_generations
            set status = 'aborted', expires_at = least(expires_at, $6::timestamptz)
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5 and status in ('staging', 'sealed')`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId, input.abortedAt]
      );
      if (result.rowCount !== 1) throw conflict(`Mirror generation ${input.generationId} cannot be aborted`);
    });
  }

  private async transaction<T>(
    scope: { organizationId?: string; spaceId?: string },
    task: (client: pg.PoolClient, tenant: { organizationId: string; spaceId: string }) => Promise<T>
  ): Promise<T> {
    await this.ready();
    const client = await this.pool.connect();
    let failed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const tenant = await setPostgresTenantContext(client, scope);
      const result = await task(client, tenant);
      await client.query("commit");
      return result;
    } catch (error) {
      failed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, failed);
    }
  }

  private async connection<T>(
    scope: { organizationId?: string; spaceId?: string },
    task: (client: pg.PoolClient, tenant: { organizationId: string; spaceId: string }) => Promise<T>
  ): Promise<T> {
    await this.ready();
    const client = await this.pool.connect();
    let failed = false;
    try {
      const tenant = await setPostgresTenantContext(client, scope);
      return await task(client, tenant);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      await releasePostgresTenantClient(client, failed);
    }
  }
}

export async function activatePostgresDataConnectionMirrorGeneration(
  client: pg.PoolClient,
  operation: import("../../platform_persistence_extensions.js").DataConnectionMirrorGenerationActivateOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockMirror(client, tenant, operation.namespace, operation.mirrorId);
  const generation = await client.query<{ base_generation_id: string | null }>(
    `select base_generation_id
       from platform_data_connection_mirror_generations
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and status = 'sealed'
        and active_view_content_digest is not null
        and row_event_record_ids_digest is not null
      for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.mirrorId, operation.generationId]
  );
  if (!generation.rows[0]) throw conflict(`Mirror generation ${operation.generationId} is not sealed`);
  if ((generation.rows[0].base_generation_id ?? undefined) !== operation.expectedBaseGenerationId) {
    throw conflict(`Mirror generation ${operation.generationId} activation base does not match its manifest`);
  }
  const current = await client.query<{ active_generation_id: string }>(
    `select active_generation_id from platform_data_connection_mirror_heads
      where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4
      for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.mirrorId]
  );
  if ((current.rows[0]?.active_generation_id ?? undefined) !== operation.expectedBaseGenerationId) {
    throw conflict(`Mirror ${operation.mirrorId} changed while generation ${operation.generationId} was staging`);
  }
  await client.query(
    `insert into platform_data_connection_mirror_heads
       (organization_id, space_id, namespace, mirror_id, active_generation_id, activated_at)
     values ($1, $2, $3, $4, $5, $6::timestamptz)
     on conflict (organization_id, space_id, namespace, mirror_id)
     do update set active_generation_id = excluded.active_generation_id, activated_at = excluded.activated_at`,
    [
      tenant.organizationId, tenant.spaceId, operation.namespace, operation.mirrorId,
      operation.generationId, operation.activatedAt
    ]
  );
  await client.query(
    `update platform_data_connection_mirror_generations
        set status = case when generation_id = $5 then 'published' else 'retired' end,
            activated_at = case when generation_id = $5 then $6::timestamptz else activated_at end,
            retired_at = case when generation_id <> $5 and status = 'published' then $6::timestamptz else retired_at end
      where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4
        and (generation_id = $5 or status = 'published')`,
    [
      tenant.organizationId, tenant.spaceId, operation.namespace, operation.mirrorId,
      operation.generationId, operation.activatedAt
    ]
  );
}

async function lockStagingGeneration(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string }
): Promise<Record<string, unknown> & {
  run_id: string;
  base_generation_id: string | null;
  target_dataset_id: string;
  target_object_type_id: string | null;
  expected_row_count: string;
  staged_row_count: string;
}> {
  const result = await client.query(
    `select * from platform_data_connection_mirror_generations
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and status = 'staging'
        and expires_at > clock_timestamp()
      for update`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
  );
  if (!result.rows[0]) throw conflict(`Mirror generation ${input.generationId} is missing, expired, or not staging`);
  return result.rows[0] as never;
}

async function lockSealableGeneration(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string }
): Promise<SealableMirrorGeneration> {
  const result = await client.query<SealableMirrorGeneration>(
    `select * from platform_data_connection_mirror_generations
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and status in ('staging', 'sealed')
        and expires_at > clock_timestamp()
      for update`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
  );
  if (!result.rows[0]) throw conflict(`Mirror generation ${input.generationId} is missing, expired, or cannot be sealed`);
  return result.rows[0];
}

async function lockFrozenGeneration(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string }
): Promise<SealableMirrorGeneration> {
  const result = await client.query<SealableMirrorGeneration>(
    `select * from platform_data_connection_mirror_generations
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and status = 'sealed'
      for update`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
  );
  if (!result.rows[0]) throw conflict(`Mirror generation ${input.generationId} is no longer frozen for sealing`);
  return result.rows[0];
}

async function mirrorGenerationEventIdsDigest(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string }
): Promise<{ count: number; digest: string }> {
  const eventIds = createPlatformDatasetKernelFixedCollectionDigestAccumulator(
    "dataset-kernel-row-event-record-ids"
  );
  let afterEventId: string | undefined;
  for (;;) {
    const page = await client.query<{ event_id: string }>(
      `select event_id
         from platform_data_connection_mirror_generation_events
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5
          and ($6::text is null or event_id > $6)
        order by event_id
        limit 1000`,
      [
        tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
        input.generationId, afterEventId ?? null
      ]
    );
    if (!page.rows.length) break;
    for (const row of page.rows) eventIds.add(row.event_id);
    afterEventId = page.rows[page.rows.length - 1]?.event_id;
  }
  return { count: eventIds.count, digest: eventIds.digest() };
}

async function lockMirror(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  mirrorId: string
): Promise<void> {
  await client.query(
    `select pg_advisory_xact_lock(hashtextextended(
       concat_ws(chr(31), $1::text, $2::text, $3::text, $4::text),
       0
     ))`,
    [tenant.organizationId, tenant.spaceId, namespace, mirrorId]
  );
}

async function incrementStagedRows(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string },
  count: number
): Promise<void> {
  if (!count) return;
  const result = await client.query(
    `update platform_data_connection_mirror_generations
        set staged_row_count = staged_row_count + $6
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and status = 'staging'
        and staged_row_count + $6 <= expected_row_count`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId, count]
  );
  if (result.rowCount !== 1) throw conflict(`Mirror generation ${input.generationId} exceeds its declared row count`);
}

async function conflictingGenerationRows(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string },
  rows: Array<{ row_id: string; row_digest: string }>
): Promise<number> {
  const result = await client.query<{ count: string }>(
    `select count(*)::text as count
       from jsonb_to_recordset($6::jsonb) incoming(row_id text, row_digest text)
       join platform_data_connection_mirror_generation_rows existing
         on existing.organization_id = $1 and existing.space_id = $2
        and existing.namespace = $3 and existing.mirror_id = $4
        and existing.generation_id = $5 and existing.row_id = incoming.row_id
      where existing.row_digest <> incoming.row_digest`,
    [
      tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
      input.generationId, serializedPostgresJsonbValue(rows, {
        maxBytes: MAX_STAGE_ENCODED_BYTES,
        valueLabel: "mirror generation conflict probe"
      }).json
    ]
  );
  return Number(result.rows[0]?.count ?? 0);
}

function assertGenerationBegin(input: DataConnectionMirrorGenerationBeginInput): void {
  if (!Number.isSafeInteger(input.expectedRowCount) || input.expectedRowCount < 0) {
    throw new Error("Mirror generation expectedRowCount must be a non-negative safe integer");
  }
  if (input.artifactSha256 && !/^[a-f0-9]{64}$/.test(input.artifactSha256)) {
    throw new Error("Mirror generation artifactSha256 must be lowercase SHA-256");
  }
  if (input.artifactSizeBytes !== undefined
      && (!Number.isSafeInteger(input.artifactSizeBytes) || input.artifactSizeBytes < 0)) {
    throw new Error("Mirror generation artifactSizeBytes must be a non-negative safe integer");
  }
  if (Date.parse(input.expiresAt) <= Date.parse(input.createdAt)) {
    throw new Error("Mirror generation expiresAt must be later than createdAt");
  }
}

function assertStageEvents(input: DataConnectionMirrorGenerationStageRowsInput): void {
  if (input.events.length > MAX_STAGE_ROWS) throw new Error(`Mirror generation batches support at most ${MAX_STAGE_ROWS} rows`);
  for (const event of input.events) {
    if (event.operation !== "upsert") throw new Error("Mirror generation source rows must be upsert events");
    if (event.mirrorId !== input.mirrorId) throw new Error(`Mirror event ${event.eventId} has the wrong mirror identity`);
  }
}

function uniqueEvents(events: DataConnectionMirroredDatasetRowEventRecord[]): DataConnectionMirroredDatasetRowEventRecord[] {
  const byRow = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
  const sourceKeys = new Set<string>();
  for (const event of events) {
    const existing = byRow.get(event.rowId);
    if (existing && canonicalDigest(existing) !== canonicalDigest(event)) {
      throw conflict(`Mirror row ${event.rowId} conflicts within one generation batch`);
    }
    if (!existing) {
      if (sourceKeys.has(event.sourcePrimaryKey)) throw conflict(`Mirror source key ${event.sourcePrimaryKey} is duplicated in one generation batch`);
      byRow.set(event.rowId, event);
      sourceKeys.add(event.sourcePrimaryKey);
    }
  }
  return [...byRow.values()];
}

async function stageKernelRowEventProofs(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  transactionId: string,
  events: DataConnectionMirroredDatasetRowEventRecord[]
): Promise<void> {
  const operations = events.map((event) => {
    const operation = platformDatasetKernelStreamingProjectionRowEventWriteOperation(
      platformDatasetKernelRowEventFromDataConnectionMirror(event, undefined, transactionId),
      {
        namespace,
        transactionId,
        createdAt: event.committedAt,
        organizationId: tenant.organizationId,
        spaceId: tenant.spaceId
      },
      {
        namespace,
        organizationId: tenant.organizationId,
        spaceId: tenant.spaceId,
        dataConnectionRowEventStorage: "mirror_event_reference"
      }
    );
    if (operation.kind !== "record.upsert") throw new Error("Dataset Kernel row proof must be a record upsert");
    return operation;
  });
  await upsertPostgresRecords(client, operations);
}

function deleteEvent(row: pg.QueryResultRow, runId: string, deletedAt: string): DataConnectionMirroredDatasetRowEventRecord {
  const contentDigest = canonicalDigest({ operation: "delete", rowId: row.row_id, priorContentDigest: row.content_digest });
  const eventId = `mirrored-row-event:${canonicalDigest(`${runId}:${row.row_id}:delete:${row.content_digest}`).slice(0, 32)}`;
  return {
    eventId,
    rowId: String(row.row_id),
    mirrorId: String(row.mirror_id),
    runId,
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
    ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
    sourceId: String(row.source_id),
    ...(row.source_instance_id ? { sourceInstanceId: String(row.source_instance_id) } : {}),
    sourcePrimaryKey: String(row.source_primary_key),
    operation: "delete",
    ...(row.target_dataset_id ? { targetDatasetId: String(row.target_dataset_id) } : {}),
    ...(row.target_object_type_id ? { targetObjectTypeId: String(row.target_object_type_id) } : {}),
    ...(row.schema_version ? { schemaVersion: String(row.schema_version) } : {}),
    ...(row.schema_digest ? { schemaDigest: String(row.schema_digest) } : {}),
    contentDigest,
    payload: {},
    committedAt: deletedAt,
    ingestedAt: deletedAt,
    deletedAt,
    ...(row.security ? { security: row.security } : {}),
    diagnostics: [...(row.diagnostics ?? []), "Row deleted because it was absent from the latest SNAPSHOT generation."],
    provenance: row.provenance
  };
}

function generationSummary(row: pg.QueryResultRow): DataConnectionMirrorGenerationSummary {
  return {
    generationId: String(row.generation_id),
    ...(row.base_generation_id ? { baseGenerationId: String(row.base_generation_id) } : {}),
    expectedRowCount: Number(row.expected_row_count),
    stagedRowCount: Number(row.staged_row_count),
    publishEventCount: Number(row.publish_event_count),
    status: row.status,
    ...(row.artifact_sha256 ? { artifactSha256: String(row.artifact_sha256) } : {}),
    ...(row.artifact_size_bytes !== null ? { artifactSizeBytes: Number(row.artifact_size_bytes) } : {}),
    ...(row.active_view_content_digest ? { activeViewContentDigest: String(row.active_view_content_digest) } : {}),
    ...(row.row_event_record_ids_digest ? { rowEventRecordIdsDigest: String(row.row_event_record_ids_digest) } : {})
  };
}
