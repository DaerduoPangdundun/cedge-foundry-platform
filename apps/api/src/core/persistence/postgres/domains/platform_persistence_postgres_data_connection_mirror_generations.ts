import pg from "pg";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
} from "#shared/platform-dataset-kernel";
import type {
  DataConnectionMirrorGenerationAbortInput,
  DataConnectionMirrorGenerationBeginInput,
  DataConnectionMirrorGenerationBeginResult,
  DataConnectionMirrorGenerationChanges,
  DataConnectionMirrorGenerationIdentity,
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
import { platformDatasetKernelMirrorGenerationRowEventWriteOperation } from "../../platform_dataset_kernel_mirror_generation_row_writer.js";
import {
  mirrorGenerationRowClassificationSql,
  mirrorGenerationRowPayloadJoinSql,
  STAGE_MIRROR_GENERATION_DELETES_SQL,
  STAGE_MIRROR_GENERATION_ROWS_SQL
} from "./platform_persistence_postgres_data_connection_mirror_generation_stage_sql.js";
import {
  canonicalMirrorGenerationDigest as canonicalDigest,
  DELETE_STAGED_MIRROR_ROW_EVENT_PROOFS_SQL,
  mirrorGenerationConflict as conflict,
  mirrorGenerationDeleteEvent,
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
      const binding = [
        tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId,
        input.generationId, input.runId, baseGenerationId ?? null, input.targetDatasetId,
        input.targetObjectTypeId ?? null, input.expectedRowCount, input.artifactSha256 ?? null,
        input.artifactSizeBytes ?? null
      ];
      type BegunGeneration = { base_generation_id: string | null; status: DataConnectionMirrorGenerationBeginResult["status"]; publish_event_count: string };
      const existing = await client.query<BegunGeneration>(
        `select base_generation_id, status, publish_event_count
           from platform_data_connection_mirror_generations
          where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4 and generation_id = $5
            and run_id = $6 and target_dataset_id = $8 and target_object_type_id is not distinct from $9
            and expected_row_count = $10 and artifact_sha256 is not distinct from $11 and artifact_size_bytes is not distinct from $12
            and (status in ('published', 'retired') or (
              status in ('staging', 'sealed') and base_generation_id is not distinct from $7
              and expires_at > clock_timestamp()
            ))`,
        binding
      );
      const accepted = existing.rows[0] ?? (await client.query<BegunGeneration>(
        `insert into platform_data_connection_mirror_generations
           (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
            base_generation_id, target_dataset_id, target_object_type_id, mode, status,
            expected_row_count, artifact_sha256, artifact_size_bytes, created_at, expires_at)
         select $1, $2, $3, $4, $5, $6, $7, $8, $9, 'snapshot', 'staging',
                $10, $11, $12, $13::timestamptz, $14::timestamptz
         where not exists (
           select 1 from platform_data_connection_mirror_generations prior
           where (prior.organization_id, prior.space_id, prior.namespace, prior.mirror_id, prior.run_id) =
                 ($1, $2, $3, $4, $6)
         )
         on conflict (organization_id, space_id, namespace, mirror_id, generation_id) do nothing
         returning base_generation_id, status, publish_event_count`,
        [...binding, input.createdAt, input.expiresAt]
      )).rows[0];
      if (!accepted) throw conflict(`Mirror generation ${input.generationId} conflicts with an existing manifest`);
      return {
        generationId: input.generationId,
        status: accepted.status,
        publishEventCount: Number(accepted.publish_event_count),
        ...(accepted.base_generation_id ? { baseGenerationId: accepted.base_generation_id } : {})
      };
    });
  }

  async read(input: DataConnectionMirrorGenerationIdentity): Promise<DataConnectionMirrorGenerationSummary | null> {
    return this.connection(input, async (client, tenant) => {
      const result = await client.query(
        `select generation_id, base_generation_id, expected_row_count, staged_row_count, publish_event_count, status,
                artifact_sha256, artifact_size_bytes, active_view_content_digest, row_event_record_ids_digest
           from platform_data_connection_mirror_generations
          where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4 and generation_id = $5`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
      );
      return result.rows[0] ? generationSummary(result.rows[0]) : null;
    });
  }

  async summarizeChanges(input: DataConnectionMirrorGenerationIdentity & { deletedAt: string }): Promise<DataConnectionMirrorGenerationChanges> {
    return this.connection(input, async (client, tenant) => {
      const { rows: [summary] } = await client.query<{
        inserted: string; updated: string; unchanged: string; deleted: string; inconsistent_deletes: string;
      }>(
        `with manifest as materialized (
           select generation_id, base_generation_id from platform_data_connection_mirror_generations
            where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4 and generation_id = $5
              and status = 'sealed' and row_event_record_ids_digest is not null
         ), observations as (
           select ${mirrorGenerationRowClassificationSql("coalesce(incoming.row_payload, incoming_payload.payload)")} as classification
             from manifest
             join platform_data_connection_mirror_generation_rows incoming
               on incoming.organization_id = $1 and incoming.space_id = $2 and incoming.namespace = $3
              and incoming.mirror_id = $4 and incoming.generation_id = manifest.generation_id
             left join platform_data_connection_mirror_generation_rows base
               on base.organization_id = $1 and base.space_id = $2 and base.namespace = $3
              and base.mirror_id = $4 and base.generation_id = manifest.base_generation_id and base.row_id = incoming.row_id
             ${mirrorGenerationRowPayloadJoinSql("base", "base_payload")}
             ${mirrorGenerationRowPayloadJoinSql("incoming", "incoming_payload")}
         )
         select counts.*, deletes.deleted, deletes.inconsistent_deletes
         from manifest cross join (
           select count(*) filter (where classification = 'inserted') as inserted,
                  count(*) filter (where classification = 'updated') as updated,
                  count(*) filter (where classification = 'unchanged') as unchanged from observations
         ) counts cross join (
           select count(*) as deleted, count(*) filter (where deleted_at is distinct from $6::timestamptz) as inconsistent_deletes
             from platform_data_connection_mirror_generation_events
            where organization_id = $1 and space_id = $2 and namespace = $3 and mirror_id = $4 and generation_id = $5
              and operation = 'delete'
         ) deletes`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId, input.deletedAt]
      );
      if (!summary) throw conflict(`Mirror generation ${input.generationId} change summary is unavailable`);
      if (Number(summary.inconsistent_deletes) !== 0) throw conflict(`Mirror generation ${input.generationId} delete evidence differs from the retry`);
      return { insertedRows: Number(summary.inserted), updatedRows: Number(summary.updated),
        unchangedRows: Number(summary.unchanged), deletedRows: Number(summary.deleted) };
    });
  }

  async stageRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<DataConnectionMirrorGenerationStageRowsResult> {
    assertStageEvents(input);
    const empty: DataConnectionMirrorGenerationStageRowsResult = {
      acceptedRows: 0, insertedRows: 0, updatedRows: 0, unchangedRows: 0, publishEvents: []
    };
    if (!input.events.length) return empty;
    let acquiringLock = false;
    const attempt = () => this.transaction(input, async (client, tenant) => {
      acquiringLock = true;
      const manifest = await lockStagingGeneration(client, tenant, input);
      acquiringLock = false;
      const generationKey = [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId];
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
      const rows = uniqueEvents(input.events).map((event) => {
        const digest = canonicalDigest(event);
        return {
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
          search_text: event.searchText ?? null,
          security: event.security ?? null,
          diagnostics: event.diagnostics,
          provenance: event.provenance,
          committed_at: event.committedAt,
          row_digest: digest,
          event_digest: digest,
          event_payload: event
        };
      });
      const encodedRows = serializedPostgresJsonbValue(rows, {
        maxBytes: MAX_STAGE_ENCODED_BYTES,
        valueLabel: "mirror generation row stage"
      }).json;
      // The manifest lock protects this digest check. A full replay needs no
      // classification, journal writes or second pass through the payloads.
      const replayed = Number(manifest.staged_row_count) > 0 ? await countReplayedRows(client, tenant, input, rows) : 0;
      if (replayed === rows.length) return empty;
      if (manifest.row_provenance_default == null && Number(manifest.staged_row_count) === 0
          && Number(manifest.expected_row_count) > 1) {
        const provenance = serializedPostgresJsonbValue(rows[0]!.provenance, {
          maxBytes: MAX_STAGE_ENCODED_BYTES,
          valueLabel: "mirror generation provenance default"
        }).json;
        await client.query(
          `update platform_data_connection_mirror_generations
              set row_provenance_default = $6::jsonb
            where organization_id = $1 and space_id = $2 and namespace = $3
              and mirror_id = $4 and generation_id = $5
              and jsonb_typeof($6::jsonb) = 'object'`,
          [...generationKey, provenance]
        );
      }
      const result = await client.query<{
        event_payload: DataConnectionMirroredDatasetRowEventRecord;
        classification: "inserted" | "updated" | "unchanged";
        published: boolean;
      }>(
        STAGE_MIRROR_GENERATION_ROWS_SQL,
        [...generationKey, encodedRows, manifest.run_id, manifest.base_generation_id ?? ""]
      );
      if (result.rows.length !== rows.length - replayed) {
        throw conflict(`Mirror generation ${input.generationId} did not accept the expected new rows`);
      }
      await incrementStagedRows(client, tenant, input, result.rows.length);
      const publishRows = result.rows.filter((row) => row.published);
      await stageKernelRowEventProofs(
        client,
        tenant,
        input.namespace,
        manifest.run_id,
        publishRows.map((row) => row.event_payload)
      );
      return {
        acceptedRows: result.rows.length,
        insertedRows: result.rows.filter((row) => row.classification === "inserted").length,
        updatedRows: result.rows.filter((row) => row.classification === "updated").length,
        unchangedRows: result.rows.filter((row) => row.classification === "unchanged").length,
        publishEvents: publishRows.map((row) => row.event_payload)
      };
    });
    // A competing page can hold the manifest longer than lock_timeout. Retry
    // only that SELECT in a new transaction after rollback, never an uncertain
    // write or commit. Re-read the run binding, state and expiry on each try.
    for (let retries = 0; ; retries++) {
      acquiringLock = false;
      try {
        return await attempt();
      } catch (error) {
        if (!acquiringLock || retries >= 2 || (error as { code?: string } | null)?.code !== "55P03") throw error;
      }
    }
  }

  async verifySealedRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<void> {
    assertStageEvents(input);
    if (!input.events.length) return;
    const expected = uniqueEvents(input.events).map(event => ({ row_id: event.rowId, row_digest: canonicalDigest(event) }));
    await this.connection(input, async (client, tenant) => {
      const { rows: [verified] } = await client.query<{ matched: number }>(
        `select count(*)::int as matched
           from jsonb_to_recordset($6::jsonb) expected(row_id text, row_digest text)
           join platform_data_connection_mirror_generation_rows staged
             on staged.organization_id = $1 and staged.space_id = $2 and staged.namespace = $3
            and staged.mirror_id = $4 and staged.generation_id = $5
            and staged.row_id = expected.row_id and staged.row_digest = expected.row_digest
           join platform_data_connection_mirror_generations manifest
             on manifest.organization_id = staged.organization_id and manifest.space_id = staged.space_id
            and manifest.namespace = staged.namespace and manifest.mirror_id = staged.mirror_id
            and manifest.generation_id = staged.generation_id
          where manifest.status = 'sealed' and manifest.expires_at > clock_timestamp()`,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId,
          serializedPostgresJsonbValue(expected, { valueLabel: "sealed mirror row verification" }).json]
      );
      if (verified?.matched !== expected.length) throw conflict(`Mirror generation ${input.generationId} sealed row evidence differs from the retry`);
    });
  }

  async stageDeletes(input: DataConnectionMirrorGenerationStageDeletesInput): Promise<DataConnectionMirrorGenerationStageDeletesResult> {
    const limit = boundedLimit(input.limit ?? MAX_STAGE_ROWS, MAX_STAGE_ROWS, MAX_STAGE_ROWS);
    return this.transaction(input, async (client, tenant) => {
      const manifest = await lockStagingGeneration(client, tenant, input);
      if (!manifest.base_generation_id) return { deletedRows: 0, publishEvents: [] };
      const page = await client.query(
        `select base.row_id, base.mirror_id, base.project_id, base.resource_id, base.resource_type,
                base.source_id, base.source_instance_id, base.source_primary_key,
                base.target_dataset_id, base.target_object_type_id, base.schema_version, base.schema_digest,
                base.content_digest, base.security, base.diagnostics,
                coalesce(base.provenance, generation.row_provenance_default) as provenance
           from platform_data_connection_mirror_generation_rows base
           join platform_data_connection_mirror_generations generation
             using (organization_id, space_id, namespace, mirror_id, generation_id)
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
      const events = selected.map((row) => mirrorGenerationDeleteEvent(row, manifest.run_id, input.deletedAt));
      if (events.length) {
        const staged = await client.query(
          STAGE_MIRROR_GENERATION_DELETES_SQL,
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
        if (staged.rowCount !== events.length) throw conflict(`Mirror generation ${input.generationId} contains a conflicting delete retry`);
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
      await lockMirror(client, tenant, input.namespace, input.mirrorId);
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
      await client.query(
        DELETE_STAGED_MIRROR_ROW_EVENT_PROOFS_SQL,
        [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
      );
      if (abortable.rows[0].status === "aborted") return;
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
      // Re-read generation bindings after waiting for the per-mirror transaction lock.
      await client.query("begin isolation level read committed");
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
        and expires_at > clock_timestamp()
      for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.mirrorId, operation.generationId]
  );
  if (!generation.rows[0]) throw conflict(`Mirror generation ${operation.generationId} is not sealed or has expired`);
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
  row_provenance_default: unknown;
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
        and expires_at > clock_timestamp()
      for update`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId]
  );
  if (!result.rows[0]) throw conflict(`Mirror generation ${input.generationId} is no longer frozen for sealing or has expired`);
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

async function countReplayedRows(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  input: { namespace: string; mirrorId: string; generationId: string },
  rows: Array<{ row_id: string; row_digest: string }>
): Promise<number> {
  // Probe the bounded page once. An underestimated generation can otherwise
  // lead to a repeated prefix scan for every incoming row.
  const digests = new Map(rows.map(row => [row.row_id, row.row_digest]));
  const result = await client.query<{ row_id: string; row_digest: string }>(
    `select row_id, row_digest from platform_data_connection_mirror_generation_rows
      where organization_id = $1 and space_id = $2 and namespace = $3
        and mirror_id = $4 and generation_id = $5 and row_id = any($6::text[])`,
    [tenant.organizationId, tenant.spaceId, input.namespace, input.mirrorId, input.generationId, [...digests.keys()]]
  );
  if (result.rows.some(row => digests.get(row.row_id) !== row.row_digest)) {
    throw conflict(`Mirror generation ${input.generationId} contains a conflicting row retry`);
  }
  return result.rows.length;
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
    if (event.payload == null) throw new Error(`Mirror event ${event.eventId} requires a payload`);
    if (event.provenance == null) throw new Error(`Mirror event ${event.eventId} requires provenance`);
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
    const operation = platformDatasetKernelMirrorGenerationRowEventWriteOperation(
      event,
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
