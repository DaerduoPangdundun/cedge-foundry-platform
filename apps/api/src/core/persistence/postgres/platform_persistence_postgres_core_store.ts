import pg from "pg";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceRecordWriteExpectation,
  PlatformPersistenceValueKey,
  PlatformPersistenceValueQuery,
  PlatformPersistenceValueRecord
} from "../platform_persistence_primitives.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  platformTenantScope
} from "../../../platform/tenancy/platform_tenant_scope.js";
import { envValue } from "../../runtime/runtime_env.js";
import { compactProjectFileRowEventKind } from "../platform_dataset_kernel_project_file_row_event_storage.js";
import {
  decodePersistenceRecordCursor,
  persistenceRecordCursorTimestamp,
  PlatformPersistenceConflictError
} from "../platform_persistence_helpers.js";
import {
  iso,
  payloadTextFilterExpression
} from "./platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "./platform_persistence_postgres_jsonb_batches.js";
import {
  copyPostgresDatasetKernelPrimitives,
  DATASET_KERNEL_PRIMITIVE_CHANGED_SQL
} from "./platform_persistence_postgres_dataset_kernel_copy.js";
import {
  maintainPostgresRecordSummary,
  postgresInsertedRow
} from "./platform_persistence_postgres_generic_summary.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "./platform_persistence_postgres_tenant.js";

type PlatformPersistenceRecordRow<T> = pg.QueryResultRow & {
  namespace: string;
  area: string;
  record_type: string;
  record_id: string;
  organization_id?: string;
  space_id?: string;
  payload: T;
  created_at: Date | string;
  updated_at: Date | string;
  cursor_updated_at?: string | null;
};

const indexedDatasetKernelPrimitiveTypes = Object.values(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS);

export async function getPostgresRecord<T>(
  pool: pg.Pool,
  key: PlatformPersistenceRecordKey
): Promise<PlatformPersistenceRecord<T> | null> {
  if (isMaterializationFailureReview(key.area, key.recordType)) {
    return getPostgresMaterializationFailureReview<T>(pool, key);
  }
  assertDatasetKernelRecordScope(key.area);
  const tenant = platformTenantScope(key);
  const result = await queryPostgresTenant<PlatformPersistenceRecordRow<T>>(
    pool,
    tenant,
    `select namespace, 'dataset-kernel'::text as area, primitive_type as record_type,
            primitive_id as record_id, organization_id, space_id, payload, created_at, updated_at
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3
       and primitive_type = $4 and primitive_id = $5`,
    [tenant.organizationId, tenant.spaceId, key.namespace, key.recordType, key.recordId]
  );
  const row = result.rows[0];
  return row ? mapPostgresRecord<T>(row) : null;
}

export async function listPostgresRecords<T>(
  pool: pg.Pool,
  query: PlatformPersistenceRecordQuery
): Promise<PlatformPersistenceRecord<T>[]> {
  if (isMaterializationFailureReview(query.area, query.recordType)) {
    return listPostgresMaterializationFailureReviews<T>(pool, query);
  }
  assertDatasetKernelRecordScope(query.area);
  const limit = Math.max(1, Math.min(query.limit ?? 100, 500));
  const cursor = decodePersistenceRecordCursor(query.cursor);
  const tenant = platformTenantScope(query);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, query.namespace];
  // Known type literals let PostgreSQL prove partial index predicates in generic plans.
  const indexedType = indexedDatasetKernelPrimitiveTypes.find((type) => type === query.recordType);
  const typeValue = indexedType ? pg.escapeLiteral(indexedType) : `$${params.push(query.recordType)}`;
  const payloadWhere = (query.payloadTextFilters ?? []).map((filter) => {
    const value = `$${params.push(filter.equals)}`;
    const matches = `${payloadTextFilterExpression(filter.path)} = ${value}`;
    if (query.recordType !== PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event
      || filter.path.length !== 1 || filter.path[0] !== "recordId") return matches;
    return `(${matches} or (primitive_id = ${value} and payload ->> 'kind' = ${pg.escapeLiteral(compactProjectFileRowEventKind)}))`;
  });
  const cursorWhere = cursor
    ? `and (updated_at, primitive_id) < ($${params.push(cursor.updatedAt)}::timestamptz, $${params.push(cursor.recordId)})`
    : "";
  const limitParam = params.push(limit);
  const result = await queryPostgresTenant<PlatformPersistenceRecordRow<T>>(
    pool,
    tenant,
    `select namespace, 'dataset-kernel'::text as area, primitive_type as record_type,
            primitive_id as record_id, organization_id, space_id, payload, created_at, updated_at,
            case when updated_at <> date_trunc('milliseconds', updated_at)
                 then to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
            end as cursor_updated_at
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3 and primitive_type = ${typeValue}
     ${payloadWhere.length ? `and ${payloadWhere.join(" and ")}` : ""}
     ${cursorWhere}
     order by updated_at desc, primitive_id desc
     limit $${limitParam}`,
    params
  );
  return result.rows.map((row) => mapPostgresRecord<T>(row));
}

export async function upsertPostgresRecord<T>(
  client: pg.PoolClient,
  record: PlatformPersistenceRecord<T>,
  expected?: PlatformPersistenceRecordWriteExpectation
): Promise<void> {
  if (isMaterializationFailureReview(record.area, record.recordType)) {
    await upsertPostgresMaterializationFailureReview(client, record, expected);
    return;
  }
  assertDatasetKernelRecordScope(record.area);
  const serializedPayload = serializedPostgresJsonbValue(record.payload, {
    valueLabel: `Dataset Kernel primitive ${record.namespace}/${record.recordType}/${record.recordId}`
  });
  const tenant = await setPostgresTenantContext(client, record);
  if (expected?.updatedAt || expected?.payloadStatus) {
    const result = await client.query(
      `update platform_dataset_kernel_primitives
       set payload = $5::jsonb,
           updated_at = $6::timestamptz
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and primitive_type = $4
         and primitive_id = $9
         and ($7::timestamptz is null or updated_at = $7::timestamptz)
         and ($8::text is null or payload->>'status' = $8)`,
      [
        tenant.organizationId,
        tenant.spaceId,
        record.namespace,
        record.recordType,
        serializedPayload.json,
        record.updatedAt,
        expected.updatedAt ?? null,
        expected.payloadStatus ?? null,
        record.recordId
      ]
    );
    if (result.rowCount !== 1) {
      throw new PlatformPersistenceConflictError();
    }
    await maintainPostgresRecordSummary(client, {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      namespace: record.namespace,
      area: record.area,
      recordType: record.recordType
    }, false, record.updatedAt);
    return;
  }

  const result = await client.query(
    `insert into platform_dataset_kernel_primitives
      (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7::timestamptz, $8::timestamptz)
     on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
     do update set payload = excluded.payload, updated_at = excluded.updated_at
     where ${DATASET_KERNEL_PRIMITIVE_CHANGED_SQL}
     returning (xmax::text = '0') as inserted`,
    [
      tenant.organizationId,
      tenant.spaceId,
      record.namespace,
      record.recordType,
      record.recordId,
      serializedPayload.json,
      record.createdAt,
      record.updatedAt
    ]
  );
  const row = result.rows[0];
  if (!row) return;
  await maintainPostgresRecordSummary(client, {
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    namespace: record.namespace,
    area: record.area,
    recordType: record.recordType
  }, postgresInsertedRow(row), record.updatedAt);
}

type PostgresRecordUpsert = {
  record: PlatformPersistenceRecord<unknown>;
  expected?: PlatformPersistenceRecordWriteExpectation;
};

type BulkRecordUpsertResultRow = pg.QueryResultRow & {
  namespace: string;
  primitive_type: string;
  updated_at: Date | string;
  inserted: boolean | string;
};

export async function upsertPostgresRecords(
  client: pg.PoolClient,
  operations: PostgresRecordUpsert[]
): Promise<void> {
  if (!operations.length) return;
  if (operations.some((operation) => operation.expected !== undefined)) {
    throw new Error("Conditional DatasetKernel primitive upserts cannot be bulked");
  }
  const first = operations[0]!.record;
  const tenant = await setPostgresTenantContext(client, first);
  const recordsByKey = new Map<string, PlatformPersistenceRecord<unknown>>();
  for (const { record } of operations) {
    assertDatasetKernelRecordScope(record.area);
    const recordTenant = platformTenantScope(record);
    if (recordTenant.organizationId !== tenant.organizationId || recordTenant.spaceId !== tenant.spaceId) {
      throw new Error("DatasetKernel primitive bulk upserts cannot cross tenant boundaries");
    }
    recordsByKey.set(`${record.namespace}\u001f${record.recordType}\u001f${record.recordId}`, record);
  }

  const summary = new Map<string, {
    namespace: string;
    recordType: string;
    inserted: number;
    latestUpdatedAt: string;
  }>();
  const copyEnabled = !["0", "false", "off", "no"].includes(
    (envValue("PLATFORM_POSTGRES_DATASET_KERNEL_COPY") ?? "1").trim().toLowerCase()
  );
  const mergeUpsertRows = (rows: BulkRecordUpsertResultRow[]) => {
    for (const row of rows) {
      const key = `${row.namespace}\u001f${row.primitive_type}`;
      const updatedAt = iso(row.updated_at);
      const current = summary.get(key);
      summary.set(key, {
        namespace: row.namespace,
        recordType: row.primitive_type,
        inserted: (current?.inserted ?? 0) + (postgresInsertedRow(row) ? 1 : 0),
        latestUpdatedAt: !current || updatedAt > current.latestUpdatedAt ? updatedAt : current.latestUpdatedAt
      });
    }
  };
  const copiedRows = await copyPostgresDatasetKernelPrimitives(
    client,
    tenant,
    recordsByKey.values(),
    { enabled: copyEnabled, onRows: mergeUpsertRows }
  );
  if (!copiedRows) {
    for (const batch of serializedPostgresJsonbBatches(recordsByKey.values(), (record) => ({
      namespace: record.namespace,
      primitive_type: record.recordType,
      primitive_id: record.recordId,
      payload: record.payload,
      created_at: record.createdAt,
      updated_at: record.updatedAt
    }), {
      rowLabel: (row) => `${row.namespace}/${row.primitive_type}/${row.primitive_id}`
    })) {
      const result = await client.query<BulkRecordUpsertResultRow>(
        `insert into platform_dataset_kernel_primitives
          (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
         select $1, $2, rows.namespace, rows.primitive_type, rows.primitive_id, rows.payload,
                rows.created_at::timestamptz, rows.updated_at::timestamptz
         from jsonb_to_recordset($3::jsonb) as rows(
           namespace text,
           primitive_type text,
           primitive_id text,
           payload jsonb,
           created_at text,
           updated_at text
         )
         on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
         do update set payload = excluded.payload, updated_at = excluded.updated_at
         where ${DATASET_KERNEL_PRIMITIVE_CHANGED_SQL}
         returning namespace, primitive_type, updated_at, (xmax::text = '0') as inserted`,
        [tenant.organizationId, tenant.spaceId, batch.json]
      );
      mergeUpsertRows(result.rows);
    }
  }
  if (!summary.size) return;
  for (const batch of serializedPostgresJsonbBatches(summary.values(), (entry) => ({
    namespace: entry.namespace,
    record_type: entry.recordType,
    records: entry.inserted,
    latest_updated_at: entry.latestUpdatedAt
  }), {
    rowLabel: (row) => `${row.namespace}/${row.record_type}`
  })) {
    await client.query(
      `insert into platform_record_summary
       (organization_id, space_id, namespace, area, record_type, records, latest_updated_at, refreshed_at)
     select $1, $2, rows.namespace, 'dataset-kernel', rows.record_type, rows.records,
            rows.latest_updated_at::timestamptz, now()
     from jsonb_to_recordset($3::jsonb) as rows(
       namespace text,
       record_type text,
       records integer,
       latest_updated_at text
     )
     on conflict (organization_id, space_id, namespace, area, record_type)
     do update set records = platform_record_summary.records + excluded.records,
                   latest_updated_at = greatest(platform_record_summary.latest_updated_at, excluded.latest_updated_at),
                   refreshed_at = excluded.refreshed_at`,
      [tenant.organizationId, tenant.spaceId, batch.json]
    );
  }
}

export async function setPostgresValue<T>(
  client: pg.PoolClient,
  key: PlatformPersistenceValueKey,
  payload: T
): Promise<void> {
  void client;
  void key;
  void payload;
  throw new Error("PostgreSQL generic key-value persistence has been removed; use a governed resource or a dedicated state table");
}

export async function getPostgresValue<T>(
  pool: pg.Pool,
  key: PlatformPersistenceValueKey
): Promise<T | null> {
  void pool;
  void key;
  throw new Error("PostgreSQL generic key-value persistence has been removed; use a governed resource or a dedicated state table");
}

export async function listPostgresValues<T>(
  pool: pg.Pool,
  query: PlatformPersistenceValueQuery
): Promise<PlatformPersistenceValueRecord<T>[]> {
  void pool;
  void query;
  throw new Error("PostgreSQL generic key-value persistence has been removed; use a governed resource or a dedicated state table");
}

function assertDatasetKernelRecordScope(area: string): void {
  if (area !== "dataset-kernel") {
    throw new Error(`PostgreSQL generic record persistence has been removed for area ${area}; use a governed kernel adapter`);
  }
}

const MATERIALIZATION_FAILURE_REVIEW_AREA = "materializations";
const MATERIALIZATION_FAILURE_REVIEW_TYPE = "platform_materialization.failure_review";
const MATERIALIZATION_FAILURE_REVIEW_KIND = "platform.materialization.failure-review";

function isMaterializationFailureReview(area: string, recordType: string): boolean {
  return area === MATERIALIZATION_FAILURE_REVIEW_AREA && recordType === MATERIALIZATION_FAILURE_REVIEW_TYPE;
}

function materializationFailureReviewResourceId(recordId: string): string {
  return `materialization-failure-review/${recordId}`;
}

async function getPostgresMaterializationFailureReview<T>(
  pool: pg.Pool,
  key: PlatformPersistenceRecordKey
): Promise<PlatformPersistenceRecord<T> | null> {
  const tenant = platformTenantScope(key);
  const result = await queryPostgresTenant<PlatformPersistenceRecordRow<T>>(
    pool,
    tenant,
    `select namespace, '${MATERIALIZATION_FAILURE_REVIEW_AREA}'::text as area,
            '${MATERIALIZATION_FAILURE_REVIEW_TYPE}'::text as record_type,
            metadata->>'publicRecordId' as record_id, organization_id, space_id,
            body as payload, created_at, updated_at
     from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3
       and resource_id = $4 and kind_id = $5`,
    [tenant.organizationId, tenant.spaceId, key.namespace,
      materializationFailureReviewResourceId(key.recordId), MATERIALIZATION_FAILURE_REVIEW_KIND]
  );
  return result.rows[0] ? mapPostgresRecord<T>(result.rows[0]) : null;
}

async function listPostgresMaterializationFailureReviews<T>(
  pool: pg.Pool,
  query: PlatformPersistenceRecordQuery
): Promise<PlatformPersistenceRecord<T>[]> {
  const tenant = platformTenantScope(query);
  const limit = Math.max(1, Math.min(query.limit ?? 100, 500));
  const cursor = decodePersistenceRecordCursor(query.cursor);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, query.namespace, MATERIALIZATION_FAILURE_REVIEW_KIND];
  const payloadWhere = (query.payloadTextFilters ?? []).map((filter) => {
    if (!filter.path.length || !filter.path.every((segment) => /^[A-Za-z0-9_-]+$/.test(segment))) {
      throw new Error("invalid persistence payload filter path");
    }
    params.push(filter.equals);
    return `body #>> '{${filter.path.join(",")}}' = $${params.length}`;
  });
  const cursorWhere = cursor
    ? `and (updated_at < $${params.push(cursor.updatedAt)}::timestamptz
       or (updated_at = $${params.length}::timestamptz and metadata->>'publicRecordId' < $${params.push(cursor.recordId)}))`
    : "";
  const limitParam = params.push(limit);
  const result = await queryPostgresTenant<PlatformPersistenceRecordRow<T>>(
    pool,
    tenant,
    `select namespace, '${MATERIALIZATION_FAILURE_REVIEW_AREA}'::text as area,
            '${MATERIALIZATION_FAILURE_REVIEW_TYPE}'::text as record_type,
            metadata->>'publicRecordId' as record_id, organization_id, space_id,
            body as payload, created_at, updated_at
     from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4
       ${payloadWhere.length ? `and ${payloadWhere.join(" and ")}` : ""}
       ${cursorWhere}
     order by updated_at desc, metadata->>'publicRecordId' desc
     limit $${limitParam}`,
    params
  );
  return result.rows.map((row) => mapPostgresRecord<T>(row));
}

async function upsertPostgresMaterializationFailureReview<T>(
  client: pg.PoolClient,
  record: PlatformPersistenceRecord<T>,
  expected?: PlatformPersistenceRecordWriteExpectation
): Promise<void> {
  const serializedPayload = serializedPostgresJsonbValue(record.payload, {
    valueLabel: `materialization failure review ${record.namespace}/${record.recordId}`
  });
  const tenant = await setPostgresTenantContext(client, record);
  const payload = record.payload as Record<string, unknown>;
  const resourceId = materializationFailureReviewResourceId(record.recordId);
  const name = typeof payload.materializationId === "string" && payload.materializationId
    ? payload.materializationId
    : record.recordId;
  const status = payload.status === "resolved" ? "archived" : "active";
  await client.query(
    `insert into platform_resource_kinds
       (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
        current_schema_version, json_schema, metadata, created_at, updated_at)
     values ($1, $2, $3, $4, 'Materialization failure review',
             'Governed review state for a failed materialization job.', 'platform', 'versioned', 1,
             '{"type":"object","required":["jobId","materializationId","status","revision"]}'::jsonb,
             '{"owner":"platform-materializations"}'::jsonb, $5::timestamptz, $6::timestamptz)
     on conflict (organization_id, space_id, namespace, kind_id) do nothing`,
    [tenant.organizationId, tenant.spaceId, record.namespace, MATERIALIZATION_FAILURE_REVIEW_KIND,
      record.createdAt, record.updatedAt]
  );
  const result = expected?.updatedAt || expected?.payloadStatus
    ? await client.query(
      `update platform_resources
       set name = $6, status = $7, revision = revision + 1, body = $8::jsonb,
           updated_at = $9::timestamptz, updated_by = $10,
           archived_at = case when $7 = 'archived' then $9::timestamptz else null end
       where organization_id = $1 and space_id = $2 and namespace = $3
         and resource_id = $4 and kind_id = $5
         and ($11::timestamptz is null or updated_at = $11::timestamptz)
         and ($12::text is null or body->>'status' = $12)
       returning *`,
      [tenant.organizationId, tenant.spaceId, record.namespace, resourceId, MATERIALIZATION_FAILURE_REVIEW_KIND,
        name, status, serializedPayload.json, record.updatedAt,
        typeof payload.actor === "string" ? payload.actor : null,
        expected.updatedAt ?? null, expected.payloadStatus ?? null]
    )
    : await client.query(
      `insert into platform_resources
         (organization_id, space_id, namespace, resource_id, kind_id, name, status, schema_version,
          revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
       values ($1, $2, $3, $4, $5, $6, $7, 1, 1, $8::jsonb,
               jsonb_build_object('publicRecordId', $9::text), $10::timestamptz, $11,
               $12::timestamptz, $11, case when $7 = 'archived' then $12::timestamptz else null end)
       on conflict (organization_id, space_id, namespace, resource_id) do update set
         name = excluded.name, status = excluded.status, revision = platform_resources.revision + 1,
         body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by,
         archived_at = excluded.archived_at
       returning *`,
      [tenant.organizationId, tenant.spaceId, record.namespace, resourceId, MATERIALIZATION_FAILURE_REVIEW_KIND,
        name, status, serializedPayload.json, record.recordId, record.createdAt,
        typeof payload.actor === "string" ? payload.actor : null, record.updatedAt]
    );
  if (result.rowCount !== 1) throw new PlatformPersistenceConflictError();
  await client.query(
    `insert into platform_resource_versions
       (organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
        schema_version, body, metadata, change_kind, changed_at, changed_by)
     select organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
            schema_version, body, metadata, case when revision = 1 then 'created' else 'updated' end,
            updated_at, updated_by
     from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
     on conflict (organization_id, space_id, namespace, resource_id, revision) do nothing`,
    [tenant.organizationId, tenant.spaceId, record.namespace, resourceId]
  );
}

function mapPostgresRecord<T>(row: PlatformPersistenceRecordRow<T>): PlatformPersistenceRecord<T> {
  return {
    namespace: row.namespace,
    area: row.area,
    recordType: row.record_type,
    recordId: row.record_id,
    organizationId: row.organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    payload: row.payload,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.cursor_updated_at ? { [persistenceRecordCursorTimestamp]: row.cursor_updated_at } : {})
  };
}
