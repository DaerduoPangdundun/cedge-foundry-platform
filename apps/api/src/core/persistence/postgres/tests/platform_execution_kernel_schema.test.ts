import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("70_platform_execution_kernel.sql");
const payloadStorage = readConsolidatedBaselineModule("82_data_execution_storage_convergence.sql");

test("execution kernel owns kinds, heads, attempts, leases, idempotency, and outbox", () => {
  for (const table of [
    "platform_execution_kinds",
    "platform_executions",
    "platform_execution_attempt_refs",
    "platform_execution_attempts",
    "platform_execution_leases",
    "platform_execution_idempotency",
    "platform_execution_outbox"
  ]) {
    assert.match(schema, new RegExp(`create table ${table}\\b`));
    assert.match(schema, new RegExp(`alter table ${table} force row level security`));
  }
  assert.match(schema, /platform_execution_attempts.*partition by range \(started_at\)/s);
  assert.match(schema, /platform_executions_correlation_started_idx/);
  assert.match(schema, /platform_executions_kind_finished_idx/);
  assert.match(schema, /platform_executions_project_resource_kind_finished_idx/);
  assert.match(schema, /platform_executions_correlation_finished_idx/);
  assert.match(schema, /platform_executions_metadata_gin_idx/);
  assert.match(schema, /for update|platform_execution_outbox_drain_idx/);
  assert.match(schema, /terminal_statuses <@ allowed_statuses/);
  assert.match(schema, /platform_guard_terminal_execution_attempt/);
  assert.match(schema, /platform_execution_attempt_status_is_terminal/);
  assert.match(schema, /terminal execution attempt .* is immutable/);
});

test("execution business statuses are catalog data rather than SQL enum checks", () => {
  assert.doesNotMatch(schema, /platform\.logic\.run/);
  assert.doesNotMatch(schema, /'queued', 'running', 'completed', 'blocked', 'failed'/);
  assert.match(schema, /allowed_statuses text\[\] not null/);
  assert.match(schema, /terminal_statuses text\[\] not null/);
});

test("execution and attempt bodies converge on tenant-scoped content-addressed payloads", () => {
  assert.match(payloadStorage, /create table if not exists platform_execution_payload_blobs/);
  assert.match(payloadStorage, /primary key \(organization_id, space_id, namespace, payload_digest\)/);
  assert.match(payloadStorage, /payload_digest ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(payloadStorage, /alter table platform_execution_payload_blobs force row level security/);
  assert.match(payloadStorage, /check \(\(body is null\) <> \(body_digest is null\)\)/);
  assert.match(payloadStorage, /create or replace view platform_execution_records/);
  assert.match(payloadStorage, /create or replace view platform_execution_attempt_records/);
  assert.match(payloadStorage, /with \(security_invoker = true\)/);
  assert.doesNotMatch(payloadStorage, /security_barrier/);
  assert.match(payloadStorage, /coalesce\(executions\.body, payloads\.payload\) as body/);
  assert.match(payloadStorage, /coalesce\(attempts\.body, payloads\.payload\) as body/);
});
