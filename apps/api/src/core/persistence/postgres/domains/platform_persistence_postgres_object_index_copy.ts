import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { from as copyFrom } from "pg-copy-streams";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  boundedPostgresCopyTextBatches,
  boundedPostgresCopyTextLine,
  DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES,
  DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS,
  DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES,
  postgresClientSupportsCopy,
  postgresCopyTextField
} from "../platform_persistence_postgres_copy.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { compactPostgresObjectIndexRecord } from "./platform_persistence_postgres_object_index_record.js";

type Tenant = { organizationId: string; spaceId: string };

interface ObjectIndexCopyProjection {
  searchText(record: PlatformObjectRecord): string;
}

export { postgresCopyTextField } from "../platform_persistence_postgres_copy.js";

export async function copyPostgresObjectIndexObjects(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  objects: PlatformObjectRecord[],
  indexedAt: string,
  projection: ObjectIndexCopyProjection,
  options: {
    enabled?: boolean;
    maxRowBytes?: number;
    maxBatchRows?: number;
    maxBatchBytes?: number;
  } = {}
): Promise<boolean> {
  if (!options.enabled || !postgresClientSupportsCopy(client) || objects.length === 0) return false;
  const maxRowBytes = Math.max(1024, options.maxRowBytes ?? DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES);
  await client.query(
    `create temporary table if not exists platform_object_index_object_stage (
       ordinal bigint not null,
       object_key text not null,
       object_type_id text not null,
       object_id text not null,
       display_name text,
       data_source_id text,
       provider_id text,
       search_text text not null,
       updated_at timestamptz not null,
       record_data jsonb not null,
       source_context jsonb,
       record_flags smallint not null
     ) on commit drop`
  );
  const batches = boundedPostgresCopyTextBatches(
    objects,
    (record, index) => objectIndexCopyLine(record, index, indexedAt, projection, maxRowBytes),
    {
      maxRows: options.maxBatchRows ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS,
      maxBytes: options.maxBatchBytes ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES
    }
  );
  for (const batch of batches) {
    await client.query("truncate platform_object_index_object_stage");
    const copyStream = client.query(copyFrom(
      `copy platform_object_index_object_stage
        (ordinal, object_key, object_type_id, object_id, display_name, data_source_id, provider_id,
         search_text, updated_at, record_data, source_context, record_flags)
       from stdin with (format text)`
    ));
    await pipeline(Readable.from(batch.lines), copyStream);
    await client.query(
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
         display_name, data_source_id, provider_id, search_text, updated_at, record_data, source_context, record_flags)
       select $1, $2, $3, $4, object_key, object_type_id, object_id,
              display_name, data_source_id, provider_id, search_text, updated_at, record_data, source_context, record_flags
       from (
         select distinct on (object_key)
                object_key, object_type_id, object_id, display_name, data_source_id, provider_id,
                search_text, updated_at, record_data, source_context, record_flags
         from platform_object_index_object_stage
         order by object_key, ordinal desc
       ) latest_rows
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key)
       do update set object_type_id = excluded.object_type_id,
                     object_id = excluded.object_id,
                     display_name = excluded.display_name,
                     data_source_id = excluded.data_source_id,
                     provider_id = excluded.provider_id,
                     search_text = excluded.search_text,
                     updated_at = excluded.updated_at,
                     record_data = excluded.record_data,
                     source_context = excluded.source_context,
                     record_flags = excluded.record_flags`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
    );
  }
  return true;
}

function objectIndexCopyLine(
  record: PlatformObjectRecord,
  index: number,
  indexedAt: string,
  projection: ObjectIndexCopyProjection,
  maxRowBytes: number
): string {
  const objectKey = `${record.objectTypeId}:${record.objectId}`;
  const compact = compactPostgresObjectIndexRecord(record);
  return boundedPostgresCopyTextLine([
    index,
    objectKey,
    record.objectTypeId,
    record.objectId,
    record.displayName ?? null,
    record.source?.dataSourceId ?? null,
    record.source?.providerId ?? null,
    projection.searchText(record),
    record.updatedAt ?? indexedAt,
    serializedPostgresJsonbValue(compact.record_data, {
      maxBytes: maxRowBytes,
      valueLabel: `Object Index COPY record data ${objectKey}`
    }).json,
    serializedPostgresJsonbValue(compact.source_context, {
      maxBytes: maxRowBytes,
      valueLabel: `Object Index COPY source context ${objectKey}`
    }).json,
    compact.record_flags
  ], `Object Index ${objectKey}`, maxRowBytes);
}
