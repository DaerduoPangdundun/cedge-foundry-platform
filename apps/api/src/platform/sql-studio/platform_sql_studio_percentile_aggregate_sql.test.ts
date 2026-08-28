import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";
import {
  sqlPercentileEvaluate
} from "./platform_sql_studio_percentile_aggregate_sql.js";

describe("SQL Studio percentile aggregates", () => {
  it("interpolates exact scalar and array percentiles", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT PERCENTILE(business_id, 0.3) AS p30,
               PERCENTILE(business_id, ARRAY(0.25, 0.75)) AS quartiles
        FROM service_visits
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["p30", "double"],
      ["quartiles", "array"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      p30: 22.3,
      quartiles: [18.75, 54.25]
    }]);
  });

  it("applies exact integral frequency weights", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT PERCENTILE(business_id, 0.5, business_id) AS weighted_median
        FROM service_visits
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{ weighted_median: 51 }]);

    const literal = await queryService().execute({
      sql: `
        SELECT PERCENTILE(business_id, 0.5, 2) AS repeated_median
        FROM service_visits
      `
    }, { projectId: "project-one" });
    assert.deepEqual(literal.execution.result.rows, [{ repeated_median: 36.5 }]);
  });

  it("supports both approximate names and preserves scalar source type", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT PERCENTILE_APPROX(business_id, 0.5, 100) AS median,
               APPROX_PERCENTILE(business_id, ARRAY(0.1, 0.9), 100) AS deciles
        FROM service_visits
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["median", "long"],
      ["deciles", "array"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      median: 36,
      deciles: [8, 65]
    }]);
  });

  it("keeps approximate ranks inside the declared 1/accuracy bound", () => {
    const values = Array.from({ length: 10_000 }, (_, index) => index + 1);
    const result = sqlPercentileEvaluate({
      name: "percentile_approx",
      values,
      percentages: [0.1, 0.5, 0.9],
      percentageArray: true,
      accuracy: 100
    }, invalid) as number[];

    for (const [index, percentage] of [0.1, 0.5, 0.9].entries()) {
      const value = result[index]!;
      const observedRank = value;
      const expectedRank = percentage * values.length;
      assert.ok(
        Math.abs(observedRank - expectedRank) <= values.length / 100,
        `rank ${observedRank} exceeded the error bound around ${expectedRank}`
      );
    }
  });

  it("works through grouping, HAVING, and CTE materialization", async () => {
    const response = await queryService().execute({
      sql: `
        WITH percentiles AS (
          SELECT status,
                 PERCENTILE(business_id, 0.5) AS median_business_id
          FROM service_visits
          GROUP BY status
          HAVING PERCENTILE(business_id, 0.5) > 10
        )
        SELECT status, median_business_id
        FROM percentiles
        ORDER BY median_business_id
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.rows.length, 3);
    assert.ok(response.execution.result.rows.every((row) =>
      typeof row.median_business_id === "number"
      && row.median_business_id > 10
    ));
  });

  it("evaluates exact and approximate percentiles as aggregate windows", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               PERCENTILE(business_id, 0.5)
                 OVER (ORDER BY business_id) AS running_exact_median,
               PERCENTILE_APPROX(business_id, 0.5, 100)
                 OVER (ORDER BY business_id) AS running_approx_median
        FROM service_visits
        ORDER BY business_id
        LIMIT 4
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, running_exact_median: 1, running_approx_median: 1 },
      { business_id: 2, running_exact_median: 1.5, running_approx_median: 1 },
      { business_id: 3, running_exact_median: 2, running_approx_median: 2 },
      { business_id: 4, running_exact_median: 2.5, running_approx_median: 2 }
    ]);
  });

  it("composes percentile arrays through CTAS with lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_percentiles AS
        SELECT PERCENTILE(business_id, ARRAY(0.25, 0.5, 0.75)) AS quartiles
        FROM service_visits
        WHERE business_id <= 20
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      quartiles: [5.75, 10.5, 15.25]
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid signatures, probabilities, types, and accuracy", async () => {
    const statements = [
      "SELECT PERCENTILE(business_id) AS value FROM service_visits",
      "SELECT PERCENTILE(business_id, 1.1) AS value FROM service_visits",
      "SELECT PERCENTILE(status, 0.5) AS value FROM service_visits",
      "SELECT PERCENTILE(business_id, ARRAY()) AS value FROM service_visits",
      "SELECT PERCENTILE_APPROX(business_id, 0.5, 0) AS value FROM service_visits",
      "SELECT PERCENTILE_APPROX(business_id, 0.5, 1.5) AS value FROM service_visits",
      "SELECT PERCENTILE(business_id, 0.5, status) AS value FROM service_visits"
    ];
    for (const sql of statements) {
      await assert.rejects(
        queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          assert.equal(
            (error as { details?: { code?: string } }).details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape
          );
          return true;
        },
        sql
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    persistence: fakePersistence(),
    now: () => Date.parse("2026-07-30T00:00:00.000Z")
  });
}

function invalid(): Error {
  return new Error("invalid percentile");
}
