import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { readPostgresProjectionHealthStatus } from "./check_foundry_platform_db_projections.mjs";

// Shadow only the projection inputs. Exercise the actual aggregate and PostgreSQL
// JSON/NULL semantics without creating tables, writing fixtures or reading tenant data.
const fixture = `
  sample as (
    select n, $1::text as organization_id, $2::text as space_id, $3::text as namespace,
           'data_connection_mirror'::text as provider, 'd' || n as dataset_id,
           jsonb_build_object('datasetId', 'd' || n, 'projectId', 'a') as dataset,
           jsonb_build_object('recordId', 'r' || n) as evidence,
           case when n = 6 then 'blocked' else 'ready' end as status
    from generate_series(1,6) n
  ), ledger as (
    select *, jsonb_build_object('dataset', dataset, 'provider', provider,
             'transaction', jsonb_build_object('transactionId', 'tx'),
             'rowEventCount', (n <= 2)::int, 'projectionStatus', status) as body
    from sample
  ), platform_transactions as (
    select organization_id, space_id, namespace, n as transaction_seq, now() as created_at,
           'entry' as transaction_id, n as payload_digest, 'dataset-kernel' as area,
           'write-projections' as stream, case when n%2 = 0 then body end as payload
    from ledger
  ), platform_transaction_payload_records as (
    select organization_id, space_id, namespace, n as payload_digest, body as payload
    from ledger where n%2 = 1
  ), platform_dataset_kernel_projection_heads as (
    select organization_id, space_id, namespace, dataset_id, dataset, provider, n as transaction_seq,
           now() as created_at, 'entry' as ledger_transaction_id, 'tx' as dataset_transaction_id,
           public.platform_dataset_kernel_dataset_scope(dataset) as dataset_scope,
           (n in (1,2,6))::int as row_event_count, status as projection_status
    from sample
  ), platform_dataset_kernel_primitives as (
    select organization_id, space_id,
           case when n = 3 and kind = 'schema_governance' then 'other' else namespace end as namespace,
           'platform_storage_kernel.primitive.' || kind as primitive_type, n as primitive_id,
           dataset_id as payload_dataset_id, 'tx' as payload_transaction_id,
           provider as payload_source_provider, 'r' || n as payload_record_id,
           case kind
             when 'dataset_transaction' then jsonb_build_object('dataset', dataset, 'schemaGovernance', evidence)
             when 'schema_governance' then case when n = 2 then evidence || '{"altered":true}' else evidence end
             else jsonb_build_object('dataset', case when copy = 2 then dataset || '{"projectId":"other"}' else dataset end)
               || case when n = 1 then '{"dataConnectionRowEventReference":{}}' else '{}' end::jsonb
           end as payload
    from sample cross join (values ('dataset_transaction'),('schema_governance'),('row_event')) kinds(kind)
    cross join lateral generate_series(1,case
      when kind = 'dataset_transaction' and n >= 5 then 0
      when kind = 'schema_governance' and n = 4 then 2
      when kind = 'row_event' then case when n <= 2 then 2 else 0 end
      else 1 end) copies(copy)
  ), platform_data_connection_mirror_generations as (
    select * from public.platform_data_connection_mirror_generations where false
  ), platform_data_connection_mirror_generation_events as (
    select * from public.platform_data_connection_mirror_generation_events where false
  ),`;

const connectionString = process.env.FOUNDRY_DATABASE_URL;
test("projection diagnostics preserve scoped governance, ledger and Mirror anomalies", {
  skip: process.env.FOUNDRY_PROJECTIONS_POSTGRES_SMOKE !== "1" || !connectionString
}, async () => {
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 3000 });
  await db.connect();
  try {
    await db.query("begin read only");
    await db.query("set local statement_timeout = '2s'");
    const client = {
      query(sql, params) {
        if (sql.includes("with projection_keys")) return { rows: [] };
        if (!sql.includes("as head_ledger_fk_present")) return db.query(sql, params);
        assert.match(sql, /^with projection_records/u);
        return db.query(sql.replace(/^with /u, () => `with ${fixture} `), params);
      }
    };
    const { datasetKernel: check } = await readPostgresProjectionHealthStatus(client, {
      organizationId: "test-org", spaceId: "test-space", namespace: "sample"
    });
    assert.equal(check.heads, 6);
    assert.equal(check.latestDatasets, 6);
    assert.equal(check.orphanHeads, 0);
    assert.equal(check.missingHeads, 0);
    assert.equal(check.mismatchedHeads, 1);
    // Overwritten, wrong namespace, duplicate, missing transaction. Blocked heads don't require review.
    assert.equal(check.governanceGaps, 4);
    assert.equal(check.mirrorReferences, 1);
    assert.equal(check.mirrorInlineEvents, 1);
    assert.equal(check.missingMirrorReferences, 1);
    assert.equal(check.headsWithMissingMirrorReferences, 1);
    assert.equal(check.missingMirrorProofs, 1);
    assert.equal(check.excessMirrorProofs, 0);
    assert.equal(check.status, "critical");
  } finally {
    try { await db.query("rollback"); } finally { await db.end(); }
  }
});
