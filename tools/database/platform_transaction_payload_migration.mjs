import { createHash } from "node:crypto";

export function transactionPayloadDigest(payloadText) {
  return createHash("sha256").update(payloadText, "utf8").digest("hex");
}

const text = (value) => JSON.stringify(String(value));
const nullableText = (value) => value === null || value === undefined ? "null" : text(value);
const bigint = (value) => {
  const normalized = String(value);
  if (!/^\d+$/u.test(normalized)) throw new Error("transaction_seq must be a nonnegative bigint");
  return normalized;
};

export function transactionPayloadMigrationBatchJson(rows) {
  return `[${rows.map((row) => `{
    "transaction_seq":${bigint(row.transaction_seq)},
    "organization_id":${text(row.organization_id)},
    "space_id":${text(row.space_id)},
    "namespace":${text(row.namespace)},
    "area":${text(row.area)},
    "stream":${text(row.stream)},
    "transaction_id":${text(row.transaction_id)},
    "transaction_type":${text(row.transaction_type)},
    "subject_id":${nullableText(row.subject_id)},
    "payload_digest":${text(row.payload_digest)},
    "logical_bytes":${Number(row.logical_bytes)},
    "payload":${row.payload_text},
    "created_at":${text(row.created_at)},
    "created_by":${nullableText(row.created_by)}
  }`).join(",")}]`;
}

export const TRANSACTION_PAYLOAD_ROW_DEFINITION = [
  "transaction_seq bigint",
  "organization_id text",
  "space_id text",
  "namespace text",
  "area text",
  "stream text",
  "transaction_id text",
  "transaction_type text",
  "subject_id text",
  "payload_digest text",
  "logical_bytes bigint",
  "payload jsonb",
  "created_at timestamptz",
  "created_by text"
].join(", ");

const DATASET_KERNEL_PROJECTION_SHAPE_SQL = `
      nullif(records.payload #>> '{dataset,datasetId}', '') is not null
      and nullif(records.payload #>> '{transaction,transactionId}', '') is not null
      and nullif(records.payload ->> 'provider', '') is not null
      and records.payload ->> 'rowEventCount' ~ '^[0-9]+$'
      and records.payload ->> 'projectionStatus' in ('ready', 'blocked')
      and jsonb_typeof(records.payload #> '{dataset}') = 'object'`;

export function transactionProjectionHeadReconcileSql() {
  return `with sized as materialized (
    select records.transaction_seq, records.created_at, records.organization_id,
           records.space_id, records.namespace, records.transaction_id,
           records.payload, records.created_by,
           octet_length((records.payload #> '{dataset}')::text)::bigint as logical_bytes
    from platform_transaction_records records
    where records.area = 'dataset-kernel'
      and records.stream = 'write-projections'
      and ($1::bigint is null or (records.transaction_seq, records.created_at) > ($1::bigint, $2::timestamptz))
      and ${DATASET_KERNEL_PROJECTION_SHAPE_SQL}
    order by records.transaction_seq, records.created_at
    limit $3
  ), budgeted as (
    select sized.*,
           row_number() over (order by transaction_seq, created_at) as ordinal,
           sum(logical_bytes) over (order by transaction_seq, created_at) as running_bytes
    from sized
  ), selected as materialized (
    select * from budgeted where running_bytes <= $4 or ordinal = 1
  ), advanced_heads as (
    insert into platform_dataset_kernel_projection_heads
      (organization_id, space_id, namespace, dataset_id, transaction_seq,
       ledger_transaction_id, dataset, provider, dataset_transaction_id,
       row_event_count, projection_status, created_at, created_by)
    select organization_id, space_id, namespace,
           payload #>> '{dataset,datasetId}', transaction_seq, transaction_id,
           payload #> '{dataset}', payload ->> 'provider',
           payload #>> '{transaction,transactionId}',
           (payload ->> 'rowEventCount')::bigint,
           payload ->> 'projectionStatus', created_at, created_by
    from selected
    on conflict (organization_id, space_id, namespace, dataset_id)
    do update set
      transaction_seq = excluded.transaction_seq,
      ledger_transaction_id = excluded.ledger_transaction_id,
      dataset = excluded.dataset,
      provider = excluded.provider,
      dataset_transaction_id = excluded.dataset_transaction_id,
      row_event_count = excluded.row_event_count,
      projection_status = excluded.projection_status,
      created_at = excluded.created_at,
      created_by = excluded.created_by
    where excluded.transaction_seq > platform_dataset_kernel_projection_heads.transaction_seq
    returning 1
  )
  select count(*)::integer as processed_rows,
         coalesce(sum(logical_bytes), 0)::bigint as processed_logical_bytes,
         max(transaction_seq)::text as cursor_transaction_seq,
         max(created_at) filter (
           where transaction_seq = (select max(transaction_seq) from selected)
         ) as cursor_created_at,
         (select count(*)::integer from advanced_heads) as advanced_heads
  from selected`;
}

export function transactionProjectionHeadGapSql() {
  return `select count(*)::bigint as uncovered_rows
    from platform_transaction_records records
    where records.area = 'dataset-kernel'
      and records.stream = 'write-projections'
      and ${DATASET_KERNEL_PROJECTION_SHAPE_SQL}
      and not exists (
        select 1
        from platform_dataset_kernel_projection_heads heads
        where heads.organization_id = records.organization_id
          and heads.space_id = records.space_id
          and heads.namespace = records.namespace
          and heads.dataset_id = records.payload #>> '{dataset,datasetId}'
          and heads.transaction_seq >= records.transaction_seq
      )`;
}

export function transactionPayloadSelectSql() {
  return `with sized as materialized (
    select transaction_seq, created_at, octet_length(payload::text)::bigint as logical_bytes
    from platform_transactions
    where payload is not null
      and ($1::bigint is null or (transaction_seq, created_at) > ($1::bigint, $2::timestamptz))
    order by transaction_seq, created_at
    limit $3
  ), budgeted as (
    select sized.*,
           row_number() over (order by transaction_seq, created_at) as ordinal,
           sum(logical_bytes) over (order by transaction_seq, created_at) as running_bytes
    from sized
  )
  select transactions.transaction_seq, transactions.organization_id, transactions.space_id,
         transactions.namespace, transactions.area, transactions.stream,
         transactions.transaction_id, transactions.transaction_type, transactions.subject_id,
         transactions.payload::text as payload_text, budgeted.logical_bytes,
         transactions.created_at, transactions.created_by
  from platform_transactions transactions
  join budgeted
    on budgeted.transaction_seq = transactions.transaction_seq
   and budgeted.created_at = transactions.created_at
  where budgeted.running_bytes <= $4 or budgeted.ordinal = 1
  order by transactions.transaction_seq, transactions.created_at
  for update of transactions`;
}

export function transactionPayloadInsertSql() {
  return `with input_rows as (
    select rows.* from jsonb_to_recordset($1::jsonb) as rows(${TRANSACTION_PAYLOAD_ROW_DEFINITION})
  ), unique_payloads as (
    select distinct on (organization_id, space_id, namespace, payload_digest)
           organization_id, space_id, namespace, payload_digest, payload, logical_bytes
    from input_rows
    order by organization_id, space_id, namespace, payload_digest
  )
  insert into platform_transaction_payload_blobs
    (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
  select organization_id, space_id, namespace, payload_digest, payload, logical_bytes
  from unique_payloads
  on conflict (organization_id, space_id, namespace, payload_digest) do nothing`;
}

export function transactionPayloadUpdateSql() {
  return `with input_rows as (
    select rows.* from jsonb_to_recordset($1::jsonb) as rows(${TRANSACTION_PAYLOAD_ROW_DEFINITION})
  ), verified as (
    select input.*
    from input_rows input
    join platform_transaction_payload_blobs payloads
      on payloads.organization_id = input.organization_id
     and payloads.space_id = input.space_id
     and payloads.namespace = input.namespace
     and payloads.payload_digest = input.payload_digest
     and payloads.payload = input.payload
  ), updated_receipts as (
    insert into platform_transaction_idempotency
      (organization_id, space_id, namespace, area, stream, transaction_id,
       transaction_seq, ledger_created_at, requested_created_at,
       transaction_type, subject_id, payload_digest, ledger_created_by)
    select input.organization_id, input.space_id, input.namespace, input.area,
           input.stream, input.transaction_id, input.transaction_seq,
           input.created_at, input.created_at, input.transaction_type,
           input.subject_id, input.payload_digest, input.created_by
    from verified input
    on conflict (organization_id, space_id, namespace, area, stream, transaction_id)
    do update
       set transaction_type = excluded.transaction_type,
           subject_id = excluded.subject_id,
           payload_digest = excluded.payload_digest,
           ledger_created_by = excluded.ledger_created_by
     where platform_transaction_idempotency.transaction_seq = excluded.transaction_seq
       and platform_transaction_idempotency.ledger_created_at = excluded.ledger_created_at
       and (
         platform_transaction_idempotency.payload_digest is null
         or (
           platform_transaction_idempotency.payload_digest = excluded.payload_digest
           and platform_transaction_idempotency.transaction_type = excluded.transaction_type
           and platform_transaction_idempotency.subject_id is not distinct from excluded.subject_id
           and platform_transaction_idempotency.ledger_created_by is not distinct from excluded.ledger_created_by
         )
       )
    returning organization_id, space_id, namespace, area, stream, transaction_id,
              transaction_seq, ledger_created_at, transaction_type, subject_id,
              payload_digest, ledger_created_by
  ), updated_projection_heads as (
    insert into platform_dataset_kernel_projection_heads
      (organization_id, space_id, namespace, dataset_id, transaction_seq,
       ledger_transaction_id, dataset, provider, dataset_transaction_id,
       row_event_count, projection_status, created_at, created_by)
    select input.organization_id, input.space_id, input.namespace,
           input.payload #>> '{dataset,datasetId}', input.transaction_seq,
           input.transaction_id, input.payload #> '{dataset}',
           input.payload ->> 'provider',
           input.payload #>> '{transaction,transactionId}',
           (input.payload ->> 'rowEventCount')::bigint,
           input.payload ->> 'projectionStatus', input.created_at, input.created_by
    from verified input
    where input.area = 'dataset-kernel'
      and input.stream = 'write-projections'
      and nullif(input.payload #>> '{dataset,datasetId}', '') is not null
      and nullif(input.payload #>> '{transaction,transactionId}', '') is not null
      and nullif(input.payload ->> 'provider', '') is not null
      and input.payload ->> 'rowEventCount' ~ '^[0-9]+$'
      and input.payload ->> 'projectionStatus' in ('ready', 'blocked')
      and jsonb_typeof(input.payload #> '{dataset}') = 'object'
    on conflict (organization_id, space_id, namespace, dataset_id)
    do update set
      transaction_seq = excluded.transaction_seq,
      ledger_transaction_id = excluded.ledger_transaction_id,
      dataset = excluded.dataset,
      provider = excluded.provider,
      dataset_transaction_id = excluded.dataset_transaction_id,
      row_event_count = excluded.row_event_count,
      projection_status = excluded.projection_status,
      created_at = excluded.created_at,
      created_by = excluded.created_by
    where excluded.transaction_seq > platform_dataset_kernel_projection_heads.transaction_seq
    returning 1
  ), updated_transactions as (
    update platform_transactions transactions
       set payload = null, payload_digest = input.payload_digest
      from verified input
      join updated_receipts receipts
        on receipts.organization_id = input.organization_id
       and receipts.space_id = input.space_id
       and receipts.namespace = input.namespace
       and receipts.area = input.area
       and receipts.stream = input.stream
       and receipts.transaction_id = input.transaction_id
       and receipts.transaction_seq = input.transaction_seq
       and receipts.ledger_created_at = input.created_at
       and receipts.transaction_type = input.transaction_type
       and receipts.subject_id is not distinct from input.subject_id
       and receipts.payload_digest = input.payload_digest
       and receipts.ledger_created_by is not distinct from input.created_by
     where transactions.transaction_seq = input.transaction_seq
       and transactions.created_at = input.created_at
       and transactions.organization_id = input.organization_id
       and transactions.space_id = input.space_id
       and transactions.namespace = input.namespace
       and transactions.payload_digest is null
       and transactions.payload = input.payload
    returning 1
  )
  select (select count(*)::integer from updated_transactions) as updated_transactions,
         (select count(*)::integer from updated_receipts) as updated_receipts,
         (select count(*)::integer from updated_projection_heads) as updated_projection_heads`;
}

const TRANSACTION_RECEIPT_MATCH_SQL = `
      receipts.transaction_seq = transactions.transaction_seq
      and receipts.ledger_created_at = transactions.created_at
      and receipts.transaction_type is not distinct from transactions.transaction_type
      and receipts.subject_id is not distinct from transactions.subject_id
      and receipts.payload_digest is not null
      and receipts.payload_digest = transactions.payload_digest
      and receipts.ledger_created_by is not distinct from transactions.created_by`;

export function transactionReceiptReconcileSql() {
  return `with candidates as materialized (
    select transactions.transaction_seq, transactions.created_at,
           transactions.organization_id, transactions.space_id, transactions.namespace,
           transactions.area, transactions.stream, transactions.transaction_id,
           transactions.transaction_type, transactions.subject_id,
           transactions.payload_digest, transactions.created_by
    from platform_transactions transactions
    left join platform_transaction_idempotency receipts
      on receipts.organization_id = transactions.organization_id
     and receipts.space_id = transactions.space_id
     and receipts.namespace = transactions.namespace
     and receipts.area = transactions.area
     and receipts.stream = transactions.stream
     and receipts.transaction_id = transactions.transaction_id
    where transactions.payload is null
      and transactions.payload_digest is not null
      and ($1::bigint is null or (transactions.transaction_seq, transactions.created_at) > ($1::bigint, $2::timestamptz))
      and (receipts.transaction_id is null or not (${TRANSACTION_RECEIPT_MATCH_SQL}))
    order by transactions.transaction_seq, transactions.created_at
    limit $3
    for update of transactions
  ), reconciled as (
    insert into platform_transaction_idempotency
      (organization_id, space_id, namespace, area, stream, transaction_id,
       transaction_seq, ledger_created_at, requested_created_at,
       transaction_type, subject_id, payload_digest, ledger_created_by)
    select organization_id, space_id, namespace, area, stream, transaction_id,
           transaction_seq, created_at, created_at,
           transaction_type, subject_id, payload_digest, created_by
    from candidates
    on conflict (organization_id, space_id, namespace, area, stream, transaction_id)
    do update
       set transaction_type = excluded.transaction_type,
           subject_id = excluded.subject_id,
           payload_digest = excluded.payload_digest,
           ledger_created_by = excluded.ledger_created_by
     where platform_transaction_idempotency.transaction_seq = excluded.transaction_seq
       and platform_transaction_idempotency.ledger_created_at = excluded.ledger_created_at
       and (
         platform_transaction_idempotency.payload_digest is null
         or (
           platform_transaction_idempotency.payload_digest = excluded.payload_digest
           and platform_transaction_idempotency.transaction_type = excluded.transaction_type
           and platform_transaction_idempotency.subject_id is not distinct from excluded.subject_id
           and platform_transaction_idempotency.ledger_created_by is not distinct from excluded.ledger_created_by
         )
       )
    returning 1
  )
  select count(*)::integer as candidate_rows,
         (select count(*)::integer from reconciled) as reconciled_rows,
         max(transaction_seq)::text as cursor_transaction_seq,
         max(created_at) filter (
           where transaction_seq = (select max(transaction_seq) from candidates)
         ) as cursor_created_at
  from candidates`;
}

export function transactionReceiptGapSql() {
  return `select count(*)::bigint as receipt_gaps
    from platform_transactions transactions
    left join platform_transaction_idempotency receipts
      on receipts.organization_id = transactions.organization_id
     and receipts.space_id = transactions.space_id
     and receipts.namespace = transactions.namespace
     and receipts.area = transactions.area
     and receipts.stream = transactions.stream
     and receipts.transaction_id = transactions.transaction_id
    where receipts.transaction_id is null or not (${TRANSACTION_RECEIPT_MATCH_SQL})`;
}

export function transactionDuplicateIdempotencyKeySql() {
  return `select count(*)::bigint as duplicate_key_groups,
                coalesce(sum(duplicate_rows - 1), 0)::bigint as duplicate_rows
    from (
      select count(*)::bigint as duplicate_rows
      from platform_transactions
      group by organization_id, space_id, namespace, area, stream, transaction_id
      having count(*) > 1
    ) duplicates`;
}
