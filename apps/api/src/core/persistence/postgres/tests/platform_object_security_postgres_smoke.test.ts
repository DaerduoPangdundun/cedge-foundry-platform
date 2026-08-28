import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import test from "node:test";
import pg from "pg";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";

await loadDotEnv(new URL("../../../../../../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_OBJECT_SECURITY_POSTGRES_SMOKE === "1";

test("object-security predicates preserve row-policy semantics on PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_SECURITY_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({
    connectionString,
    application_name: "foundry-object-security-smoke",
    max: 1
  });
  const client = await pool.connect();
  try {
    await client.query("begin read only");

    const rows = [
      objectRow("owned-priority", "employee-1", ["priority", "north"]),
      objectRow("owned-standard", "employee-1", ["standard", "north"]),
      objectRow("other-priority", "employee-2", ["priority", "north"])
    ];
    const params: unknown[] = [JSON.stringify(rows)];
    const predicate = postgresObjectSecurityPredicate(
      securityPlan(securedType(), authorizedPrincipal()),
      params
    );
    assert.ok(predicate);

    const allowed = await client.query<{ object_id: string }>(
      `select objects.object_id
         from jsonb_to_recordset($1::jsonb) as objects(object_id text, object_type_id text, payload jsonb)
        where ${predicate}
        order by objects.object_id`,
      params
    );
    assert.deepEqual(allowed.rows.map((row) => row.object_id), ["owned-priority"]);

    const deniedParams: unknown[] = [JSON.stringify(rows)];
    const deniedPredicate = postgresObjectSecurityPredicate(
      securityPlan(securedType(), { ...authorizedPrincipal(), markingIds: [] }),
      deniedParams
    );
    assert.equal(deniedPredicate, "false");
    const denied = await client.query<{ object_id: string }>(
      `select objects.object_id
         from jsonb_to_recordset($1::jsonb) as objects(object_id text, payload jsonb)
        where ${deniedPredicate}`,
      deniedParams
    );
    assert.deepEqual(denied.rows, []);

    const scaleParams: unknown[] = [];
    const scalePredicate = postgresObjectSecurityPredicate(
      securityPlan(securedType(), authorizedPrincipal()),
      scaleParams
    );
    assert.ok(scalePredicate);
    const startedAt = performance.now();
    const scale = await client.query<{ count: number }>(
      `with objects as materialized (
         select object_id,
                'Passenger'::text as object_type_id,
                jsonb_build_object(
                  'properties',
                  jsonb_build_object(
                    'ownerId', case when object_id % 2 = 0 then 'employee-1' else 'employee-2' end,
                    'tags', case when object_id % 4 = 0 then '["priority"]'::jsonb else '["standard"]'::jsonb end
                  )
                ) as payload
           from generate_series(1, 50000) object_id
       )
       select count(*)::integer as count
         from objects
        where ${scalePredicate}`,
      scaleParams
    );
    assert.equal(scale.rows[0]?.count, 12_500);
    console.log(JSON.stringify({
      kind: "object_security_postgres_smoke",
      rows: 50_000,
      allowed: scale.rows[0]?.count,
      elapsedMs: Math.round(performance.now() - startedAt)
    }));
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

test("Object Index query, ID, and aggregation paths enforce the same PostgreSQL row policy", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_SECURITY_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({
    connectionString,
    application_name: "foundry-object-security-index-smoke",
    max: 1
  });
  const client = await pool.connect();
  const namespace = `object-security-smoke-${randomUUID()}`;
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true)");
    await client.query("select set_config('foundry.space_id', 'platform-default', true)");
    await client.query("select set_config('foundry.object_security_plan', $1, true)", [JSON.stringify({
      kind: "object_security_disabled",
      reason: "trusted_maintenance"
    })]);
    await client.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at,
         total_objects, total_links, payload, sealed_at)
       values ('platform', 'platform-default', $1, 'security-smoke', false, now(), 3, 0, '{}'::jsonb, null)`,
      [namespace]
    );
    for (const record of [
      indexedObject("owned-priority", "employee-1", ["priority", "north"]),
      indexedObject("owned-standard", "employee-1", ["standard", "north"]),
      indexedObject("other-priority", "employee-2", ["priority", "north"])
    ]) {
      await client.query(
        `insert into platform_indexed_objects
          (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id,
           object_id, search_text, property_text, updated_at, payload)
         values ('platform', 'platform-default', $1, 'security-smoke', $2, 'Passenger',
                 $3, $3, $4::jsonb, now(), $5::jsonb)`,
        [
          namespace,
          `Passenger:${record.objectId}`,
          record.objectId,
          JSON.stringify(record.properties),
          JSON.stringify(record)
        ]
      );
      await client.query(
        `insert into platform_active_indexed_objects
          (organization_id, space_id, namespace, object_key, object_type_id,
           snapshot_id, data_source_id, replacement_scope)
         values ('platform', 'platform-default', $1, $2, 'Passenger',
                 'security-smoke', 'dataset:security-smoke', null)`,
        [namespace, `Passenger:${record.objectId}`]
      );
    }
    for (const link of [
      { source: "owned-priority", target: "owned-priority" },
      { source: "owned-priority", target: "owned-standard" },
      { source: "other-priority", target: "owned-priority" }
    ]) {
      const linkKey = `Passenger:${link.source}:relates-to:Passenger:${link.target}`;
      await client.query(
        `insert into platform_object_links
          (organization_id, space_id, namespace, snapshot_id, link_key,
           source_object_type_id, source_object_id, link_type_id,
           target_object_id, target_object_type_id, updated_at, payload)
         values ('platform', 'platform-default', $1, 'security-smoke', $2,
                 'Passenger', $3, 'relates-to', $4, 'Passenger', now(), $5::jsonb)`,
        [namespace, linkKey, link.source, link.target, JSON.stringify({
          linkTypeId: "relates-to",
          sourceObjectTypeId: "Passenger",
          sourceObjectId: link.source,
          targetObjectTypeId: "Passenger",
          targetObjectId: link.target,
          updatedAt: "2026-08-11T00:00:00.000Z"
        })]
      );
      await client.query(
        `insert into platform_active_object_links
          (organization_id, space_id, namespace, link_key, snapshot_id,
           source_object_key, source_data_source_id, replacement_scope)
         values ('platform', 'platform-default', $1, $2, 'security-smoke',
                 $3, 'dataset:security-smoke', null)`,
        [namespace, linkKey, `Passenger:${link.source}`]
      );
    }
    await client.query(
      `update platform_object_index_snapshots
          set is_latest = true, total_links = 3, sealed_at = now()
        where organization_id = 'platform' and space_id = 'platform-default'
          and namespace = $1 and snapshot_id = 'security-smoke'`,
      [namespace]
    );

    await client.query("set local role foundry_platform_app");
    const directSecurity = securityPlan(securedType(), authorizedPrincipal());
    await client.query("select set_config('foundry.object_security_plan', $1, true)", [JSON.stringify(directSecurity)]);
    const directlyAllowed = await client.query<{ object_id: string }>(
      `select object_id from platform_indexed_objects
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 order by object_id`,
      [namespace]
    );
    assert.deepEqual(directlyAllowed.rows.map((row) => row.object_id), ["owned-priority"]);

    await client.query("select set_config('foundry.object_security_plan', '', true)");
    const missingPrincipal = await client.query(
      `select object_id from platform_indexed_objects
       where organization_id = 'platform' and space_id = 'platform-default' and namespace = $1`,
      [namespace]
    );
    assert.deepEqual(missingPrincipal.rows, []);

    await client.query("select set_config('foundry.object_security_plan', $1, true)", [JSON.stringify(
      securityPlan(securedType(), { ...authorizedPrincipal(), markingIds: [] })
    )]);
    const missingMarking = await client.query(
      `select object_id from platform_active_indexed_objects_view
       where organization_id = 'platform' and space_id = 'platform-default' and namespace = $1`,
      [namespace]
    );
    assert.deepEqual(missingMarking.rows, []);

    const transactionPool = {
      connect: async () => ({
        query: <T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params?: unknown[]) =>
          client.query<T>(sql, params),
        release: () => undefined
      })
    } as unknown as pg.Pool;
    const persistence = new PostgresPlatformObjectIndexPersistence(transactionPool, async () => undefined);
    const security = directSecurity;
    const tenant = { organizationId: "platform", spaceId: "platform-default" };

    const records = await persistence.queryObjects(namespace, {
      ...tenant,
      objectTypeId: "Passenger",
      security,
      limit: 100
    });
    assert.deepEqual(records.records.map((record) => record.objectId), ["owned-priority"]);

    const objectIds = await persistence.queryObjectIds(namespace, {
      ...tenant,
      objectTypeId: "Passenger",
      security,
      limit: 100
    });
    assert.deepEqual(objectIds.objectIds, ["owned-priority"]);

    const aggregation = await persistence.aggregateObjects(namespace, {
      ...tenant,
      objectTypeId: "Passenger",
      security,
      metric: { operation: "count" }
    });
    assert.deepEqual(aggregation, { totalObjects: 1, value: 1, buckets: [] });

    const linked = await persistence.aggregateLinks(namespace, {
      ...tenant,
      objectTypeId: "Passenger",
      objectIds: ["owned-priority", "other-priority"],
      linkedObjectTypeId: "Passenger",
      linkTypeId: "relates-to",
      direction: "outgoing",
      sourceSecurity: security,
      linkedSecurity: security
    });
    assert.deepEqual(linked, {
      groups: [{ sourceObjectId: "owned-priority", objectCount: 1 }]
    });
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

function securityPlan(objectType: OntologyObjectTypeDefinition, principal: PlatformObjectSetPrincipal) {
  return { kind: "object_security" as const, objectTypes: [objectType], principal };
}

function securedType(): OntologyObjectTypeDefinition {
  return {
    id: "Passenger",
    label: "Passenger",
    description: "Passenger",
    category: "transportation",
    primaryKey: "id",
    displayField: "name",
    dataSources: ["passengers"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "ownerId", label: "Owner", type: "string" },
      { id: "tags", label: "Tags", type: "string" }
    ],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{
        id: "owned-vip",
        label: "Owned VIP",
        status: "ready",
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        principalRequirements: { groupIds: ["dispatchers"] },
        condition: {
          kind: "comparison",
          left: { kind: "object_property", propertyId: "ownerId" },
          operator: "equals",
          right: { kind: "principal", attribute: "employeeId" }
        }
      }, {
        id: "priority-only",
        label: "Priority only",
        status: "ready",
        condition: {
          kind: "comparison",
          left: { kind: "object_property", propertyId: "tags" },
          operator: "contains",
          right: { kind: "literal", value: "priority" }
        }
      }],
      propertyPolicies: []
    }
  };
}

function authorizedPrincipal() {
  return {
    id: "user-1",
    groups: ["dispatchers"],
    markingIds: ["VIP"],
    organizationIds: ["acme"],
    attributes: { employeeId: "employee-1" }
  };
}

function objectRow(objectId: string, ownerId: string, tags: string[]) {
  return {
    object_id: objectId,
    object_type_id: "Passenger",
    payload: { properties: { ownerId, tags } }
  };
}

function indexedObject(objectId: string, ownerId: string, tags: string[]) {
  return {
    objectTypeId: "Passenger",
    objectId,
    displayName: objectId,
    properties: { id: objectId, ownerId, tags },
    source: { dataSourceId: "dataset:security-smoke", providerId: "security-smoke" },
    updatedAt: "2026-08-11T00:00:00.000Z"
  };
}

async function loadDotEnv(url: URL): Promise<void> {
  const contents = await readFile(url, "utf8").catch(() => "");
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key]) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\""))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
