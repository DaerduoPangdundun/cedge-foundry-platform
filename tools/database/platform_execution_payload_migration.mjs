import { createHash } from "node:crypto";

export const DEFAULT_EXECUTION_PAYLOAD_BATCH_ROWS = 64;
export const DEFAULT_EXECUTION_PAYLOAD_BATCH_BYTES = 8 * 1024 * 1024;
export const DEFAULT_EXECUTION_PAYLOAD_MAX_BYTES = 64 * 1024 * 1024;

function optionValue(args, name) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function boundedInteger(args, name, fallback, minimum, maximum) {
  const raw = optionValue(args, name);
  const parsed = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}

export function parseExecutionPayloadMigrationArgs(args) {
  const apply = args.includes("--apply");
  const acknowledgeMaintenanceWindow = args.includes("--acknowledge-maintenance-window");
  const expectedBackupSha256 = optionValue(args, "--expect-backup-sha256")?.toUpperCase();
  const known = new Set([
    "--apply", "--acknowledge-maintenance-window", "--expect-backup-sha256",
    "--batch-rows", "--batch-bytes", "--max-payload-bytes", "--policy", "--help", "-h"
  ]);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!known.has(arg)) throw new Error(`Unknown argument: ${arg}`);
    if (["--expect-backup-sha256", "--batch-rows", "--batch-bytes", "--max-payload-bytes", "--policy"].includes(arg)) index += 1;
  }
  if (expectedBackupSha256 && !/^[0-9A-F]{64}$/u.test(expectedBackupSha256)) {
    throw new Error("--expect-backup-sha256 must be exactly 64 hexadecimal characters");
  }
  if (apply && !expectedBackupSha256) throw new Error("--apply requires --expect-backup-sha256");
  if (apply && !acknowledgeMaintenanceWindow) throw new Error("--apply requires --acknowledge-maintenance-window");
  if (!apply && acknowledgeMaintenanceWindow) {
    throw new Error("--acknowledge-maintenance-window is only valid with --apply");
  }
  return {
    apply,
    acknowledgeMaintenanceWindow,
    expectedBackupSha256,
    policyPath: optionValue(args, "--policy"),
    batchRows: boundedInteger(args, "--batch-rows", DEFAULT_EXECUTION_PAYLOAD_BATCH_ROWS, 1, 1_000),
    batchBytes: boundedInteger(args, "--batch-bytes", DEFAULT_EXECUTION_PAYLOAD_BATCH_BYTES, 64 * 1024, 64 * 1024 * 1024),
    maxPayloadBytes: boundedInteger(args, "--max-payload-bytes", DEFAULT_EXECUTION_PAYLOAD_MAX_BYTES, 64 * 1024, 256 * 1024 * 1024)
  };
}

export function assertExecutionPayloadMigrationProtection(inventory, expectedBackupSha256) {
  if (!inventory?.summary?.protectionReady) {
    throw new Error("Execution payload migration requires current PostgreSQL backup protectionReady=true");
  }
  const newest = inventory.backups?.[0];
  if (!newest || !newest.encrypted || !newest.verified || !newest.verification?.allMatched) {
    throw new Error("Execution payload migration requires the newest backup to be encrypted and isolated-restore verified");
  }
  if (newest.verification.continuityStatus !== "verified" || newest.verification.continuityMatched !== true) {
    throw new Error("Execution payload migration requires verified business-continuity anchors on the newest backup");
  }
  const actual = String(newest.sha256 ?? newest.verification.sha256 ?? "").toUpperCase();
  if (!actual || actual !== String(expectedBackupSha256 ?? "").toUpperCase()) {
    throw new Error("Execution payload migration backup SHA-256 does not match --expect-backup-sha256");
  }
  return {
    filename: newest.filename,
    sha256: actual,
    createdAt: newest.createdAt,
    verifiedAt: newest.verification.verifiedAt,
    evidencePath: newest.verification.evidencePath
  };
}

export function executionPayloadDigest(payloadText) {
  return createHash("sha256").update(payloadText, "utf8").digest("hex");
}

function jsonString(value) {
  return JSON.stringify(String(value));
}

export function executionPayloadMigrationBatchJson(rows) {
  return `[${rows.map((row) => {
    const identity = [
      `"organization_id":${jsonString(row.organization_id)}`,
      `"space_id":${jsonString(row.space_id)}`,
      `"namespace":${jsonString(row.namespace)}`,
      `"execution_id":${jsonString(row.execution_id)}`
    ];
    if (row.attempt !== undefined) identity.push(`"attempt":${Number(row.attempt)}`);
    if (row.started_at !== undefined) identity.push(`"started_at":${jsonString(row.started_at)}`);
    identity.push(
      `"payload_digest":${jsonString(row.payload_digest)}`,
      `"logical_bytes":${Number(row.logical_bytes)}`,
      `"payload":${row.payload_text}`
    );
    return `{${identity.join(",")}}`;
  }).join(",")}]`;
}

export const EXECUTION_PAYLOAD_MIGRATION_TABLES = Object.freeze([
  Object.freeze({
    id: "execution_heads",
    table: "platform_executions",
    recordView: "platform_execution_records",
    rowDefinition: "organization_id text, space_id text, namespace text, execution_id text, payload_digest text, logical_bytes bigint, payload jsonb",
    keyColumns: ["organization_id", "space_id", "namespace", "execution_id"]
  }),
  Object.freeze({
    id: "execution_attempts",
    table: "platform_execution_attempts",
    recordView: "platform_execution_attempt_records",
    rowDefinition: "organization_id text, space_id text, namespace text, execution_id text, attempt integer, started_at timestamptz, payload_digest text, logical_bytes bigint, payload jsonb",
    keyColumns: ["organization_id", "space_id", "namespace", "execution_id", "attempt", "started_at"]
  })
]);

export function executionPayloadInsertSql(rowDefinition) {
  return `with input_rows as (
    select rows.* from jsonb_to_recordset($1::jsonb) as rows(${rowDefinition})
  ), unique_payloads as (
    select distinct on (organization_id, space_id, namespace, payload_digest)
           organization_id, space_id, namespace, payload_digest, payload, logical_bytes
    from input_rows
    order by organization_id, space_id, namespace, payload_digest
  )
  insert into platform_execution_payload_blobs
    (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
  select organization_id, space_id, namespace, payload_digest, payload, logical_bytes
  from unique_payloads
  on conflict (organization_id, space_id, namespace, payload_digest) do nothing`;
}

export function executionPayloadSelectSql(tableConfig) {
  const columns = tableConfig.keyColumns;
  const qualified = columns.map((column) => `target.${column}`);
  const cursorTypes = columns.map((column) => column === "attempt" ? "integer" : column === "started_at" ? "timestamptz" : "text");
  const cursorTuple = cursorTypes.map((type, index) => `$${index + 1}::${type}`).join(", ");
  const batchRowsParameter = columns.length + 1;
  const batchBytesParameter = columns.length + 2;
  const selectedColumns = qualified.map((column) => `${column}`).join(", ");
  const sizedColumns = columns.map((column) => `sized.${column}`).join(", ");
  return `with sized as materialized (
    select ${selectedColumns}, octet_length(target.body::text)::bigint as logical_bytes
    from ${tableConfig.table} target
    where target.body is not null
      and ($1::text is null or (${qualified.join(", ")}) > (${cursorTuple}))
    order by ${qualified.join(", ")}
    limit $${batchRowsParameter}
  ), budgeted as (
    select sized.*,
           row_number() over (order by ${sizedColumns}) as ordinal,
           sum(logical_bytes) over (order by ${sizedColumns}) as running_bytes
    from sized
  )
  select ${selectedColumns}, target.body::text as payload_text, budgeted.logical_bytes
  from ${tableConfig.table} target
  join budgeted on ${columns.map((column) => `target.${column} = budgeted.${column}`).join(" and ")}
  where budgeted.running_bytes <= $${batchBytesParameter} or budgeted.ordinal = 1
  order by ${qualified.join(", ")}
  for update of target`;
}

export function executionPayloadUpdateSql(tableConfig) {
  const identity = tableConfig.keyColumns.map((column) => `target.${column} = input.${column}`).join(" and ");
  return `with input_rows as (
    select rows.* from jsonb_to_recordset($1::jsonb) as rows(${tableConfig.rowDefinition})
  ), updated as (
    update ${tableConfig.table} target
       set body = null, body_digest = input.payload_digest
      from input_rows input
      join platform_execution_payload_blobs payloads
        on payloads.organization_id = input.organization_id
       and payloads.space_id = input.space_id
       and payloads.namespace = input.namespace
       and payloads.payload_digest = input.payload_digest
       and payloads.payload = input.payload
     where ${identity}
       and target.body_digest is null
       and target.body = input.payload
    returning 1
  )
  select count(*)::integer as updated_count from updated`;
}
