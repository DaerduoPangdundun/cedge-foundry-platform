import type {
  WorkflowLineageBranchState,
  WorkflowLineageRelationshipRecord
} from "#shared/workflow-lineage";
import type {
  PlatformPersistenceStatus,
  PlatformPersistenceTransaction
} from "../platform_persistence_primitives.js";

export const POSTGRES_WRITE_BATCH_LOCK_TIMEOUT_MS = 5000;
export const POSTGRES_WRITE_BATCH_IDLE_TRANSACTION_TIMEOUT_MS = 15000;
export const POSTGRES_PROJECTION_BATCH_DEFAULT_LIMIT = 100;
export const POSTGRES_PROJECTION_BATCH_MAX_LIMIT = 1000;

export function writeBatchTransactionGuardStatements(): string[] {
  return [
    `set local lock_timeout = '${POSTGRES_WRITE_BATCH_LOCK_TIMEOUT_MS}ms'`,
    `set local idle_in_transaction_session_timeout = '${POSTGRES_WRITE_BATCH_IDLE_TRANSACTION_TIMEOUT_MS}ms'`
  ];
}

export function projectionBatchLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value as number) : POSTGRES_PROJECTION_BATCH_DEFAULT_LIMIT, POSTGRES_PROJECTION_BATCH_MAX_LIMIT));
}

export function appendTransactionSql(): string {
  return `with requested as (
          select nextval(pg_get_serial_sequence('platform_transactions', 'transaction_seq')) as transaction_seq,
                 $1::text as organization_id,
                 $2::text as space_id,
                 $3::text as namespace,
                 $4::text as area,
                 $5::text as stream,
                 $6::text as transaction_id,
                 $7::text as transaction_type,
                 $8::text as subject_id,
                 $9::jsonb as payload,
                 $12::text as payload_digest,
                 $10::timestamptz as created_at,
                 $11::text as created_by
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
          where payload_blob.payload = requested.payload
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
          returning transaction_seq, organization_id, space_id, namespace, area, stream, transaction_id,
                    transaction_type, subject_id, payload_digest, created_at, created_by
        ),
        saved as materialized (
          select inserted.transaction_seq, inserted.organization_id, inserted.space_id, inserted.namespace,
                 inserted.area, inserted.stream, inserted.transaction_id, inserted.transaction_type,
                 inserted.subject_id, requested.payload, inserted.created_at, inserted.created_by
          from inserted
          join requested using (organization_id, space_id, namespace, area, stream, transaction_id)
          union all
          select receipt.transaction_seq, receipt.organization_id, receipt.space_id, receipt.namespace,
                 receipt.area, receipt.stream, receipt.transaction_id, receipt.transaction_type,
                 receipt.subject_id, receipt.payload, receipt.created_at, receipt.created_by
          from platform_transaction_receipts receipt
          where receipt.organization_id = $1 and receipt.space_id = $2 and receipt.namespace = $3
            and receipt.area = $4 and receipt.stream = $5 and receipt.transaction_id = $6
            and not exists (select 1 from inserted)
          limit 1
        ),
        projection_head as (
          insert into platform_dataset_kernel_projection_heads
            (organization_id, space_id, namespace, dataset_id, transaction_seq,
             ledger_transaction_id, dataset, provider, dataset_transaction_id,
             row_event_count, projection_status, created_at, created_by)
          select organization_id, space_id, namespace, payload #>> '{dataset,datasetId}', transaction_seq,
                 transaction_id, payload #> '{dataset}', payload ->> 'provider',
                 payload #>> '{transaction,transactionId}', (payload ->> 'rowEventCount')::bigint,
                 payload ->> 'projectionStatus', created_at, created_by
          from saved
          where area = 'dataset-kernel' and stream = 'write-projections'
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
        select transaction_seq, organization_id, space_id, namespace, area, stream, transaction_id,
               transaction_type, subject_id, payload, created_at, created_by
        from saved`;
}

export function setProjectionCheckpointSql(): string {
  return `insert into platform_projection_checkpoints
        (organization_id, space_id, namespace, area, projection_id, stream, checkpoint_seq,
         snapshot_transaction_id, snapshot_at, state, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::jsonb, $11::timestamptz)
       on conflict (organization_id, space_id, namespace, area, projection_id, stream)
       do update set checkpoint_seq = excluded.checkpoint_seq,
                     snapshot_transaction_id = excluded.snapshot_transaction_id,
                     snapshot_at = excluded.snapshot_at,
                     state = excluded.state,
                     updated_at = excluded.updated_at
       where platform_projection_checkpoints.checkpoint_seq < excluded.checkpoint_seq
          or (
            platform_projection_checkpoints.checkpoint_seq = excluded.checkpoint_seq
            and platform_projection_checkpoints.updated_at <= excluded.updated_at
          )`;
}

export function claimProjectionLeaseSql(): string {
  return `insert into platform_projection_leases
        (organization_id, space_id, namespace, area, projection_id, stream, worker_id,
         lease_token, claimed_at, lease_until, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz, $9::timestamptz)
       on conflict (organization_id, space_id, namespace, area, projection_id, stream)
       do update set worker_id = excluded.worker_id,
                     lease_token = excluded.lease_token,
                     claimed_at = excluded.claimed_at,
                     lease_until = excluded.lease_until,
                     updated_at = excluded.updated_at
       where platform_projection_leases.lease_until <= excluded.claimed_at
          or (
            platform_projection_leases.worker_id = excluded.worker_id
            and platform_projection_leases.lease_token = excluded.lease_token
          )
       returning organization_id, space_id, namespace, area, projection_id, stream,
                 worker_id, lease_token, claimed_at, lease_until, updated_at`;
}

export function claimProjectionBatchSql(): string {
  return `with lease as (
        ${claimProjectionLeaseSql()}
       ),
       checkpoint as (
         select organization_id, space_id, namespace, area, projection_id, stream, checkpoint_seq,
                snapshot_transaction_id, snapshot_at, state, updated_at
         from platform_projection_checkpoints
         where organization_id = $1 and space_id = $2 and namespace = $3 and area = $4
           and projection_id = $5 and stream = $6
       ),
       transaction_batch as (
         select transaction_seq, organization_id, space_id, namespace, area, stream, transaction_id,
                transaction_type, subject_id, payload, created_at, created_by
         from platform_transaction_records
         where organization_id = $1 and space_id = $2 and namespace = $3 and area = $4 and stream = $6
           and transaction_seq > coalesce((select checkpoint_seq from checkpoint), 0)
           and exists (select 1 from lease)
         order by transaction_seq asc
         limit $11
       )
       select lease.organization_id as lease_organization_id,
              lease.space_id as lease_space_id,
              lease.namespace as lease_namespace,
              lease.area as lease_area,
              lease.projection_id as lease_projection_id,
              lease.stream as lease_stream,
              lease.worker_id as lease_worker_id,
              lease.lease_token as lease_token,
              lease.claimed_at as lease_claimed_at,
              lease.lease_until as lease_lease_until,
              lease.updated_at as lease_updated_at,
              checkpoint.organization_id as checkpoint_organization_id,
              checkpoint.space_id as checkpoint_space_id,
              checkpoint.namespace as checkpoint_namespace,
              checkpoint.area as checkpoint_area,
              checkpoint.projection_id as checkpoint_projection_id,
              checkpoint.stream as checkpoint_stream,
              checkpoint.checkpoint_seq as checkpoint_seq,
              checkpoint.snapshot_transaction_id as checkpoint_snapshot_transaction_id,
              checkpoint.snapshot_at as checkpoint_snapshot_at,
              checkpoint.state as checkpoint_state,
              checkpoint.updated_at as checkpoint_updated_at,
              transaction_batch.transaction_seq,
              transaction_batch.organization_id,
              transaction_batch.space_id,
              transaction_batch.namespace,
              transaction_batch.area,
              transaction_batch.stream,
              transaction_batch.transaction_id,
              transaction_batch.transaction_type,
              transaction_batch.subject_id,
              transaction_batch.payload,
              transaction_batch.created_at,
              transaction_batch.created_by
       from lease
       left join checkpoint on true
       left join transaction_batch on true
       order by transaction_batch.transaction_seq asc nulls last`;
}

export function releaseProjectionLeaseSql(): string {
  return `delete from platform_projection_leases
       where organization_id = $1 and space_id = $2 and namespace = $3 and area = $4
         and projection_id = $5 and stream = $6 and worker_id = $7 and lease_token = $8`;
}

export function persistenceTransactionContentMatches<T>(
  existing: PlatformPersistenceTransaction<T>,
  requested: PlatformPersistenceTransaction<T>
): boolean {
  return existing.namespace === requested.namespace &&
    existing.area === requested.area &&
    existing.stream === requested.stream &&
    existing.transactionId === requested.transactionId &&
    existing.transactionType === requested.transactionType &&
    (existing.subjectId ?? null) === (requested.subjectId ?? null) &&
    stableJson(existing.payload) === stableJson(requested.payload) &&
    iso(existing.createdAt) === iso(requested.createdAt) &&
    (existing.createdBy ?? null) === (requested.createdBy ?? null);
}

export function stableJson(value: unknown): string {
  return JSON.stringify(sortJsonValue(value));
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJsonValue(entry)])
  );
}

export function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** For a trusted SQL timestamp expression. Millisecond values keep their existing ISO representation. */
export function preciseCursorTimestampSql(expression: string): string {
  return `case when (${expression}) <> date_trunc('milliseconds', (${expression}))
    then to_char((${expression}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    end as cursor_timestamp`;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function optionalNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function workflowLineageBranchState(value: unknown): WorkflowLineageBranchState | undefined {
  return value === "live" || value === "onBranch" || value === "changed" ? value : undefined;
}

export function relationshipFromWorkflowLineageEventPayload(
  payload: Record<string, unknown>,
  fallbackUpdatedAt: string,
  fallbackUpdatedBy?: string
): WorkflowLineageRelationshipRecord | undefined {
  const relationship = payload.relationship;
  if (!relationship || typeof relationship !== "object" || Array.isArray(relationship)) return undefined;
  const record = relationship as Partial<WorkflowLineageRelationshipRecord>;
  const id = optionalString(record.id);
  const from = optionalString(record.from);
  const to = optionalString(record.to);
  const relationType = optionalString(record.relationType);
  if (!id || !from || !to || !relationType) return undefined;
  const updatedAt = optionalString(record.updatedAt) ?? fallbackUpdatedAt;
  return {
    id,
    from,
    to,
    ...(optionalString(record.label) ? { label: optionalString(record.label) } : {}),
    relationType,
    ...(workflowLineageBranchState(record.branchState) ? { branchState: workflowLineageBranchState(record.branchState) } : {}),
    updatedAt,
    updatedBy: optionalString(record.updatedBy) ?? fallbackUpdatedBy
  };
}

export function boundedLimit(value: number, fallback: number, max: number): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value) : fallback, max));
}

export function payloadTextFilterExpression(path: string[]): string {
  validatePayloadTextFilterPath(path);
  const column = payloadTextFilterColumn(path);
  if (column) return column;
  return `payload #>> '{${path.join(",")}}'`;
}

export function payloadTextFilterColumn(path: string[]): string | undefined {
  validatePayloadTextFilterPath(path);
  const nestedColumn = DATASET_KERNEL_PAYLOAD_TEXT_FILTER_COLUMNS[path.join(".")];
  if (nestedColumn) return nestedColumn;
  if (path.length !== 1) return undefined;
  switch (path[0]) {
    case "projectId":
      return "payload_project_id";
    case "resourceId":
      return "payload_resource_id";
    case "resourceType":
      return "payload_resource_type";
    case "agentId":
      return "payload_agent_id";
    case "status":
      return "payload_status";
    default:
      return undefined;
  }
}

const DATASET_KERNEL_PAYLOAD_TEXT_FILTER_COLUMNS: Readonly<Record<string, string>> = Object.freeze({
  "dataset.datasetId": "payload_dataset_id",
  "dataset.projectId": "payload_dataset_project_id",
  "dataset.resourceId": "payload_dataset_resource_id",
  "dataset.resourceType": "payload_dataset_resource_type",
  "dataset.objectTypeId": "payload_dataset_object_type_id",
  transactionId: "payload_transaction_id",
  "source.provider": "payload_source_provider",
  recordId: "payload_record_id"
});

function validatePayloadTextFilterPath(path: string[]): void {
  if (!path.length || !path.every((segment) => /^[A-Za-z0-9_-]+$/.test(segment))) {
    throw new Error("invalid persistence payload filter path");
  }
}

export function redactConnectionString(connectionString: string): Pick<PlatformPersistenceStatus, "database" | "host" | "user"> {
  try {
    const url = new URL(connectionString);
    return {
      database: url.pathname.replace(/^\//, "") || undefined,
      host: url.hostname || undefined,
      user: decodeURIComponent(url.username || "") || undefined
    };
  } catch {
    return {};
  }
}
