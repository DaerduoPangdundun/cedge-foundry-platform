import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { from as copyFrom } from "pg-copy-streams";

import type { PlatformPersistenceRecord } from "../platform_persistence_primitives.js";
import {
  boundedPostgresCopyTextBatches,
  boundedPostgresCopyTextLine,
  DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES,
  DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS,
  DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES,
  postgresClientSupportsCopy
} from "./platform_persistence_postgres_copy.js";
import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";

type Tenant = { organizationId: string; spaceId: string };

// Preserve the exact stored JSON representation and the caller's update time.
export const DATASET_KERNEL_PRIMITIVE_CHANGED_SQL = `platform_dataset_kernel_primitives.updated_at is distinct from excluded.updated_at
       or platform_dataset_kernel_primitives.payload::text collate pg_catalog."C"
          is distinct from excluded.payload::text collate pg_catalog."C"`;

export type DatasetKernelPrimitiveCopyResultRow = pg.QueryResultRow & {
  namespace: string;
  primitive_type: string;
  updated_at: Date | string;
  inserted: boolean | string;
};

type DatasetKernelPrimitiveCopyOptions = {
  enabled?: boolean;
  maxRowBytes?: number;
  maxBatchRows?: number;
  maxBatchBytes?: number;
  onRows?: (rows: DatasetKernelPrimitiveCopyResultRow[]) => void | Promise<void>;
};

export async function copyPostgresDatasetKernelPrimitives(
  client: pg.PoolClient,
  tenant: Tenant,
  records: Iterable<PlatformPersistenceRecord<unknown>>,
  options: DatasetKernelPrimitiveCopyOptions = {}
): Promise<boolean> {
  if (!options.enabled || !postgresClientSupportsCopy(client)) return false;
  const maxRowBytes = options.maxRowBytes ?? DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES;
  await client.query(
    `create temporary table if not exists platform_dataset_kernel_primitive_stage (
       namespace text not null,
       primitive_type text not null,
       primitive_id text not null,
       payload jsonb not null,
       created_at timestamptz not null,
       updated_at timestamptz not null
     ) on commit drop`
  );
  const batches = boundedPostgresCopyTextBatches(
    records,
    (record) => datasetKernelPrimitiveCopyLine(record, maxRowBytes),
    {
      maxRows: options.maxBatchRows ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS,
      maxBytes: options.maxBatchBytes ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES
    }
  );
  for (const batch of batches) {
    await client.query("truncate platform_dataset_kernel_primitive_stage");
    const copyStream = client.query(copyFrom(
      `copy platform_dataset_kernel_primitive_stage
        (namespace, primitive_type, primitive_id, payload, created_at, updated_at)
       from stdin with (format text)`
    ));
    await pipeline(Readable.from(batch.lines), copyStream);
    const result = await client.query<DatasetKernelPrimitiveCopyResultRow>(
      `insert into platform_dataset_kernel_primitives
        (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
       select $1, $2, namespace, primitive_type, primitive_id, payload, created_at, updated_at
       from platform_dataset_kernel_primitive_stage
       on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
       do update set payload = excluded.payload, updated_at = excluded.updated_at
       where ${DATASET_KERNEL_PRIMITIVE_CHANGED_SQL}
       returning namespace, primitive_type, updated_at, (xmax::text = '0') as inserted`,
      [tenant.organizationId, tenant.spaceId]
    );
    await options.onRows?.(result.rows);
  }
  return true;
}

export async function* datasetKernelPrimitiveCopyLines(
  records: Iterable<PlatformPersistenceRecord<unknown>>,
  maxRowBytes = DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES
): AsyncGenerator<string> {
  for (const record of records) {
    yield datasetKernelPrimitiveCopyLine(record, maxRowBytes);
  }
}

function datasetKernelPrimitiveCopyLine(
  record: PlatformPersistenceRecord<unknown>,
  maxRowBytes: number
): string {
  const rowLabel = `${record.namespace}/${record.recordType}/${record.recordId}`;
  const payload = serializedPostgresJsonbValue(record.payload, {
    maxBytes: maxRowBytes,
    valueLabel: `Dataset Kernel COPY payload ${rowLabel}`
  }).json;
  return boundedPostgresCopyTextLine([
    record.namespace,
    record.recordType,
    record.recordId,
    payload,
    record.createdAt,
    record.updatedAt
  ], rowLabel, maxRowBytes);
}
