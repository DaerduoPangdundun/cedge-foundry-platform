const DAY_MS = 24 * 60 * 60 * 1000;

export const defaultExecutionPayloadBlobGcOptions = {
  gracePeriodMs: DAY_MS,
  batchSize: 1_000,
  maxBatches: 10,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000
};

const EXECUTION_PAYLOAD_BLOB_GC_LOCK_KEY = "foundry:execution-payload-blob-gc:v1";

function boundedPositiveInteger(value, fallback, maximum) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.min(Math.floor(parsed), maximum)
    : fallback;
}

function normalizedOptions(options = {}) {
  return {
    dryRun: options.dryRun !== false,
    now: options.now instanceof Date ? options.now : new Date(options.now ?? Date.now()),
    gracePeriodMs: boundedPositiveInteger(
      options.gracePeriodMs,
      defaultExecutionPayloadBlobGcOptions.gracePeriodMs,
      365 * DAY_MS
    ),
    batchSize: boundedPositiveInteger(
      options.batchSize,
      defaultExecutionPayloadBlobGcOptions.batchSize,
      100_000
    ),
    maxBatches: boundedPositiveInteger(
      options.maxBatches,
      defaultExecutionPayloadBlobGcOptions.maxBatches,
      1_000
    ),
    lockTimeoutMs: boundedPositiveInteger(
      options.lockTimeoutMs,
      defaultExecutionPayloadBlobGcOptions.lockTimeoutMs,
      60_000
    ),
    idleInTransactionSessionTimeoutMs: boundedPositiveInteger(
      options.idleInTransactionSessionTimeoutMs,
      defaultExecutionPayloadBlobGcOptions.idleInTransactionSessionTimeoutMs,
      120_000
    )
  };
}

function orphanPredicateSql(payloadAlias = "payloads") {
  return `${payloadAlias}.created_at < $1::timestamptz
            and not exists (
              select 1
              from platform_executions executions
              where executions.organization_id = ${payloadAlias}.organization_id
                and executions.space_id = ${payloadAlias}.space_id
                and executions.namespace = ${payloadAlias}.namespace
                and executions.body_digest = ${payloadAlias}.payload_digest
            )
            and not exists (
              select 1
              from platform_execution_attempts attempts
              where attempts.organization_id = ${payloadAlias}.organization_id
                and attempts.space_id = ${payloadAlias}.space_id
                and attempts.namespace = ${payloadAlias}.namespace
                and attempts.body_digest = ${payloadAlias}.payload_digest
            )`;
}

export function executionPayloadBlobGcPlanSql() {
  return `with candidates as materialized (
            select payloads.logical_bytes
            from platform_execution_payload_blobs payloads
            where ${orphanPredicateSql()}
            order by payloads.created_at asc,
                     payloads.organization_id,
                     payloads.space_id,
                     payloads.namespace,
                     payloads.payload_digest
            limit $2
          )
          select count(*)::bigint as candidate_rows,
                 coalesce(sum(logical_bytes), 0)::bigint as candidate_logical_bytes
          from candidates`;
}

export function executionPayloadBlobGcDeleteSql() {
  return `with candidates as materialized (
            select payloads.organization_id,
                   payloads.space_id,
                   payloads.namespace,
                   payloads.payload_digest
            from platform_execution_payload_blobs payloads
            where ${orphanPredicateSql()}
            order by payloads.created_at asc,
                     payloads.organization_id,
                     payloads.space_id,
                     payloads.namespace,
                     payloads.payload_digest
            limit $2
            for update of payloads skip locked
          ), deleted as (
            delete from platform_execution_payload_blobs payloads
            using candidates
            where payloads.organization_id = candidates.organization_id
              and payloads.space_id = candidates.space_id
              and payloads.namespace = candidates.namespace
              and payloads.payload_digest = candidates.payload_digest
              and ${orphanPredicateSql()}
            returning payloads.logical_bytes
          )
          select count(*)::bigint as deleted_rows,
                 coalesce(sum(logical_bytes), 0)::bigint as deleted_logical_bytes
          from deleted`;
}

export function executionPayloadBlobGcAdvisoryLockSql() {
  return `select pg_try_advisory_xact_lock(hashtextextended('${EXECUTION_PAYLOAD_BLOB_GC_LOCK_KEY}', 0)) as acquired`;
}

function resultNumber(row, key) {
  const value = Number(row?.[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

async function planExecutionPayloadBlobGc(client, options) {
  const cutoffAt = new Date(options.now.getTime() - options.gracePeriodMs);
  const candidateLimit = options.batchSize * options.maxBatches + 1;
  const result = await client.query(executionPayloadBlobGcPlanSql(), [
    cutoffAt.toISOString(),
    candidateLimit
  ]);
  const candidateRowsWithSentinel = resultNumber(result.rows[0], "candidate_rows");
  return {
    status: "planned",
    mode: "dry-run",
    cutoffAt: cutoffAt.toISOString(),
    gracePeriodMs: options.gracePeriodMs,
    batchSize: options.batchSize,
    maxBatches: options.maxBatches,
    candidateRows: Math.min(candidateRowsWithSentinel, candidateLimit - 1),
    candidateLogicalBytes: resultNumber(result.rows[0], "candidate_logical_bytes"),
    truncated: candidateRowsWithSentinel >= candidateLimit,
    deletedRows: 0,
    deletedLogicalBytes: 0,
    batches: 0
  };
}

async function deleteExecutionPayloadBlobBatch(client, cutoffAt, options) {
  let transactionStarted = false;
  try {
    await client.query("begin");
    transactionStarted = true;
    await client.query(`set local lock_timeout = '${options.lockTimeoutMs}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout = '${options.idleInTransactionSessionTimeoutMs}ms'`);
    const lock = await client.query(executionPayloadBlobGcAdvisoryLockSql());
    if (lock.rows[0]?.acquired !== true) {
      await client.query("rollback");
      transactionStarted = false;
      return { acquired: false, deletedRows: 0, deletedLogicalBytes: 0 };
    }
    const result = await client.query(executionPayloadBlobGcDeleteSql(), [
      cutoffAt.toISOString(),
      options.batchSize
    ]);
    await client.query("commit");
    transactionStarted = false;
    return {
      acquired: true,
      deletedRows: resultNumber(result.rows[0], "deleted_rows"),
      deletedLogicalBytes: resultNumber(result.rows[0], "deleted_logical_bytes")
    };
  } catch (error) {
    if (transactionStarted) {
      await client.query("rollback").catch(() => undefined);
    }
    throw error;
  }
}

export async function maintainExecutionPayloadBlobs(client, rawOptions = {}) {
  const options = normalizedOptions(rawOptions);
  if (options.dryRun) return planExecutionPayloadBlobGc(client, options);

  const cutoffAt = new Date(options.now.getTime() - options.gracePeriodMs);
  let deletedRows = 0;
  let deletedLogicalBytes = 0;
  let batches = 0;
  for (; batches < options.maxBatches; batches += 1) {
    const batch = await deleteExecutionPayloadBlobBatch(client, cutoffAt, options);
    if (!batch.acquired) {
      return {
        status: "busy",
        mode: "apply",
        cutoffAt: cutoffAt.toISOString(),
        gracePeriodMs: options.gracePeriodMs,
        batchSize: options.batchSize,
        maxBatches: options.maxBatches,
        candidateRows: 0,
        candidateLogicalBytes: 0,
        truncated: false,
        deletedRows,
        deletedLogicalBytes,
        batches
      };
    }
    deletedRows += batch.deletedRows;
    deletedLogicalBytes += batch.deletedLogicalBytes;
    if (batch.deletedRows < options.batchSize) {
      batches += 1;
      return {
        status: "ok",
        mode: "apply",
        cutoffAt: cutoffAt.toISOString(),
        gracePeriodMs: options.gracePeriodMs,
        batchSize: options.batchSize,
        maxBatches: options.maxBatches,
        candidateRows: 0,
        candidateLogicalBytes: 0,
        truncated: false,
        deletedRows,
        deletedLogicalBytes,
        batches
      };
    }
  }
  return {
    status: "partial",
    mode: "apply",
    cutoffAt: cutoffAt.toISOString(),
    gracePeriodMs: options.gracePeriodMs,
    batchSize: options.batchSize,
    maxBatches: options.maxBatches,
    candidateRows: 0,
    candidateLogicalBytes: 0,
    truncated: true,
    deletedRows,
    deletedLogicalBytes,
    batches
  };
}
