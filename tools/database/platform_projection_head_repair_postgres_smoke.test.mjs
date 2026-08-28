import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";

import {
  repairPostgresDatasetKernelProjectionHeads
} from "./repair_foundry_platform_dataset_kernel_projection_heads.mjs";

await loadDotEnv(new URL("../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_PROJECTION_HEAD_POSTGRES_SMOKE === "1";

test("projection-head repair removes only ledger orphans and validates the FK", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_PROJECTION_HEAD_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await createTemporaryProjectionTables(client);
    const result = await repairPostgresDatasetKernelProjectionHeads(client, {
      apply: true,
      organizationId: "org",
      spaceId: "space",
      batchSize: 10,
      maxBatches: 1
    });
    assert.equal(result.status, "ok");
    assert.equal(result.deletedRows, 1);
    assert.equal(result.deleted[0]?.dataset_id, "orphan-dataset");

    const heads = await client.query(
      "select dataset_id from platform_dataset_kernel_projection_heads order by dataset_id"
    );
    assert.deepEqual(heads.rows.map((row) => row.dataset_id), ["valid-dataset"]);
    const constraint = await client.query(
      `select convalidated
       from pg_constraint
       where conrelid = to_regclass('platform_dataset_kernel_projection_heads')
         and conname = 'platform_dataset_kernel_projection_heads_ledger_fk'`
    );
    assert.equal(constraint.rows[0]?.convalidated, true);
  } finally {
    client.release();
    await pool.end();
  }
});

async function createTemporaryProjectionTables(client) {
  await client.query(`create temporary table platform_transactions (
    transaction_seq bigint not null,
    created_at timestamptz not null,
    primary key (transaction_seq, created_at)
  )`);
  await client.query(`create temporary table platform_dataset_kernel_projection_heads (
    organization_id text not null,
    space_id text not null,
    namespace text not null,
    dataset_id text not null,
    transaction_seq bigint not null,
    ledger_transaction_id text not null,
    created_at timestamptz not null,
    primary key (organization_id, space_id, namespace, dataset_id)
  )`);
  await client.query(
    `insert into platform_transactions (transaction_seq, created_at)
     values (1, '2026-08-11T00:00:01Z')`
  );
  await client.query(
    `insert into platform_dataset_kernel_projection_heads
       (organization_id, space_id, namespace, dataset_id, transaction_seq, ledger_transaction_id, created_at)
     values
       ('org', 'space', 'foundry', 'valid-dataset', 1, 'valid-ledger', '2026-08-11T00:00:01Z'),
       ('org', 'space', 'foundry', 'orphan-dataset', 2, 'orphan-ledger', '2026-08-11T00:00:02Z')`
  );
  await client.query(
    `alter table platform_dataset_kernel_projection_heads
       add constraint platform_dataset_kernel_projection_heads_ledger_fk
       foreign key (transaction_seq, created_at)
       references platform_transactions (transaction_seq, created_at)
       on delete restrict
       not valid`
  );
}

async function loadDotEnv(url) {
  let source;
  try {
    source = await readFile(url, "utf8");
  } catch {
    return;
  }
  for (const line of source.split(/\r?\n/u)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2] ?? "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}
