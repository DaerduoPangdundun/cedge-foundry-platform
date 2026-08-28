import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio named expression execution", () => {
  it("executes the official arithmetic named-expression shape", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, business_id * 1.1 AS adjusted_id
        FROM service_visits
        ORDER BY adjusted_id DESC
        LIMIT 2
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["adjusted_id", "double"]
    ]);
    assert.deepEqual(response.execution.result.rows, [
      { business_id: 72, adjusted_id: 79.2 },
      { business_id: 71, adjusted_id: 78.10000000000001 }
    ]);
  });

  it("honors arithmetic precedence, parentheses, and numeric scalar functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               (business_id + 2) * 3 AS score,
               MOD(business_id, 2) AS remainder,
               POWER(business_id, 2) AS squared
        FROM service_visits
        WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, score: 9, remainder: 1, squared: 1 },
      { business_id: 2, score: 12, remainder: 0, squared: 4 },
      { business_id: 3, score: 15, remainder: 1, squared: 9 }
    ]);
  });

  it("evaluates string and null-handling scalar functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT name,
               UPPER(name) AS upper_name,
               LENGTH(name) AS name_length,
               CONCAT(status, '-', name) AS visit_label,
               COALESCE(completed_at, 0) AS completion_value,
               NULLIF(status, 'completed') AS exceptional_status
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      name: "visit-12",
      upper_name: "VISIT-12",
      name_length: 8,
      visit_label: "rescheduled-visit-12",
      completion_value: 0,
      exceptional_status: "rescheduled"
    }]);
  });

  it("supports wildcard projections mixed with a computed expression", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT *, business_id * 2 AS doubled_id
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.rows[0]?.business_id, 1);
    assert.equal(response.execution.result.rows[0]?.doubled_id, 2);
    assert.equal(response.execution.result.columns.at(-1)?.id, "doubled_id");
  });

  it("composes computed columns through a subquery and preserves CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE high_adjusted_visits AS
        SELECT business_id, adjusted_id
        FROM (
          SELECT business_id, business_id * 2 AS adjusted_id
          FROM service_visits
        ) adjusted_visits
        WHERE adjusted_id >= 140
        ORDER BY adjusted_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, adjusted_id: 140 },
      { business_id: 71, adjusted_id: 142 },
      { business_id: 72, adjusted_id: 144 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for unknown functions, invalid types, and division by zero", async () => {
    for (const sql of [
      "SELECT MYSTERY(business_id) AS value FROM service_visits",
      "SELECT status + 1 AS value FROM service_visits",
      "SELECT business_id / 0 AS value FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection);
          return true;
        }
      );
    }
  });
});

describe("SQL Studio standalone expression execution", () => {
  it("executes scalar SELECT projections without requiring a data source", async () => {
    const response = await queryService().execute({
      sql: "SELECT 42 AS official_private_check"
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["official_private_check", "long"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{ official_private_check: 42 }]);
    assert.equal(response.execution.result.updatedVia, "SQL Studio scalar query");
  });

  it("keeps scalar expressions isolated from keywords in string literals", async () => {
    const response = await queryService().execute({
      sql: "SELECT length('hello') AS size, 'from' AS label"
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{ size: 5, label: "from" }]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.id), ["size", "label"]);
  });

  it("honors DISTINCT and LIMIT for scalar projections", async () => {
    const response = await queryService().execute({
      sql: "SELECT DISTINCT 1 AS value LIMIT 0"
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, []);
    assert.equal(response.execution.rowLimit, 0);
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-expression-test" },
    persistence: fakePersistence()
  });
}
