import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio advanced aggregate execution", () => {
  it("supports distinct, conditional, boolean, and mean aggregates", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT COUNT(DISTINCT status) AS status_count,
               COUNT_IF(completed_at IS NULL) AS incomplete_count,
               BOOL_AND(business_id <= 20) AS all_in_range,
               BOOL_OR(status = 'missed') AS has_missed,
               MEAN(business_id) AS mean_id
        FROM service_visits
        WHERE business_id <= 20
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      status_count: 3,
      incomplete_count: 3,
      all_in_range: true,
      has_missed: true,
      mean_id: 10.5
    }]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "long",
      "long",
      "boolean",
      "boolean",
      "double"
    ]);
  });

  it("implements sample and population statistics with NULL-safe cardinality", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT STDDEV(business_id) AS sample_stddev,
               STDDEV_SAMP(business_id) AS explicit_sample_stddev,
               STDDEV_POP(business_id) AS population_stddev,
               VARIANCE(business_id) AS sample_variance,
               VAR_SAMP(business_id) AS explicit_sample_variance,
               VAR_POP(business_id) AS population_variance
        FROM service_visits
        WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    assert.equal(row.sample_stddev, 1);
    assert.equal(row.explicit_sample_stddev, 1);
    assert.ok(Math.abs(Number(row.population_stddev) - Math.sqrt(2 / 3)) < 1e-12);
    assert.equal(row.sample_variance, 1);
    assert.equal(row.explicit_sample_variance, 1);
    assert.ok(Math.abs(Number(row.population_variance) - (2 / 3)) < 1e-12);

    const singleton = await queryService().execute({
      sql: `
        SELECT STDDEV(business_id) AS sample_stddev,
               STDDEV_POP(business_id) AS population_stddev
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });
    assert.deepEqual(singleton.execution.result.rows, [{
      sample_stddev: null,
      population_stddev: 0
    }]);
  });

  it("matches advanced aggregate expressions in HAVING", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               COUNT(DISTINCT contract_id) AS contracts,
               COUNT_IF(completed_at IS NULL) AS incomplete,
               STDDEV_POP(business_id) AS spread
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY status
        HAVING COUNT_IF(completed_at IS NULL) > 0
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows.map((row) => ({
      status: row.status,
      contracts: row.contracts,
      incomplete: row.incomplete
    })), [
      { status: "missed", contracts: 2, incomplete: 2 },
      { status: "rescheduled", contracts: 1, incomplete: 1 }
    ]);
  });

  it("reuses the aggregate kernel for ordered windows", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               COUNT(completed_at) OVER (ORDER BY business_id) AS completed_count,
               MEAN(business_id) OVER (ORDER BY business_id) AS running_mean,
               VAR_POP(business_id) OVER (ORDER BY business_id) AS running_variance
        FROM service_visits
        WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, completed_count: 1, running_mean: 1, running_variance: 0 },
      { business_id: 2, completed_count: 2, running_mean: 1.5, running_variance: 0.25 },
      { business_id: 3, completed_count: 3, running_mean: 2, running_variance: 2 / 3 }
    ]);
  });

  it("composes advanced aggregates through CTAS with dataset lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_metrics AS
        SELECT status, incomplete
        FROM (
          SELECT status, COUNT_IF(completed_at IS NULL) AS incomplete
          FROM service_visits
          WHERE business_id <= 20
          GROUP BY status
        ) grouped_visits
        WHERE incomplete > 0
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { status: "missed", incomplete: 2 },
      { status: "rescheduled", incomplete: 1 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for unsupported distinct and invalid aggregate types", async () => {
    for (const sql of [
      "SELECT SUM(DISTINCT business_id) AS value FROM service_visits",
      "SELECT STDDEV(status) AS value FROM service_visits",
      "SELECT BOOL_AND(status) AS value FROM service_visits",
      "SELECT COUNT_IF() AS value FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape);
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-advanced-aggregate-test" },
    persistence: fakePersistence()
  });
}
