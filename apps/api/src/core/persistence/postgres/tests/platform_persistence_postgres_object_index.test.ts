import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePlatformObjectIndexCursor } from "../../../../platform/objects/platform_object_index_persistence.js";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";
const TEST_TENANT = {
  organizationId: "platform",
  spaceId: "platform-default",
  security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
} as const;
describe("PostgresPlatformObjectIndexPersistence", () => {
  it("aggregates filtered linked objects for many source ids in one query", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with requested as")
            ? [
              { source_object_id: "V-1", object_count: 2 },
              { source_object_id: "V-2", object_count: 0 }
            ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const result = await persistence.aggregateLinks("foundry", {
      ...TEST_TENANT, objectTypeId: "Vessel",
      objectIds: ["V-1", "V-2"],
      linkedObjectTypeId: "Event",
      linkTypeId: "vessel-events",
      direction: "outgoing",
      sourceSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      linkedSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      projectId: "project-one",
      filterExpression: {
        kind: "property",
        propertyId: "start",
        operator: "lte",
        value: "2026-07-28T01:00:00.000Z"
      }
    });

    const query = queries.find((item) => item.sql.includes("with requested as"));
    assert.ok(query);
    assert.match(query.sql, /count\(distinct linked_objects\.object_key\)/);
    assert.match(query.sql, /links\.source_object_id = any\(\$4::text\[\]\)/);
    assert.match(query.sql, /linked_objects\.property_text/);
    assert.equal(
      query.params?.filter((value) => value === "dataset:project-one:%").length,
      2
    );
    assert.deepEqual(result.groups, [
      { sourceObjectId: "V-1", objectCount: 2 },
      { sourceObjectId: "V-2", objectCount: 0 }
    ]);
  });

  it("applies independent source and linked-object security to link aggregation", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("total_objects")
            ? [{ total_objects: 0, metric_value: 0 }]
            : [],
          rowCount: 0,
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.aggregateLinks("foundry", {
      ...TEST_TENANT, objectTypeId: "Vessel",
      objectIds: ["V-1", "V-2"],
      linkedObjectTypeId: "Event",
      linkTypeId: "vessel-events",
      direction: "outgoing",
      sourceSecurity: conditionalSecurityPlan("Vessel", "ownerId", "employeeId"),
      linkedSecurity: conditionalSecurityPlan("Event", "region", "region")
    });

    const query = queries.find((item) => item.sql.includes("with requested as"));
    assert.ok(query);
    assert.match(query.sql, /authorized_requested as/);
    assert.match(query.sql, /source_objects\.payload -> 'properties'/);
    assert.match(query.sql, /linked_objects\.payload -> 'properties'/);
    assert.match(query.sql, /from authorized_requested/);
    assert.equal(query.params?.includes("ownerId"), true);
    assert.equal(query.params?.includes("region"), true);
  });

  it("batches link traversal by source ids and link type ids", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({ connect: async () => client } as never, async () => undefined);
    await persistence.listLinks("foundry", {
      ...TEST_TENANT, sourceObjectTypeId: "PortCall",
      sourceSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      linkedSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      sourceObjectIds: ["PC-1", "PC-2"],
      linkTypeIds: ["portcall-vessel", "portcall-arrival-port"],
      limit: 1001
    });
    const query = queries.find((item) => item.sql.includes("from platform_active_object_links_view"));
    assert.ok(query);
    assert.match(query.sql, /source_object_id = any\(\$\d+::text\[\]\)/);
    assert.match(query.sql, /link_type_id = any\(\$\d+::text\[\]\)/);
    assert.deepEqual(query.params?.at(-1), 1001);
  });

  it("uses keyset cursor predicates for indexed object id pages", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_active_indexed_objects_view")
            ? [{
              object_id: "P-2",
              updated_at: "2026-06-13T00:00:02.000Z"
            }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const cursor = encodePlatformObjectIndexCursor({
      updatedAt: "2026-06-13T00:00:03.000Z",
      objectId: "P-3"
    });
    const result = await persistence.queryObjectIds("foundry", {
      ...TEST_TENANT, objectTypeId: "Part",
      limit: 50,
      cursor
    });

    const query = queries.find((item) => item.sql.includes("from platform_active_indexed_objects_view"));
    assert.ok(query);
    assert.match(query.sql, /updated_at < \$5::timestamptz/);
    assert.match(query.sql, /updated_at = \$5::timestamptz and object_id < \$6/);
    assert.doesNotMatch(query.sql, /count\(\*\)/i);
    assert.doesNotMatch(query.sql, /\boffset\b/i);
    assert.equal(query.params?.[4], "2026-06-13T00:00:03.000Z");
    assert.equal(query.params?.[5], "P-3");
    assert.equal(query.params?.[6], 51);
    assert.deepEqual(result.objectIds, ["P-2"]);
    assert.equal(result.total, 1);
    assert.equal(result.totalMode, "lower_bound");
    assert.equal(result.hasMore, false);
  });

  it("uses the same keyset cursor for read-only indexed object record pages", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_active_indexed_objects_view")
            ? [
                {
                  payload: { objectTypeId: "Part", objectId: "P-2", properties: {} },
                  object_id: "P-2",
                  updated_at: "2026-06-13T00:00:02.000Z"
                },
                {
                  payload: { objectTypeId: "Part", objectId: "P-1", properties: {} },
                  object_id: "P-1",
                  updated_at: "2026-06-13T00:00:01.000Z"
                }
              ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const cursor = encodePlatformObjectIndexCursor({
      updatedAt: "2026-06-13T00:00:03.000Z",
      objectId: "P-3"
    });

    const result = await persistence.queryObjects("foundry", {
      ...TEST_TENANT, objectTypeId: "Part",
      limit: 1,
      cursor
    });

    const query = queries.find((item) => item.sql.includes("from platform_active_indexed_objects_view"));
    assert.ok(query);
    assert.match(query.sql, /updated_at < \$5::timestamptz/);
    assert.match(query.sql, /updated_at = \$5::timestamptz and object_id < \$6/);
    assert.equal(query.params?.[6], 2);
    assert.deepEqual(result.records.map((record) => record.objectId), ["P-2"]);
    assert.equal(result.hasMore, true);
    assert.ok(result.nextCursor);
  });

  it("pushes server-owned object security into record and membership SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const security = {
      kind: "object_security" as const,
      objectTypes: [{
        id: "Ticket",
        label: "Ticket",
        description: "Ticket",
        category: "entity",
        primaryKey: "id",
        displayField: "id",
        dataSources: ["tickets"],
        properties: [
          { id: "id", label: "ID", type: "string" as const, required: true },
          { id: "ownerId", label: "Owner", type: "string" as const }
        ],
        tools: [],
        security: {
          inheritance: "override" as const,
          objectPolicies: [{
            id: "owned",
            label: "Owned",
            status: "ready" as const,
            markingIds: ["TICKET"],
            condition: {
              kind: "comparison" as const,
              left: { kind: "object_property" as const, propertyId: "ownerId" },
              operator: "equals" as const,
              right: { kind: "principal" as const, attribute: "employeeId" }
            }
          }],
          propertyPolicies: []
        }
      }],
      principal: {
        id: "user-1",
        markingIds: ["TICKET"],
        attributes: { employeeId: "employee-1" }
      }
    };

    await persistence.queryObjects("foundry", {
      ...TEST_TENANT, objectTypeId: "Ticket",
      limit: 20,
      security
    });
    await persistence.queryObjectIds("foundry", {
      ...TEST_TENANT, objectTypeId: "Ticket",
      limit: 20,
      security
    });

    const objectQueries = queries.filter((query) =>
      query.sql.includes("from platform_active_indexed_objects_view")
    );
    assert.equal(objectQueries.length, 2);
    for (const query of objectQueries) {
      assert.match(query.sql, /payload -> 'properties'/);
      assert.match(query.sql, /is not distinct from/);
      assert.equal(query.sql.includes("employee-1"), false);
      assert.equal(query.params?.includes("ownerId"), true);
      assert.equal(query.params?.some((value) => String(value).includes("employee-1")), true);
    }
  });

  it("pages saved ObjectSets with keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_saved_object_sets")
            ? [{
              payload: { objectSetId: "saved-b", updatedAt: "2026-06-13T00:02:00.000Z" },
              object_set_id: "saved-b",
              updated_at: new Date("2026-06-13T00:02:00.000Z")
            }, {
              payload: { objectSetId: "saved-a", updatedAt: "2026-06-13T00:01:00.000Z" },
              object_set_id: "saved-a",
              updated_at: new Date("2026-06-13T00:01:00.000Z")
            }]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const page = await persistence.listSavedObjectSetsPage("foundry", {
      ...TEST_TENANT, limit: 1,
      cursor: { updatedAt: "2026-06-13T00:03:00.000Z", objectSetId: "saved-c" }
    });

    const query = queries.find((item) => item.sql.includes("from platform_saved_object_sets"));
    assert.ok(query);
    assert.match(query.sql, /updated_at < \$4::timestamptz/);
    assert.match(query.sql, /object_set_id < \$5/);
    assert.equal(query.params?.at(-1), 2);
    assert.deepEqual(page.objectSets.map((objectSet) => objectSet.objectSetId), ["saved-b"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-06-13T00:02:00.000Z", objectSetId: "saved-b" });
  });

  it("pages ObjectSet policies with keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_set_policies")
            ? [{
              payload: { policyId: "policy-b", label: "Policy B", modes: ["read"], updatedAt: "2026-06-13T00:02:00.000Z" },
              policy_id: "policy-b",
              updated_at: new Date("2026-06-13T00:02:00.000Z")
            }, {
              payload: { policyId: "policy-a", label: "Policy A", modes: ["read"], updatedAt: "2026-06-13T00:01:00.000Z" },
              policy_id: "policy-a",
              updated_at: new Date("2026-06-13T00:01:00.000Z")
            }]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const page = await persistence.listObjectSetPoliciesPage("foundry", {
      ...TEST_TENANT, limit: 1,
      cursor: { updatedAt: "2026-06-13T00:03:00.000Z", policyId: "policy-c" }
    });

    const query = queries.find((item) => item.sql.includes("from platform_object_set_policies"));
    assert.ok(query);
    assert.match(query.sql, /updated_at < \$4::timestamptz/);
    assert.match(query.sql, /policy_id < \$5/);
    assert.equal(query.params?.at(-1), 2);
    assert.deepEqual(page.policies.map((policy) => policy.policyId), ["policy-b"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-06-13T00:02:00.000Z", policyId: "policy-b" });
  });

  it("semi-joins materialized text-search candidates before ordering object id pages", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_index_snapshots")
            ? [{ snapshot_id: "snapshot-1" }]
            : sql.includes("with matched_object_keys as materialized")
            ? [{
              object_id: "P-2",
              updated_at: "2026-06-13T00:00:02.000Z"
            }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.queryObjectIds("foundry", {
      ...TEST_TENANT, query: "OpenTorque_100%",
      limit: 50
    });

    const query = queries.find((item) => item.sql.includes("with matched_object_keys as materialized"));
    assert.ok(query);
    assert.match(query.sql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$5\)/);
    assert.match(query.sql, /from platform_active_indexed_objects_view/);
    assert.match(query.sql, /exists \(\s*select 1 from matched_object_keys search_candidates/);
    assert.doesNotMatch(query.sql, /snapshot_id = \$4/);
    assert.doesNotMatch(query.sql, /matched_objects as materialized/);
    assert.match(query.sql, /order by updated_at desc, object_id desc/);
    assert.equal(query.params?.[3], "snapshot-1");
    assert.equal(query.params?.[4], "(^|[^[:alnum:]_.])opentorque_100%($|[^[:alnum:]_.])");
    assert.equal(query.params?.[5], 51);
    assert.deepEqual(result.objectIds, ["P-2"]);
  });

  it("pushes scoped text-search filters into the materialized object candidates", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_index_snapshots")
            ? [{ snapshot_id: "snapshot-2" }]
            : sql.includes("with matched_object_keys as materialized")
            ? [{
              payload: { objectTypeId: "Part", objectId: "P-2", properties: {} },
              object_id: "P-2",
              updated_at: "2026-06-13T00:00:02.000Z"
            }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.queryObjects("foundry", {
      ...TEST_TENANT, query: "Torque",
      objectTypeId: "Part",
      providerId: "windchill",
      projectId: "demo-manufacturing",
      resourceId: "parts",
      filters: { state: "Released" },
      limit: 25
    });

    const query = queries.find((item) => item.sql.includes("with matched_object_keys as materialized"));
    assert.ok(query);
    const cteSql = query.sql;
    assert.match(cteSql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$7\)/);
    assert.match(cteSql, /object_type_id = \$5/);
    assert.match(cteSql, /provider_id = \$6/);
    assert.match(cteSql, /property_text ->> \$8 = \$9/);
    assert.match(cteSql, /replacement_scope = \$10::text/);
    assert.match(cteSql, /data_source_id = \$11::text/);
    assert.equal(query.params?.[3], "snapshot-2");
    assert.equal(query.params?.[4], "Part");
    assert.equal(query.params?.[5], "windchill");
    assert.equal(query.params?.[6], "(^|[^[:alnum:]_.])torque($|[^[:alnum:]_.])");
    assert.equal(query.params?.[7], "state");
    assert.equal(query.params?.[8], "released");
    assert.equal(query.params?.[9], "dataset:demo-manufacturing:");
    assert.equal(query.params?.[10], "dataset:demo-manufacturing:parts");
  });

  it("pushes exact any-of property filters into indexed object queries", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_index_snapshots")
            ? [{ snapshot_id: "snapshot-any-of" }]
            : [],
          rowCount: 0
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.queryObjects("foundry", {
      ...TEST_TENANT, objectTypeId: "MaritimeLocation",
      projectId: "project-singapore",
      filters: { locationId: ["SEAE", "WJFP", "seae"] },
      limit: 100
    });

    const query = queries.find((item) => item.sql.includes("from platform_active_indexed_objects_view"));
    assert.ok(query);
    assert.match(query.sql, /property_text ->> \$5 = any\(\$6::text\[\]\)/);
    assert.equal(query.params?.[4], "locationId");
    assert.deepEqual(query.params?.[5], ["seae", "wjfp"]);
    assert.match(query.sql, /replacement_scope = \$7::text/);
    assert.equal(query.params?.[6], "dataset:project-singapore:");
  });

  it("keeps project-scoped object rows and ObjectSet membership on the same predicate contract", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_index_snapshots")
            ? [{ snapshot_id: "snapshot-scoped" }]
            : sql.includes("with matched_object_keys as materialized")
            ? [{
              payload: { objectTypeId: "Part", objectId: "P-2", properties: {} },
              object_id: "P-2",
              updated_at: "2026-06-13T00:00:02.000Z"
            }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const scopedQuery = {
      ...TEST_TENANT, query: "Torque",
      objectTypeId: "Part",
      providerId: "windchill",
      projectId: "demo-manufacturing",
      resourceId: "parts",
      filters: { state: "Released" },
      limit: 25
    };

    const objects = await persistence.queryObjects("foundry", scopedQuery);
    const members = await persistence.queryObjectIds("foundry", scopedQuery);

    const dataQueries = queries.filter((item) => item.sql.includes("with matched_object_keys as materialized"));
    assert.equal(dataQueries.length, 2);
    assert.deepEqual(dataQueries[0]?.params, dataQueries[1]?.params);
    for (const query of dataQueries) {
      const cteSql = query.sql;
      assert.match(cteSql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$7\)/);
      assert.match(cteSql, /object_type_id = \$5/);
      assert.match(cteSql, /provider_id = \$6/);
      assert.match(cteSql, /property_text ->> \$8 = \$9/);
      assert.match(cteSql, /replacement_scope = \$10::text/);
      assert.match(cteSql, /data_source_id = \$11::text/);
      assert.equal(query.params?.[9], "dataset:demo-manufacturing:");
      assert.equal(query.params?.[10], "dataset:demo-manufacturing:parts");
    }
    assert.deepEqual(objects.records.map((record) => record.objectId), members.objectIds);
  });

  it("returns exact project-scoped Object Index counts grouped by object type", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("platform_count_indexed_object_types_by_source_prefix")
            ? [
                { object_type_id: "Vessel", object_count: 84 },
                { object_type_id: "PortCall", object_count: 88 }
              ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const counts = await persistence.countObjectsByType("foundry-platform", {
      ...TEST_TENANT, projectId: "project-singapore",
      scope: "project"
    });

    assert.deepEqual(counts, {
      total: 172,
      objectTypes: { Vessel: 84, PortCall: 88 }
    });
    const countQuery = queries.find((query) => query.sql.includes("platform_count_indexed_object_types_by_source_prefix"));
    assert.match(countQuery?.sql ?? "", /platform_count_indexed_object_types_by_source_prefix\(\$1, \$2, \$3, \$4\)/);
    assert.equal(countQuery?.params?.[3], "dataset:project-singapore:");
  });

  it("applies Object Search candidate sets to aggregation instead of dropping the query", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_index_snapshots")
            ? [{ snapshot_id: "snapshot-search-aggregation" }]
            : sql.includes("matched_object_keys as materialized")
              ? [{ total_objects: 3, metric_value: 3 }]
              : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, query: "Torque",
      objectTypeId: "Part",
      metric: { operation: "count" }
    });

    assert.deepEqual(result, { totalObjects: 3, value: 3, buckets: [] });
    const aggregation = queries.find((query) => query.sql.includes("matched_object_keys as materialized"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$6\)/);
    assert.match(aggregation.sql, /join matched_object_keys search_candidates/);
    assert.match(aggregation.sql, /object_type_id = \$5/);
    assert.equal(aggregation.params?.[3], "snapshot-search-aggregation");
    assert.equal(aggregation.params?.[4], "Part");
    assert.equal(aggregation.params?.[5], "(^|[^[:alnum:]_.])torque($|[^[:alnum:]_.])");
  });

  it("aggregates typed values through the governed metric contract", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [
                { has_bucket: true, group_key: "Arrived", object_count: 7, metric_value: 7, total_objects: 9 },
                { has_bucket: true, group_key: "Expected", object_count: 2, metric_value: 2, total_objects: 9 }
              ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      groupBy: { kind: "values", propertyId: "status", selection: "top" },
      metric: { operation: "count" },
      projectId: "project-singapore",
      scope: "project",
      limit: 20
    });

    assert.deepEqual(result, {
      totalObjects: 9,
      buckets: [
        { key: "Arrived", objectCount: 7, metricValue: 7 },
        { key: "Expected", objectCount: 2, metricValue: 2 }
      ]
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /from platform_active_indexed_objects_view objects/);
    assert.doesNotMatch(aggregation.sql, /latest_object_index_snapshot_id/);
    assert.match(aggregation.sql, /objects\.payload -> 'properties' -> \$6/);
    assert.match(aggregation.sql, /replacement_scope = \$5::text/);
    assert.equal(aggregation.params?.[3], "PortCall");
    assert.equal(aggregation.params?.[4], "dataset:project-singapore:");
    assert.equal(aggregation.params?.[5], "status");
    assert.equal(aggregation.params?.[6], 20);
  });

  it("selects time-series histogram values inside PostgreSQL at the governed map instant", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{ has_bucket: true, group_key: 7, object_count: 2, metric_value: 2, total_objects: 2 }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const timeSeries = {
      selectedTime: "2026-08-01T01:30:00.000Z",
      rangeStart: "2026-08-01T00:00:00.000Z",
      rangeEnd: "2026-08-01T01:30:00.000Z"
    };

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Sensor",
      groupBy: { kind: "values", propertyId: "oxygen", selection: "exact", timeSeries },
      metric: { operation: "count" }
    });

    assert.equal(result.totalObjects, 2);
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /payload -> 'timeSeries' -> 'properties'/);
    assert.match(aggregation.sql, /order by sample_time\.value desc/);
    assert.match(aggregation.sql, /sample_time\.value <= \$[0-9]+::timestamptz/);
    assert.ok(aggregation.params?.includes("oxygen"));
    assert.ok(aggregation.params?.includes(timeSeries.selectedTime));
  });

  it("computes an ungrouped scalar metric inside PostgreSQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{ total_objects: 4, metric_value: 12.5 }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Measurement",
      metric: { operation: "average", propertyId: "duration" }
    });

    assert.deepEqual(result, {
      totalObjects: 4,
      value: 12.5,
      buckets: []
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /avg\(metric_value\)::double precision/);
    assert.match(aggregation.sql, /jsonb_typeof\([^)]*\) = 'string'/);
    assert.match(aggregation.sql, /pg_input_is_valid\([^,]+, 'numeric'\)/);
    assert.doesNotMatch(aggregation.sql, /jsonb_array_elements|group by group_key/);
    assert.deepEqual(aggregation.params?.slice(3), ["Measurement", "duration"]);
  });

  it("pushes exact median metrics into PostgreSQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{ total_objects: 5, metric_value: 8 }]
            : [],
          rowCount: 1,
        };
      },
      release: () => undefined,
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client,
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "ProcessLog",
      metric: { operation: "median", propertyId: "durationMillis" },
    });

    assert.deepEqual(result, { totalObjects: 5, value: 8, buckets: [] });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(
      aggregation.sql,
      /percentile_cont\(0\.5\) within group \(order by metric_value\)::double precision/,
    );
  });

  it("semi-joins log Objects to exact Saved ObjectSet membership through an incoming link path", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with saved_set_membership_0 as materialized")
            ? [{ total_objects: 31, metric_value: 31 }]
            : [],
          rowCount: 1,
        };
      },
      release: () => undefined,
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client,
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "DecisionProcessLog",
      metric: { operation: "count" },
      savedSetMembership: {
        sourceObjectSetId: "port-calls",
        sourceObjectTypeId: "PortCall",
        targetIdentity: { kind: "property", propertyId: "decisionId" },
        traversal: [{
          sourceObjectTypeId: "PortCall",
          targetObjectTypeId: "DecisionCase",
          linkTypeId: "decision-portcall",
          direction: "incoming",
        }],
      },
    });

    assert.deepEqual(result, { totalObjects: 31, value: 31, buckets: [] });
    const aggregation = queries.find((query) =>
      query.sql.includes("with saved_set_membership_0 as materialized")
    );
    assert.ok(aggregation);
    assert.match(aggregation.sql, /from platform_object_set_members members/);
    assert.match(aggregation.sql, /members\.collection_kind = 'saved_object_set'/);
    assert.match(aggregation.sql, /select distinct links\.source_object_id as object_id/);
    assert.match(aggregation.sql, /source_members\.object_id = links\.target_object_id/);
    assert.match(aggregation.sql, /links\.target_object_type_id = \$[0-9]+/);
    assert.match(aggregation.sql, /links\.source_object_type_id = \$[0-9]+/);
    assert.match(
      aggregation.sql,
      /objects\.payload -> 'properties' -> \$[0-9]+\) #>> '\{\}'\) = saved_set_membership\.object_id/,
    );
    assert.ok(aggregation.params?.includes("port-calls"));
    assert.ok(aggregation.params?.includes("decision-portcall"));
    assert.ok(aggregation.params?.includes("decisionId"));

    await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      groupBy: { kind: "values", propertyId: "status", selection: "exact" },
      metric: { operation: "count" },
      savedSetMembership: {
        sourceObjectSetId: "port-calls",
        sourceObjectTypeId: "PortCall",
        targetIdentity: { kind: "object_id" },
        traversal: [],
      },
    });
    const currentStateAggregation = [...queries].reverse().find((query) =>
      query.sql.includes("on objects.object_id = saved_set_membership.object_id")
    );
    assert.ok(currentStateAggregation);
    assert.match(
      currentStateAggregation.sql,
      /on objects\.object_id = saved_set_membership\.object_id/,
    );
  });

  it("returns exact keyset-paged Objects from a Saved ObjectSet membership semi-join", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("filtered_members as materialized")
            ? [
              {
                payload: { objectTypeId: "PortCall", objectId: "PC-9", properties: {} },
                object_id: "PC-9",
                updated_at: "2026-08-12T09:00:00.000Z",
                total: 9,
              },
              {
                payload: { objectTypeId: "PortCall", objectId: "PC-8", properties: {} },
                object_id: "PC-8",
                updated_at: "2026-08-12T08:00:00.000Z",
                total: 9,
              },
            ]
            : [],
          rowCount: 2,
        };
      },
      release: () => undefined,
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client,
    } as never, async () => undefined);

    const cursor = encodePlatformObjectIndexCursor({
      updatedAt: "2026-08-12T10:00:00.000Z",
      objectId: "PC-10",
    });
    const result = await persistence.queryObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      limit: 1,
      cursor,
      savedSetMembership: {
        sourceObjectSetId: "port-calls",
        sourceObjectTypeId: "PortCall",
        targetIdentity: { kind: "object_id" },
        traversal: [],
      },
    });

    assert.equal(result.total, 9);
    assert.equal(result.totalMode, "exact");
    assert.equal(result.hasMore, true);
    assert.deepEqual(result.records.map((record) => record.objectId), ["PC-9"]);
    assert.ok(result.nextCursor);
    const query = queries.find((item) => item.sql.includes("filtered_members as materialized"));
    assert.ok(query);
    assert.match(query.sql, /select count\(\*\)::integer as total\s+from filtered_members/);
    assert.match(query.sql, /from total_count\s+left join page on true/);
    assert.match(query.sql, /where \(updated_at < \$[0-9]+::timestamptz/);
    assert.doesNotMatch(query.sql, /\boffset\b/i);
    assert.ok(query.params?.includes("port-calls"));
  });

  it("compiles current and historical process selection as server-side set algebra", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("saved_set_expression_")
            ? [{
                payload: { objectTypeId: "PortCall", objectId: "PC-2", properties: {} },
                object_id: "PC-2",
                updated_at: "2026-08-13T01:00:00.000Z",
                total: 1,
              }]
            : [],
          rowCount: 1,
        };
      },
      release: () => undefined,
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client,
    } as never, async () => undefined);
    const baseScope = {
      sourceObjectSetId: "port-calls",
      sourceObjectTypeId: "PortCall",
      traversal: [],
    } as const;

    const result = await persistence.queryObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      savedSetMembershipExpression: {
        targetIdentity: { kind: "object_id" },
        expression: {
          kind: "intersection",
          operands: [
            {
              kind: "scope",
              scope: {
                ...baseScope,
                retention: {
                  kind: "current_property",
                  afterTraversal: 0,
                  objectTypeId: "PortCall",
                  propertyId: "status",
                  values: ["at_anchor"],
                },
              },
            },
            {
              kind: "scope",
              scope: {
                ...baseScope,
                retention: {
                  kind: "process_log",
                  afterTraversal: 0,
                  processObjectTypeId: "PortCall",
                  logObjectTypeId: "PortCallProcessLog",
                  fields: {
                    processId: "portCallId",
                    oldState: "oldState",
                    newState: "newState",
                    timestamp: "occurredAt",
                  },
                  occurrence: "last",
                  transitions: [{ oldState: "planned", newState: "at_anchor" }],
                },
              },
            },
          ],
        },
      },
    });

    assert.equal(result.total, 1);
    assert.equal(result.totalMode, "exact");
    const query = queries.find((item) => item.sql.includes("saved_set_expression_"));
    assert.ok(query);
    assert.match(query.sql, /\sintersect\s/i);
    assert.match(query.sql, /row_number\(\) over/);
    assert.match(query.sql, /transition_rank = 1/);
    assert.match(query.sql, /retained_objects\.payload -> 'properties'/);
    assert.match(query.sql, /logs\.payload -> 'properties'/);
    assert.doesNotMatch(query.sql, /\boffset\b/i);
    assert.ok(query.params?.includes("at_anchor"));
    assert.ok(query.params?.includes("PortCallProcessLog"));
  });

  it("compiles conformance as exact base-minus-deviation set algebra", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client,
    } as never, async () => undefined);
    const scope = {
      sourceObjectSetId: "port-calls",
      sourceObjectTypeId: "PortCall",
      traversal: [],
    } as const;

    await persistence.queryObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      savedSetMembershipExpression: {
        targetIdentity: { kind: "object_id" },
        expression: {
          kind: "difference",
          base: { kind: "scope", scope },
          subtract: {
            kind: "scope",
            scope: {
              ...scope,
              retention: {
                kind: "process_conformance",
                afterTraversal: 0,
                processObjectTypeId: "PortCall",
                logObjectTypeId: "PortCallProcessLog",
                fields: {
                  processId: "portCallId",
                  oldState: "oldState",
                  newState: "newState",
                },
                result: "deviating",
                allowedStates: ["planned", "at_anchor"],
                allowedTransitions: [{ oldState: "planned", newState: "at_anchor" }],
              },
            },
          },
        },
      },
    });

    const query = queries.find((item) => item.sql.includes("saved_set_expression_"));
    assert.ok(query);
    assert.match(query.sql, /\sexcept\s/i);
    assert.match(query.sql, /coalesce\(log_new_state not in/i);
    assert.match(query.sql, /not \(\(log_old_state =/i);
    assert.ok(query.params?.includes("PortCallProcessLog"));
    assert.ok(query.params?.includes("planned"));
    assert.ok(query.params?.includes("at_anchor"));

    await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "PortCall",
      metric: { operation: "count" },
      savedSetMembershipExpression: {
        targetIdentity: { kind: "object_id" },
        expression: {
          kind: "difference",
          base: { kind: "scope", scope },
          subtract: {
            kind: "scope",
            scope: {
              ...scope,
              retention: {
                kind: "current_property_not_in",
                afterTraversal: 0,
                objectTypeId: "PortCall",
                propertyId: "status",
                values: ["planned", "at_anchor"],
              },
            },
          },
        },
      },
    });
    const aggregateQuery = queries.find((item) =>
      item.sql.includes("saved_set_expression_") && item.sql.includes("total_objects")
    );
    assert.ok(aggregateQuery);
    assert.match(aggregateQuery.sql, /\sexcept\s/i);
    assert.match(aggregateQuery.sql, /retained_objects\.payload -> 'properties'/i);
  });

  it("computes typed temporal metrics inside PostgreSQL and restores Ontology values", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const dateEpoch = Date.parse("2026-07-02T00:00:00.000Z");
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{ total_objects: 2, metric_value: dateEpoch }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Observation",
      metric: {
        operation: "average",
        propertyId: "observedDate",
        valueType: "date"
      }
    });

    assert.deepEqual(result, {
      totalObjects: 2,
      value: "2026-07-02",
      buckets: []
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /pg_input_is_valid/);
    assert.match(aggregation.sql, /\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$/);
    assert.match(aggregation.sql, /'date'/);
    assert.match(aggregation.sql, /extract\(epoch/);
    assert.match(aggregation.sql, /avg\(metric_value\)::double precision/);
    assert.deepEqual(aggregation.params?.slice(3), ["Observation", "observedDate"]);
  });

  it("restores grouped PostgreSQL timestamp metrics as ISO values", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const timestampEpoch = Date.parse("2026-07-02T03:04:05.000Z");
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{
                has_bucket: true,
                group_key: "active",
                object_count: 2,
                metric_value: timestampEpoch,
                total_objects: 2
              }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Observation",
      groupBy: { kind: "values", propertyId: "status", selection: "exact" },
      metric: {
        operation: "max",
        propertyId: "observedAt",
        valueType: "timestamp"
      },
      limit: 20
    });

    assert.deepEqual(result, {
      totalObjects: 2,
      buckets: [{
        key: "active",
        objectCount: 2,
        metricValue: "2026-07-02T03:04:05.000Z"
      }]
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /timestamp with time zone/);
    assert.match(aggregation.sql, /\[0-9\]\{2\}T\[0-9\]\{2\}:/);
    assert.match(aggregation.sql, /::timestamptz/);
    assert.match(aggregation.sql, /max\(metric_value\)::double precision/);
    assert.deepEqual(aggregation.params?.slice(3), [
      "Observation",
      "status",
      "observedAt",
      20
    ]);
  });

  it("parameterizes numeric range grouping and metric properties", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [{
                has_bucket: true,
                // PostgreSQL JSONB returns object keys in canonical order,
                // which is not necessarily the request-side insertion order.
                group_key: { max: 10, min: 0, label: "low" },
                object_count: 2,
                metric_value: 4.5,
                total_objects: 3
              }]
            : [],
          rowCount: 1
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Measurement",
      groupBy: {
        kind: "ranges",
        propertyId: "score",
        ranges: [
          { min: 0, max: 10, label: "low" },
          { min: 10, max: 20, label: "high" }
        ]
      },
      metric: { operation: "average", propertyId: "duration" },
      limit: 20
    });

    assert.deepEqual(result, {
      totalObjects: 3,
      buckets: [
        {
          key: { min: 0, max: 10, label: "low" },
          objectCount: 2,
          metricValue: 4.5
        },
        {
          key: { min: 10, max: 20, label: "high" },
          objectCount: 0,
          metricValue: null
        }
      ]
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.doesNotMatch(aggregation.sql, /Measurement|score|duration|low|high/);
    assert.match(aggregation.sql, /avg\(metric_value\)::double precision/);
    assert.deepEqual(aggregation.params?.slice(3), [
      "Measurement",
      "score",
      0,
      10,
      JSON.stringify({ min: 0, max: 10, label: "low" }),
      10,
      20,
      JSON.stringify({ min: 10, max: 20, label: "high" }),
      "duration",
      2
    ]);
  });

  it("pushes typed temporal and fixed-width grouping through the shared bucket function", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [
                {
                  has_bucket: true,
                  group_key: {
                    min: "2026-08-01T00:00:00.000Z",
                    max: "2026-08-02T00:00:00.000Z"
                  },
                  segment_key: { min: 10, max: 15 },
                  object_count: 1,
                  parent_object_count: 2,
                  metric_value: 1,
                  total_objects: 3
                },
                {
                  has_bucket: true,
                  group_key: {
                    min: "2026-08-01T00:00:00.000Z",
                    max: "2026-08-02T00:00:00.000Z"
                  },
                  segment_key: { min: 0, max: 5 },
                  object_count: 1,
                  parent_object_count: 2,
                  metric_value: 1,
                  total_objects: 3
                }
              ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Observation",
      groupBy: {
        kind: "temporal",
        propertyId: "observedAt",
        valueType: "timestamp",
        unit: "day"
      },
      segmentBy: {
        kind: "fixed_width",
        propertyId: "temperature",
        width: 5
      },
      metric: { operation: "count" },
      limit: 20
    });

    assert.deepEqual(result, {
      totalObjects: 3,
      buckets: [{
        key: {
          min: "2026-08-01T00:00:00.000Z",
          max: "2026-08-02T00:00:00.000Z"
        },
        objectCount: 2,
        metricValue: null,
        segments: [
          { key: { min: 0, max: 5 }, objectCount: 1, metricValue: 1 },
          { key: { min: 10, max: 15 }, objectCount: 1, metricValue: 1 }
        ]
      }]
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.equal(
      (aggregation.sql.match(/platform_object_aggregation_bucket_key/g) ?? []).length,
      2
    );
    assert.deepEqual(aggregation.params?.slice(3), [
      "Observation",
      "observedAt",
      "temporal",
      null,
      "timestamp",
      "day",
      1,
      "temperature",
      "fixed_width",
      5,
      null,
      null,
      null,
      10_000
    ]);
  });

  it("pushes segmentBy into PostgreSQL and returns three-dimensional buckets", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("with filtered as")
            ? [
                {
                  has_bucket: true,
                  group_key: "A",
                  segment_key: "x",
                  object_count: 2,
                  metric_value: 2,
                  parent_object_count: 2,
                  total_objects: 3
                },
                {
                  has_bucket: true,
                  group_key: "A",
                  segment_key: "y",
                  object_count: 1,
                  metric_value: 1,
                  parent_object_count: 2,
                  total_objects: 3
                },
                {
                  has_bucket: true,
                  group_key: "B",
                  segment_key: "y",
                  object_count: 1,
                  metric_value: 1,
                  parent_object_count: 1,
                  total_objects: 3
                }
              ]
            : [],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const result = await persistence.aggregateObjects("foundry-platform", {
      ...TEST_TENANT, objectTypeId: "Measurement",
      groupBy: { kind: "values", propertyId: "group", selection: "exact" },
      segmentBy: { kind: "values", propertyId: "tag", selection: "top" },
      metric: { operation: "count" },
      limit: 20
    });

    assert.deepEqual(result, {
      totalObjects: 3,
      buckets: [
        {
          key: "A",
          objectCount: 2,
          metricValue: null,
          segments: [
            { key: "x", objectCount: 2, metricValue: 2 },
            { key: "y", objectCount: 1, metricValue: 1 }
          ]
        },
        {
          key: "B",
          objectCount: 1,
          metricValue: null,
          segments: [{ key: "y", objectCount: 1, metricValue: 1 }]
        }
      ]
    });
    const aggregation = queries.find((query) => query.sql.includes("with filtered as"));
    assert.ok(aggregation);
    assert.match(aggregation.sql, /as segment_value/);
    assert.match(aggregation.sql, /jsonb_array_elements/);
    assert.match(aggregation.sql, /select distinct object_type_id/);
    assert.match(aggregation.sql, /count\(distinct \(object_type_id, object_id\)\)/);
    assert.match(aggregation.sql, /group by group_key, segment_key/);
    assert.deepEqual(aggregation.params?.slice(3), ["Measurement", "group", "tag", 20]);
  });

});

function conditionalSecurityPlan(objectTypeId: string, propertyId: string, principalAttribute: string) {
  return {
    kind: "object_security" as const,
    objectTypes: [{
      id: objectTypeId,
      label: objectTypeId,
      description: objectTypeId,
      category: "entity" as const,
      primaryKey: "id",
      displayField: "id",
      dataSources: [objectTypeId.toLowerCase()],
      properties: [
        { id: "id", label: "ID", type: "string" as const, required: true },
        { id: propertyId, label: propertyId, type: "string" as const }
      ],
      tools: [],
      security: {
        inheritance: "override" as const,
        objectPolicies: [{
          id: `${objectTypeId}-policy`,
          label: `${objectTypeId} policy`,
          status: "ready" as const,
          condition: {
            kind: "comparison" as const,
            left: { kind: "object_property" as const, propertyId },
            operator: "equals" as const,
            right: { kind: "principal" as const, attribute: principalAttribute }
          }
        }],
        propertyPolicies: []
      }
    }],
    principal: {
      id: "user-1",
      attributes: {
        employeeId: "employee-1",
        region: "APAC"
      }
    }
  };
}
