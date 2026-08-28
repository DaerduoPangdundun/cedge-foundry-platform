import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio bivariate aggregate execution", () => {
  it("computes correlation, covariance, and regression statistics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT CORR(business_id, business_id) AS correlation,
               COVAR_POP(business_id, business_id) AS population_covariance,
               COVAR_SAMP(business_id, business_id) AS sample_covariance,
               REGR_SLOPE(business_id, business_id) AS slope,
               REGR_INTERCEPT(business_id, business_id) AS intercept
        FROM service_visits
        WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    assert.equal(row.correlation, 1);
    assert.ok(Math.abs(Number(row.population_covariance) - (2 / 3)) < 1e-12);
    assert.equal(row.sample_covariance, 1);
    assert.equal(row.slope, 1);
    assert.equal(row.intercept, 0);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "double",
      "double",
      "double",
      "double",
      "double"
    ]);
  });

  it("preserves the official y/x direction for linear regression", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT REGR_SLOPE(scheduled_at, business_id) AS slope,
               REGR_INTERCEPT(scheduled_at, business_id) AS intercept
        FROM service_visits
        WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    assert.equal(row.slope, 960000000);
    assert.equal(row.intercept, 1745778660000000);
  });

  it("uses only pairwise non-null values and returns NULL for degenerate samples", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT CORR(completed_at, business_id) AS correlation,
               COVAR_POP(completed_at, business_id) AS population_covariance,
               COVAR_SAMP(completed_at, business_id) AS sample_covariance,
               REGR_SLOPE(completed_at, business_id) AS slope,
               REGR_INTERCEPT(completed_at, business_id) AS intercept
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      correlation: null,
      population_covariance: 0,
      sample_covariance: null,
      slope: null,
      intercept: null
    }]);
  });

  it("supports grouping and unprojected bivariate HAVING aggregates", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               CORR(business_id, business_id) AS correlation
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY status
        HAVING COVAR_POP(business_id, business_id) > 0
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { status: "completed", correlation: 1 },
      { status: "missed", correlation: 1 }
    ]);
  });

  it("composes bivariate aggregates through CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_regression AS
        SELECT slope, intercept
        FROM (
          SELECT REGR_SLOPE(scheduled_at, business_id) AS slope,
                 REGR_INTERCEPT(scheduled_at, business_id) AS intercept
          FROM service_visits
          WHERE business_id <= 20
        ) regression_metrics
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      slope: 960000000,
      intercept: 1745778660000000
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid signatures and non-numeric inputs", async () => {
    for (const sql of [
      "SELECT CORR(business_id) AS value FROM service_visits",
      "SELECT COVAR_POP(business_id, business_id, business_id) AS value FROM service_visits",
      "SELECT COVAR_SAMP(status, business_id) AS value FROM service_visits",
      "SELECT REGR_SLOPE(business_id, name) AS value FROM service_visits",
      "SELECT REGR_INTERCEPT(DISTINCT business_id, business_id) AS value FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.ok([
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape,
            SQL_STUDIO_QUERY_ERROR_CODES.unknownField
          ].includes(queryError.details?.code as never));
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-bivariate-aggregate-test" },
    persistence: fakePersistence()
  });
}
