import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";

await loadDotEnv(new URL("../../../../../../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_OBJECT_INDEX_SEAL_POSTGRES_SMOKE === "1";

test("sealed Object Index snapshots reject direct child mutation and preserve governed retirement", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_SEAL_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const namespace = `snapshot-seal-smoke-${randomUUID()}`;
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true)");
    await client.query("select set_config('foundry.space_id', 'platform-default', true)");
    await client.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at,
         total_objects, total_links, payload, sealed_at)
       values ('platform', 'platform-default', $1, 'sealed', false, now(), 1, 0, '{}'::jsonb, null)`,
      [namespace]
    );
    await client.query(
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id,
         object_id, search_text, property_text, updated_at, payload)
       values ('platform', 'platform-default', $1, 'sealed', 'Vessel:one', 'Vessel',
               'one', '', '{}'::jsonb, now(), '{}'::jsonb)`,
      [namespace]
    );
    await client.query(
      `insert into platform_indexed_object_spatial_points
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id,
         object_id, binding_id, longitude_property_id, latitude_property_id, position)
       values ('platform', 'platform-default', $1, 'sealed', 'Vessel:one', 'Vessel',
               'one', 'position', 'longitude', 'latitude', st_setsrid(st_makepoint(103.8, 1.3), 4326))`,
      [namespace]
    );
    await client.query(
      `update platform_object_index_snapshots
       set is_latest = true, sealed_at = now()
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'sealed'`,
      [namespace]
    );

    await expectSealedFailure(client,
      `update platform_indexed_objects set payload = '{"changed":true}'::jsonb
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'sealed'`, [namespace]);
    await expectSealedFailure(client,
      `delete from platform_indexed_object_spatial_points
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'sealed'`, [namespace]);
    await expectSealedFailure(client,
      `insert into platform_object_providers
        (organization_id, space_id, namespace, snapshot_id, provider_id, object_type_id,
         data_source_id, mode, payload, updated_at)
       values ('platform', 'platform-default', $1, 'sealed', 'provider', 'Vessel',
               'dataset:project:resource', 'dataset', '{}'::jsonb, now())`, [namespace]);

    await client.query(
      `update platform_object_index_snapshots set is_latest = false
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'sealed'`,
      [namespace]
    );
    await client.query(
      `delete from platform_object_index_snapshots
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'sealed'`,
      [namespace]
    );
    assert.equal(Number((await client.query(
      `select count(*) as count from platform_indexed_objects where namespace = $1`, [namespace]
    )).rows[0]?.count ?? -1), 0);
    assert.equal(Number((await client.query(
      `select count(*) as count from platform_indexed_object_spatial_points where namespace = $1`, [namespace]
    )).rows[0]?.count ?? -1), 0);

    await client.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at,
         total_objects, total_links, payload, sealed_at, is_storage_segment)
       values ('platform', 'platform-default', $1, 'segment', false, now(), 1, 0,
               '{}'::jsonb, now(), false)`,
      [namespace]
    );
    await expectSealedFailure(client,
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id,
         object_id, search_text, property_text, updated_at, payload)
       values ('platform', 'platform-default', $1, 'segment', 'Vessel:two', 'Vessel',
               'two', '', '{}'::jsonb, now(), '{}'::jsonb)`, [namespace]);
    await client.query(
      `update platform_object_index_snapshots
       set is_storage_segment = true, sealed_at = null
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'segment'`,
      [namespace]
    );
    await client.query(
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id,
         object_id, search_text, property_text, updated_at, payload)
       values ('platform', 'platform-default', $1, 'segment', 'Vessel:two', 'Vessel',
               'two', '', '{}'::jsonb, now(), '{}'::jsonb)`,
      [namespace]
    );
    await client.query(
      `delete from platform_indexed_objects
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and snapshot_id = 'segment'`,
      [namespace]
    );
    await client.query("rollback");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
});

async function expectSealedFailure(
  client: pg.PoolClient,
  sql: string,
  params: unknown[]
): Promise<void> {
  await client.query("savepoint sealed_mutation");
  let error: unknown;
  try {
    await client.query(sql, params);
  } catch (caught) {
    error = caught;
  }
  await client.query("rollback to savepoint sealed_mutation");
  assert.equal((error as { code?: unknown } | undefined)?.code, "55000");
}

async function loadDotEnv(url: URL): Promise<void> {
  try {
    const raw = await readFile(url, "utf8");
    for (const line of raw.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator <= 0) continue;
      const key = trimmed.slice(0, separator).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(separator + 1).trim();
    }
  } catch {
    // Explicit environment configuration remains authoritative.
  }
}
