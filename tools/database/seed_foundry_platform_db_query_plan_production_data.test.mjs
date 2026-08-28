import assert from "node:assert/strict";
import test from "node:test";

import {
  buildQueryPlanProductionSeedPlan,
  defaultQueryPlanProductionSeedOptions,
  estimateQueryPlanProductionSeedRows,
  parseQueryPlanProductionSeedArgs,
  runPostgresQueryPlanProductionSeed
} from "./seed_foundry_platform_db_query_plan_production_data.mjs";
import {
  queryPlanProbeFixtureRows,
  queryPlanProbeFixtureTables,
  queryPlanProbeTenant
} from "./run_foundry_platform_db_query_plan_probe.mjs";

test("parseQueryPlanProductionSeedArgs defaults to dry-run production-sized seed", () => {
  assert.deepEqual(parseQueryPlanProductionSeedArgs([]), {
    execute: false,
    cleanup: false,
    cleanupAfter: false,
    isolatedDatabase: false,
    strict: false,
    allowSeqscan: false,
    rows: defaultQueryPlanProductionSeedOptions.rows,
    productionMinRows: defaultQueryPlanProductionSeedOptions.productionMinRows,
    requiredProductionSizedQueries: defaultQueryPlanProductionSeedOptions.requiredProductionSizedQueries
  });
});

test("parseQueryPlanProductionSeedArgs accepts execution, cleanup, and review thresholds", () => {
  assert.deepEqual(
    parseQueryPlanProductionSeedArgs([
      "--yes",
      "--cleanup",
      "--cleanup-after",
      "--isolated-database",
      "--strict",
      "--allow-seqscan",
      "--rows",
      "25000",
      "--production-min-rows",
      "20000",
      "--require-production-sized-queries",
      "4"
    ]),
    {
      execute: true,
      cleanup: true,
      cleanupAfter: true,
      isolatedDatabase: true,
      strict: true,
      allowSeqscan: true,
      rows: 25_000,
      productionMinRows: 20_000,
      requiredProductionSizedQueries: 4
    }
  );
});

test("buildQueryPlanProductionSeedPlan reuses the full hot-read fixture surface", () => {
  const plan = buildQueryPlanProductionSeedPlan({
    execute: true,
    rows: 10_000,
    productionMinRows: 10_000,
    requiredProductionSizedQueries: 2
  });

  assert.equal(plan.mode, "seed");
  assert.equal(plan.execute, true);
  assert.equal(plan.cleanupAfter, false);
  assert.equal(plan.isolatedDatabase, false);
  assert.deepEqual(plan.tenant, queryPlanProbeTenant);
  assert.equal(plan.fixtureTables.length, queryPlanProbeFixtureTables.length);
  assert.equal(
    plan.fixtureTables.find((table) => table.table === "platform_project_resource_search_projection")?.targetRows,
    queryPlanProbeFixtureRows("platform_project_resource_search_projection", 10_000)
  );
  assert.equal(
    plan.fixtureTables.find((table) => table.table === "platform_object_links")?.estimatedRows,
    estimateQueryPlanProductionSeedRows("platform_object_links", 10_000)
  );
  assert.equal(
    plan.fixtureTables.find((table) => table.table === "platform_global_search_snapshots")?.estimatedRows,
    1
  );
  assert.equal(plan.productionReview.minProductionRows, 10_000);
  assert.equal(plan.productionReview.requiredProductionSizedQueries, 2);
  assert.equal(
    plan.totalPlannedRows,
    plan.fixtureTables.reduce((total, table) => total + table.estimatedRows, 0)
  );
});

test("runPostgresQueryPlanProductionSeed plans without touching PostgreSQL by default", async () => {
  const client = {
    async query() {
      throw new Error("dry-run should not query PostgreSQL");
    }
  };

  const result = await runPostgresQueryPlanProductionSeed(client, {
    execute: false,
    rows: 10_000
  });

  assert.equal(result.status, "planned");
  assert.equal(result.mode, "seed");
  assert.equal(result.summary.status, "planned");
  assert.equal(result.summary.totalPlannedRows, result.plan.totalPlannedRows);
});

test("runPostgresQueryPlanProductionSeed refuses persistent fixtures outside an explicitly isolated database", async () => {
  const client = {
    async query() {
      throw new Error("isolation guard must run before PostgreSQL mutation");
    }
  };
  await assert.rejects(
    runPostgresQueryPlanProductionSeed(client, { execute: true, rows: 1 }),
    /requires --isolated-database/u
  );
});

test("runPostgresQueryPlanProductionSeed cleanup deletes only the seed tenant namespace", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("delete from ")) return { rows: [], rowCount: 3 };
      if (
        sql.startsWith("/* foundry-db-diagnostic:query-plan-fixture */")
        && sql.includes("select count(*)::int as count")
      ) return { rows: [{ count: 3 }], rowCount: 1 };
      if (sql.includes("select count(*)::int as count")) return { rows: [{ count: 0 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  };

  const result = await runPostgresQueryPlanProductionSeed(client, {
    execute: true,
    cleanup: true
  });

  assert.equal(result.status, "ok");
  assert.equal(result.mode, "cleanup");
  assert.equal(result.deletedRows.length, queryPlanProbeFixtureTables.length);
  assert.equal(result.summary.deletedRows, queryPlanProbeFixtureTables.length * 3);
  assert.equal(result.summary.residualRows, 0);
  assert.ok(queries.some((query) =>
    query.sql.includes("set_config('foundry.organization_id'")
    && query.params[0] === queryPlanProbeTenant.organizationId
    && query.params[1] === queryPlanProbeTenant.spaceId
  ));
  const deletes = queries.filter((query) => query.sql.includes("delete from "));
  assert.ok(deletes.every((query) =>
    query.params[0] === queryPlanProbeTenant.organizationId
    && query.params[1] === queryPlanProbeTenant.spaceId
  ));
  assert.ok(deletes.every((query) =>
    query.sql.includes("delete from platform_auth_")
    || query.params[2] === queryPlanProbeTenant.namespace
  ));
});

test("runPostgresQueryPlanProductionSeed automatically retires committed fixtures after a post-commit failure", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("select count(*)::int as count")) {
        return { rows: [{ count: 0 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  };
  let analyzeFailed = false;
  const maintenanceClient = {
    async query(sql) {
      if (sql.includes("from pg_roles roles")) {
        return { rows: [{ role_name: "fixture-owner", unauthorized_tables: [] }], rowCount: 1 };
      }
      if (sql.startsWith("analyze ") && !analyzeFailed) {
        analyzeFailed = true;
        throw new Error("synthetic analyze failure");
      }
      return { rows: [], rowCount: 0 };
    }
  };

  await assert.rejects(
    runPostgresQueryPlanProductionSeed(client, {
      execute: true,
      rows: 1,
      isolatedDatabase: true,
      cleanupClient: maintenanceClient
    }),
    /synthetic analyze failure/u
  );

  assert.equal(analyzeFailed, true);
  assert.equal(
    queries.filter((query) =>
      query.sql.includes("delete from platform_data_connection_mirror_generations")
    ).length,
    2
  );
  assert.equal(
    queries.some((query) =>
      query.sql.includes("delete from platform_data_connection_mirror_generation_rows")
      || query.sql.includes("delete from platform_data_connection_mirror_generation_events")
    ),
    false
  );
});
