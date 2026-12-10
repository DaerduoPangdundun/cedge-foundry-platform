import pg from "pg";
import type {
  PlatformPersistenceEvent,
  PlatformPersistenceEventQuery,
  PlatformPersistenceStoredEvent,
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionQuery
} from "../platform_persistence_primitives.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  platformTenantScope
} from "../../../platform/tenancy/platform_tenant_scope.js";
import {
  appendTransactionSql,
  iso,
  persistenceTransactionContentMatches
} from "./platform_persistence_postgres_model.js";
import { incrementPostgresEventSummary } from "./platform_persistence_postgres_generic_summary.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "./platform_persistence_postgres_tenant.js";
import { decodePersistenceEventCursor, persistenceRecordCursorTimestamp } from "../platform_persistence_helpers.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "./platform_persistence_postgres_jsonb_batches.js";
import {
  encodedPostgresJsonbPayload,
  type EncodedPostgresJsonbPayload
} from "./platform_persistence_postgres_content_addressed_jsonb.js";

type PlatformPersistenceTransactionRow<T> = pg.QueryResultRow & {
  transaction_seq: string | number;
  namespace: string;
  area: string;
  stream: string;
  transaction_id: string;
  transaction_type: PlatformPersistenceTransaction["transactionType"];
  subject_id: string | null;
  organization_id?: string;
  space_id?: string;
  payload: T;
  created_at: Date | string;
  created_by: string | null;
};

type PlatformPersistenceEventRow = pg.QueryResultRow & {
  event_id: string | number;
  organization_id: string;
  space_id: string;
  namespace: string;
  area: string;
  event_type: string;
  record_id: string | null;
  payload: Record<string, unknown>;
  created_at: Date | string;
  cursor_created_at?: string;
};

async function ensurePostgresTransactionPayload(
  client: pg.PoolClient,
  tenant: ReturnType<typeof platformTenantScope>,
  namespace: string,
  payload: EncodedPostgresJsonbPayload
): Promise<void> {
  const result = await client.query(
    `insert into platform_transaction_payload_blobs
      (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
     values ($1, $2, $3, $4, $5::jsonb, $6)
     on conflict (organization_id, space_id, namespace, payload_digest)
     do update set logical_bytes = platform_transaction_payload_blobs.logical_bytes
       where platform_transaction_payload_blobs.payload = excluded.payload
         and platform_transaction_payload_blobs.foundry_config_fragment_digest is not distinct from excluded.foundry_config_fragment_digest
     returning payload_digest`,
    [tenant.organizationId, tenant.spaceId, namespace, payload.digest, payload.json, payload.logicalBytes]
  );
  if (result.rowCount !== 1) {
    throw new Error(`Platform transaction payload digest collision for ${namespace}/${payload.digest}`);
  }
}

async function ensurePostgresTransactionPayloadBatch(client: pg.PoolClient, batchJson: string): Promise<void> {
  const result = await client.query(
    `with input_rows as (
       select rows.* from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text, space_id text, namespace text,
         payload jsonb, payload_digest text, payload_logical_bytes bigint
       )
     ), unique_payloads as (
       select distinct on (organization_id, space_id, namespace, payload_digest)
              organization_id, space_id, namespace, payload_digest,
              payload, payload_logical_bytes
       from input_rows
       order by organization_id, space_id, namespace, payload_digest
     ), persisted as (
       insert into platform_transaction_payload_blobs
         (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
       select organization_id, space_id, namespace, payload_digest, payload, payload_logical_bytes
       from unique_payloads
       on conflict (organization_id, space_id, namespace, payload_digest)
       do update set logical_bytes = platform_transaction_payload_blobs.logical_bytes
         where platform_transaction_payload_blobs.payload = excluded.payload
           and platform_transaction_payload_blobs.foundry_config_fragment_digest is not distinct from excluded.foundry_config_fragment_digest
       returning 1
     )
     select (select count(*)::integer from unique_payloads) as expected_payloads,
            (select count(*)::integer from persisted) as persisted_payloads`,
    [batchJson]
  );
  const expectedPayloads = Number(result.rows[0]?.expected_payloads ?? 0);
  const persistedPayloads = Number(result.rows[0]?.persisted_payloads ?? 0);
  if (persistedPayloads !== expectedPayloads) {
    throw new Error("Platform transaction payload batch contains a digest collision");
  }
}

export async function appendPostgresEvent(
  client: pg.PoolClient,
  event: PlatformPersistenceEvent
): Promise<void> {
  const payload = serializedPostgresJsonbValue(event.payload, {
    valueLabel: `platform event ${event.namespace}/${event.area}/${event.eventType}`
  });
  const tenant = await setPostgresTenantContext(client, event);
  const createdAt = new Date().toISOString();
  await client.query(
    `insert into platform_events (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)`,
    [
      tenant.organizationId,
      tenant.spaceId,
      event.namespace,
      event.area,
      event.eventType,
      event.recordId ?? null,
      payload.json,
      createdAt
    ]
  );
  await incrementPostgresEventSummary(client, [
    {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      namespace: event.namespace,
      area: event.area,
      eventType: event.eventType,
      events: 1,
      latestCreatedAt: createdAt
    }
  ]);
}

export async function appendPostgresEvents(
  client: pg.PoolClient,
  events: PlatformPersistenceEvent[]
): Promise<void> {
  if (!events.length) return;
  await setPostgresTenantContext(client, events[0]);
  const createdAt = new Date().toISOString();
  const increments = new Map<string, {
    organizationId: string;
    spaceId: string;
    namespace: string;
    area: string;
    eventType: string;
    events: number;
    latestCreatedAt: string;
  }>();
  for (const batch of serializedPostgresJsonbBatches(events, (event) => {
    const eventTenant = platformTenantScope(event);
    const summaryKey = [
      eventTenant.organizationId,
      eventTenant.spaceId,
      event.namespace,
      event.area,
      event.eventType
    ].join("\u0000");
    const summary = increments.get(summaryKey);
    if (summary) {
      summary.events += 1;
    } else {
      increments.set(summaryKey, {
        organizationId: eventTenant.organizationId,
        spaceId: eventTenant.spaceId,
        namespace: event.namespace,
        area: event.area,
        eventType: event.eventType,
        events: 1,
        latestCreatedAt: createdAt
      });
    }
    return {
      organization_id: eventTenant.organizationId,
      space_id: eventTenant.spaceId,
      namespace: event.namespace,
      area: event.area,
      event_type: event.eventType,
      record_id: event.recordId ?? null,
      payload: event.payload,
      created_at: createdAt
    };
  }, {
    rowLabel: (row) => `${row.namespace}/${row.area}/${row.event_type}/${row.record_id ?? "<none>"}`
  })) {
    await client.query(
      `insert into platform_events (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.area, rows.event_type, rows.record_id, rows.payload, rows.created_at
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         area text,
         event_type text,
         record_id text,
         payload jsonb,
         created_at timestamptz
       )`,
      [batch.json]
    );
  }
  await incrementPostgresEventSummary(client, increments.values());
}

export async function listPostgresEvents(
  pool: pg.Pool,
  query: PlatformPersistenceEventQuery
): Promise<PlatformPersistenceStoredEvent[]> {
  const tenant = platformTenantScope(query);
  const limit = Math.max(1, Math.min(Math.floor(query.limit ?? 100), 500));
  const where = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3",
    "area = $4"
  ];
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, query.namespace, query.area];
  const cursor = decodePersistenceEventCursor(query.cursor);
  if (query.recordId) {
    params.push(query.recordId);
    where.push(`record_id = $${params.length}`);
  }
  if (query.createdAtFrom) {
    params.push(query.createdAtFrom);
    where.push(`created_at >= $${params.length}::timestamptz`);
  }
  if (query.createdAtTo) {
    params.push(query.createdAtTo);
    where.push(`created_at <= $${params.length}::timestamptz`);
  }
  if (cursor) {
    params.push(cursor.createdAt, cursor.eventId);
    where.push(`(created_at < $${params.length - 1}::timestamptz or (created_at = $${params.length - 1}::timestamptz and event_id < $${params.length}))`);
  }
  const eventTypes = [...new Set(query.eventTypes?.filter(Boolean) ?? [])].slice(0, 50);
  if (eventTypes.length) {
    params.push(eventTypes);
    where.push(`event_type = any($${params.length}::text[])`);
  }
  for (const filter of query.payloadTextFilters ?? []) {
    if (!filter.path.length || filter.path.length > 16) throw new Error("invalid platform event payload filter path");
    params.push(serializedPostgresJsonbValue(
      nestedTextPayload(filter.path, filter.equals),
      { valueLabel: "platform event payload filter" }
    ).json);
    where.push(`payload @> $${params.length}::jsonb`);
  }
  params.push(limit);
  const result = await queryPostgresTenant<PlatformPersistenceEventRow>(
    pool,
    tenant,
    `select event_id, organization_id, space_id, namespace, area, event_type, record_id, payload, created_at,
       to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_created_at
     from platform_events
     where ${where.join(" and ")}
     order by created_at desc, event_id desc
     limit $${params.length}`,
    params
  );
  return result.rows.map((row) => ({
    eventId: String(row.event_id),
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    area: row.area,
    eventType: row.event_type,
    ...(row.record_id ? { recordId: row.record_id } : {}),
    payload: row.payload,
    createdAt: iso(row.created_at),
    ...(row.cursor_created_at ? { [persistenceRecordCursorTimestamp]: row.cursor_created_at } : {})
  }));
}

function nestedTextPayload(path: string[], value: string): Record<string, unknown> {
  return path.reduceRight<Record<string, unknown>>((nested, key, index) => ({ [key]: index === path.length - 1 ? value : nested }), {});
}

export async function appendPostgresTransaction<T>(
  client: pg.PoolClient,
  transaction: PlatformPersistenceTransaction<T>
): Promise<PlatformPersistenceTransaction<T>> {
  const payload = encodedPostgresJsonbPayload(
    transaction.payload,
    `platform transaction ${transaction.namespace}/${transaction.area}/${transaction.stream}/${transaction.transactionId}`
  );
  const tenant = await setPostgresTenantContext(client, transaction);
  await ensurePostgresTransactionPayload(client, tenant, transaction.namespace, payload);
  const result = await client.query<PlatformPersistenceTransactionRow<T>>(
    appendTransactionSql(),
    [
      tenant.organizationId,
      tenant.spaceId,
      transaction.namespace,
      transaction.area,
      transaction.stream,
      transaction.transactionId,
      transaction.transactionType,
      transaction.subjectId ?? null,
      payload.json,
      transaction.createdAt,
      transaction.createdBy ?? null,
      payload.digest
    ]
  );
  const saved = mapPostgresTransaction<T>(result.rows[0]);
  if (!persistenceTransactionContentMatches(saved, transaction)) {
    throw new Error(`Conflicting platform transaction id for ${transaction.namespace}/${transaction.area}/${transaction.stream}/${transaction.transactionId}`);
  }
  return saved;
}

export async function listPostgresTransactions<T>(
  pool: pg.Pool,
  query: PlatformPersistenceTransactionQuery
): Promise<Array<PlatformPersistenceTransaction<T>>> {
  const limit = Math.max(1, Math.min(query.limit ?? 100, 1000));
  const afterSeq = Math.max(0, query.afterSeq ?? 0);
  const tenant = platformTenantScope(query);
  const where = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3",
    "area = $4",
    "stream = $5",
    "transaction_seq > $6"
  ];
  const params: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    query.namespace,
    query.area,
    query.stream,
    afterSeq
  ];
  if (query.transactionId) {
    params.push(query.transactionId);
    where.push(`transaction_id = $${params.length}`);
  }
  if (query.subjectId) {
    params.push(query.subjectId);
    where.push(`subject_id = $${params.length}`);
  }
  params.push(limit);
  const result = await queryPostgresTenant<PlatformPersistenceTransactionRow<T>>(
    pool,
    tenant,
    `select transaction_seq, organization_id, space_id, namespace, area, stream, transaction_id,
            transaction_type, subject_id, payload, created_at, created_by
     from ${query.transactionId ? "platform_transaction_receipts" : "platform_transaction_records"}
     where ${where.join(" and ")}
     order by transaction_seq asc
     limit $${params.length}`,
    params
  );
  return result.rows.map((row) => mapPostgresTransaction<T>(row));
}

export async function appendPostgresTransactions<T>(
  client: pg.PoolClient,
  transactions: Array<PlatformPersistenceTransaction<T>>
): Promise<Array<PlatformPersistenceTransaction<T>>> {
  if (!transactions.length) return [];
  await setPostgresTenantContext(client, transactions[0]);
  const savedTransactions: Array<PlatformPersistenceTransaction<T>> = [];
  for (const batch of serializedPostgresJsonbBatches(transactions, (transaction, index) => {
    const transactionTenant = platformTenantScope(transaction);
    const payload = encodedPostgresJsonbPayload(
      transaction.payload,
      `platform transaction ${transaction.namespace}/${transaction.area}/${transaction.stream}/${transaction.transactionId}`
    );
    return {
      request_ordinal: index + 1,
      organization_id: transactionTenant.organizationId,
      space_id: transactionTenant.spaceId,
      namespace: transaction.namespace,
      area: transaction.area,
      stream: transaction.stream,
      transaction_id: transaction.transactionId,
      transaction_type: transaction.transactionType,
      subject_id: transaction.subjectId ?? null,
      payload: transaction.payload,
      payload_digest: payload.digest,
      payload_logical_bytes: payload.logicalBytes,
      created_at: transaction.createdAt,
      created_by: transaction.createdBy ?? null
    };
  }, {
    rowLabel: (row) => `${row.namespace}/${row.area}/${row.stream}/${row.transaction_id}`
  })) {
    await ensurePostgresTransactionPayloadBatch(client, batch.json);
    const result = await client.query<PlatformPersistenceTransactionRow<T> & { request_ordinal: string | number }>(
      `with raw_requested as (
         select rows.request_ordinal,
                rows.organization_id,
                rows.space_id,
                rows.namespace,
                rows.area,
                rows.stream,
                rows.transaction_id,
                rows.transaction_type,
                rows.subject_id,
                rows.payload,
                rows.payload_digest,
                rows.payload_logical_bytes,
                rows.created_at::timestamptz as created_at,
                rows.created_by
         from jsonb_to_recordset($1::jsonb) as rows(
           request_ordinal integer,
           organization_id text,
           space_id text,
           namespace text,
           area text,
           stream text,
           transaction_id text,
           transaction_type text,
           subject_id text,
           payload jsonb,
           payload_digest text,
           payload_logical_bytes bigint,
           created_at text,
           created_by text
         )
       ),
       requested as (
         select raw_requested.request_ordinal,
                row_number() over (
                  partition by raw_requested.organization_id, raw_requested.space_id,
                               raw_requested.namespace, raw_requested.area,
                               raw_requested.stream, raw_requested.transaction_id
                  order by raw_requested.request_ordinal
                ) as request_rank,
                nextval(pg_get_serial_sequence('platform_transactions', 'transaction_seq')) as transaction_seq,
                raw_requested.organization_id,
                raw_requested.space_id,
                raw_requested.namespace,
                raw_requested.area,
                raw_requested.stream,
                raw_requested.transaction_id,
                raw_requested.transaction_type,
                raw_requested.subject_id,
                raw_requested.payload,
                raw_requested.payload_digest,
                raw_requested.payload_logical_bytes,
                raw_requested.created_at,
                raw_requested.created_by
         from raw_requested
       ),
       claimed as (
         insert into platform_transaction_idempotency
           (organization_id, space_id, namespace, area, stream, transaction_id,
            transaction_seq, ledger_created_at, requested_created_at,
            transaction_type, subject_id, payload_digest, ledger_created_by)
         select requested.organization_id, requested.space_id, requested.namespace,
                requested.area, requested.stream, requested.transaction_id,
                requested.transaction_seq, requested.created_at, requested.created_at,
                requested.transaction_type, requested.subject_id, requested.payload_digest, requested.created_by
         from requested
         join platform_transaction_payload_records payload_blob using (organization_id, space_id, namespace, payload_digest)
         where request_rank = 1
           and payload_blob.payload = requested.payload
         on conflict (organization_id, space_id, namespace, area, stream, transaction_id) do nothing
         returning organization_id, space_id, namespace, area, stream, transaction_id,
                   transaction_seq, ledger_created_at
       ),
       inserted as (
         insert into platform_transactions
           (organization_id, space_id, namespace, area, stream, transaction_id, transaction_type,
            subject_id, payload, payload_digest, created_at, created_by, transaction_seq)
         select requested.organization_id, requested.space_id, requested.namespace, requested.area,
                requested.stream, requested.transaction_id, requested.transaction_type, requested.subject_id,
                null, requested.payload_digest, claimed.ledger_created_at, requested.created_by, claimed.transaction_seq
         from requested
         join claimed using (organization_id, space_id, namespace, area, stream, transaction_id)
         where requested.request_rank = 1
         returning transaction_seq, organization_id, space_id, namespace, area, stream, transaction_id,
                  transaction_type, subject_id, payload_digest, created_at, created_by
       ),
       saved_rows as materialized (
         select requested.request_ordinal,
              saved.transaction_seq,
              saved.organization_id,
              saved.space_id,
              saved.namespace,
              saved.area,
              saved.stream,
              saved.transaction_id,
              saved.transaction_type,
              saved.subject_id,
              saved.payload,
              saved.created_at,
              saved.created_by
       from requested
       join lateral (
         select inserted.transaction_seq, inserted.organization_id, inserted.space_id, inserted.namespace,
                inserted.area, inserted.stream, inserted.transaction_id, inserted.transaction_type,
                inserted.subject_id, requested.payload, inserted.created_at, inserted.created_by
         from inserted
         where inserted.organization_id = requested.organization_id
           and inserted.space_id = requested.space_id
           and inserted.namespace = requested.namespace
           and inserted.area = requested.area
           and inserted.stream = requested.stream
           and inserted.transaction_id = requested.transaction_id
         union all
         select receipt.transaction_seq, receipt.organization_id, receipt.space_id, receipt.namespace,
                receipt.area, receipt.stream, receipt.transaction_id, receipt.transaction_type,
                receipt.subject_id, receipt.payload, receipt.created_at, receipt.created_by
         from platform_transaction_receipts receipt
         where receipt.organization_id = requested.organization_id
           and receipt.space_id = requested.space_id
           and receipt.namespace = requested.namespace
           and receipt.area = requested.area
           and receipt.stream = requested.stream
           and receipt.transaction_id = requested.transaction_id
           and not exists (
             select 1
             from inserted
             where inserted.organization_id = requested.organization_id
               and inserted.space_id = requested.space_id
               and inserted.namespace = requested.namespace
               and inserted.area = requested.area
               and inserted.stream = requested.stream
               and inserted.transaction_id = requested.transaction_id
           )
         limit 1
         ) as saved on true
       ),
       projection_heads as (
         insert into platform_dataset_kernel_projection_heads
           (organization_id, space_id, namespace, dataset_id, transaction_seq,
            ledger_transaction_id, dataset, provider, dataset_transaction_id,
            row_event_count, projection_status, created_at, created_by)
         select distinct on (
                  organization_id, space_id, namespace, payload #>> '{dataset,datasetId}',
                  public.platform_dataset_kernel_dataset_scope(payload #> '{dataset}')
                )
                organization_id, space_id, namespace, payload #>> '{dataset,datasetId}', transaction_seq,
                transaction_id, payload #> '{dataset}', payload ->> 'provider',
                payload #>> '{transaction,transactionId}', (payload ->> 'rowEventCount')::bigint,
                payload ->> 'projectionStatus', created_at, created_by
         from saved_rows
         where area = 'dataset-kernel' and stream = 'write-projections'
         order by organization_id, space_id, namespace, payload #>> '{dataset,datasetId}',
                  public.platform_dataset_kernel_dataset_scope(payload #> '{dataset}'), transaction_seq desc
         on conflict (organization_id, space_id, namespace, dataset_id, dataset_scope)
         do update set transaction_seq = excluded.transaction_seq,
                       ledger_transaction_id = excluded.ledger_transaction_id,
                       dataset = excluded.dataset,
                       provider = excluded.provider,
                       dataset_transaction_id = excluded.dataset_transaction_id,
                       row_event_count = excluded.row_event_count,
                       projection_status = excluded.projection_status,
                       created_at = excluded.created_at,
                       created_by = excluded.created_by
         where excluded.transaction_seq > platform_dataset_kernel_projection_heads.transaction_seq
       )
       select request_ordinal, transaction_seq, organization_id, space_id, namespace, area, stream,
              transaction_id, transaction_type, subject_id, payload, created_at, created_by
       from saved_rows
       order by request_ordinal asc`,
      [batch.json]
    );
    if (result.rows.length !== batch.rowCount) {
      throw new Error(`Failed to persist ${batch.rowCount} platform transactions in a bulk append`);
    }
    const transactionOffset = savedTransactions.length;
    for (const [index, row] of result.rows.entries()) {
      const saved = mapPostgresTransaction<T>(row);
      const requested = transactions[transactionOffset + index];
      if (!requested || !persistenceTransactionContentMatches(saved, requested)) {
        throw new Error(`Conflicting platform transaction id for ${saved.namespace}/${saved.area}/${saved.stream}/${saved.transactionId}`);
      }
      savedTransactions.push(saved);
    }
  }
  return savedTransactions;
}

function mapPostgresTransaction<T>(row: PlatformPersistenceTransactionRow<T>): PlatformPersistenceTransaction<T> {
  return {
    transactionSeq: Number(row.transaction_seq),
    namespace: row.namespace,
    area: row.area,
    stream: row.stream,
    transactionId: row.transaction_id,
    transactionType: row.transaction_type,
    ...(row.subject_id ? { subjectId: row.subject_id } : {}),
    organizationId: row.organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    payload: row.payload,
    createdAt: iso(row.created_at),
    ...(row.created_by ? { createdBy: row.created_by } : {})
  };
}
