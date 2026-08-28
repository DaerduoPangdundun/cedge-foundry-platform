import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { sqlApproxCountDistinctEvaluate } from "./platform_sql_studio_approx_distinct_sql.js";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio approximate distinct execution", () => {
  it("uses a deterministic HLL++ sketch within a three-sigma error bound", () => {
    const values = Array.from({ length: 20_002 }, (_, index) =>
      index >= 20_000 ? null : index % 10_000
    );
    const defaultEstimate = sqlApproxCountDistinctEvaluate({ values }, invalid);
    const preciseEstimate = sqlApproxCountDistinctEvaluate({
      values,
      relativeSd: 0.01
    }, invalid);

    assert.ok(relativeError(defaultEstimate, 10_000) <= 0.15);
    assert.ok(relativeError(preciseEstimate, 10_000) <= 0.03);
    assert.equal(
      sqlApproxCountDistinctEvaluate({ values }, invalid),
      defaultEstimate
    );
  });

  it("ignores NULLs, returns zero for empty input, and supports every scalar type", () => {
    assert.equal(sqlApproxCountDistinctEvaluate({
      values: [null, null]
    }, invalid), 0);
    assert.equal(sqlApproxCountDistinctEvaluate({
      values: ["ready", "ready", 1, 1, true, true, null],
      relativeSd: 0.01
    }, invalid), 3);
  });

  it("executes default and explicit relativeSD signatures with LONG output", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT APPROX_COUNT_DISTINCT(status) AS statuses,
               APPROX_COUNT_DISTINCT(contract_id) AS contracts,
               APPROX_COUNT_DISTINCT(contract_id, 0.01) AS precise_contracts
        FROM service_visits
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    assert.equal(row.statuses, 3);
    assert.ok(relativeError(Number(row.contracts), 72) <= 0.10);
    assert.ok(relativeError(Number(row.precise_contracts), 72) <= 0.03);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "long",
      "long",
      "long"
    ]);
  });

  it("supports grouped and unprojected approximate HAVING aggregates", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               APPROX_COUNT_DISTINCT(contract_id, 0.01) AS contracts
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY status
        HAVING APPROX_COUNT_DISTINCT(business_id, 0.01) > 1
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { status: "completed", contracts: 17 },
      { status: "missed", contracts: 2 }
    ]);
  });

  it("reuses the sketch for ordered aggregate windows", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               APPROX_COUNT_DISTINCT(status, 0.01)
                 OVER (ORDER BY business_id) AS running_statuses,
               APPROX_COUNT_DISTINCT(business_id)
                 OVER (ORDER BY business_id) AS running_visits
        FROM service_visits
        WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, running_statuses: 1, running_visits: 1 },
      { business_id: 2, running_statuses: 1, running_visits: 2 },
      { business_id: 3, running_statuses: 1, running_visits: 3 }
    ]);
  });

  it("composes approximate cardinality through CTAS with lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_cardinality AS
        SELECT APPROX_COUNT_DISTINCT(contract_id, 0.01) AS contracts
        FROM service_visits
        WHERE business_id <= 20
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{ contracts: 20 }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for malformed signatures and unsafe precision requests", async () => {
    for (const sql of [
      "SELECT APPROX_COUNT_DISTINCT() AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, 0.05, 1) AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, '0.05') AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, business_id) AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, 0.5) AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, 0.00001) AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(DISTINCT status) AS value FROM service_visits",
      "SELECT APPROX_COUNT_DISTINCT(status, 0.5) OVER (ORDER BY business_id) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-approx-distinct-test" },
    persistence: fakePersistence()
  });
}

function relativeError(estimate: number, exact: number): number {
  return Math.abs(estimate - exact) / exact;
}

function invalid(): Error {
  return new Error("invalid approximate distinct aggregate");
}
