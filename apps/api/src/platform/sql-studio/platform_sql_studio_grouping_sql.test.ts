import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio advanced grouping execution", () => {
  it("executes ROLLUP detail rows, subtotals, and a grand total", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               COUNT(*) AS visits,
               GROUPING(status) AS is_total
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY ROLLUP(status)
        ORDER BY is_total, status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { status: "completed", visits: 17, is_total: 0 },
      { status: "missed", visits: 2, is_total: 0 },
      { status: "rescheduled", visits: 1, is_total: 0 },
      { status: null, visits: 20, is_total: 1 }
    ]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "string",
      "long",
      "long"
    ]);
  });

  it("executes every CUBE grouping level and distinguishes subtotal NULLs", async () => {
    const response = await queryService().execute({
      sql: `
        WITH visit_completion AS (
          SELECT status,
                 completed_at IS NOT NULL AS is_completed
          FROM service_visits
          WHERE business_id <= 20
        )
        SELECT status,
               is_completed,
               GROUPING(status) AS status_grouped,
               GROUPING(is_completed) AS completion_grouped,
               COUNT(*) AS visits
        FROM visit_completion
        GROUP BY CUBE(status, is_completed)
      `
    }, { projectId: "project-one" });

    const normalized = response.execution.result.rows.map((row) => JSON.stringify(row)).sort();
    assert.deepEqual(normalized, [
      { status: "completed", is_completed: true, status_grouped: 0, completion_grouped: 0, visits: 17 },
      { status: "missed", is_completed: false, status_grouped: 0, completion_grouped: 0, visits: 2 },
      { status: "rescheduled", is_completed: false, status_grouped: 0, completion_grouped: 0, visits: 1 },
      { status: "completed", is_completed: null, status_grouped: 0, completion_grouped: 1, visits: 17 },
      { status: "missed", is_completed: null, status_grouped: 0, completion_grouped: 1, visits: 2 },
      { status: "rescheduled", is_completed: null, status_grouped: 0, completion_grouped: 1, visits: 1 },
      { status: null, is_completed: true, status_grouped: 1, completion_grouped: 0, visits: 17 },
      { status: null, is_completed: false, status_grouped: 1, completion_grouped: 0, visits: 3 },
      { status: null, is_completed: null, status_grouped: 1, completion_grouped: 1, visits: 20 }
    ].map((row) => JSON.stringify(row)).sort());
  });

  it("distinguishes source NULL keys from the ROLLUP subtotal marker", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT completed_at,
               GROUPING(completed_at) AS completed_at_grouped,
               COUNT(*) AS visits
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
        GROUP BY ROLLUP(completed_at)
        ORDER BY completed_at_grouped, completed_at
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { completed_at: 1745791382000000, completed_at_grouped: 0, visits: 1 },
      { completed_at: null, completed_at_grouped: 0, visits: 2 },
      { completed_at: null, completed_at_grouped: 1, visits: 3 }
    ]);
  });

  it("supports explicit GROUPING SETS and mixed grouping elements", async () => {
    const explicit = await queryService().execute({
      sql: `
        SELECT status,
               GROUPING(status) AS is_total,
               COUNT(*) AS visits
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY GROUPING SETS ((status), ())
        ORDER BY is_total, status
      `
    }, { projectId: "project-one" });
    assert.deepEqual(explicit.execution.result.rows, [
      { status: "completed", is_total: 0, visits: 17 },
      { status: "missed", is_total: 0, visits: 2 },
      { status: "rescheduled", is_total: 0, visits: 1 },
      { status: null, is_total: 1, visits: 20 }
    ]);

    const mixed = await queryService().execute({
      sql: `
        WITH visit_completion AS (
          SELECT status,
                 completed_at IS NOT NULL AS is_completed
          FROM service_visits
          WHERE business_id <= 20
        )
        SELECT status,
               is_completed,
               GROUPING(is_completed) AS completion_grouped,
               COUNT(*) AS visits
        FROM visit_completion
        GROUP BY status, ROLLUP(is_completed)
      `
    }, { projectId: "project-one" });
    assert.equal(mixed.execution.result.rows.length, 6);
    assert.equal(
      mixed.execution.result.rows.filter((row) => row.completion_grouped === 1).length,
      3
    );
  });

  it("supports unprojected GROUPING expressions in HAVING and CAST", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT COUNT(*) AS visits,
               CAST(GROUPING(status) AS BOOLEAN) AS is_total
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY ROLLUP(status)
        HAVING GROUPING(status) = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{ visits: 20, is_total: true }]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "long",
      "boolean"
    ]);
  });

  it("composes ROLLUP through CTAS with base-dataset lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_rollup AS
        SELECT status,
               GROUPING(status) AS is_total,
               COUNT(*) AS visits
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY ROLLUP(status)
        ORDER BY is_total, status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { status: "completed", is_total: 0, visits: 17 },
      { status: "missed", is_total: 0, visits: 2 },
      { status: "rescheduled", is_total: 0, visits: 1 },
      { status: null, is_total: 1, visits: 20 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for malformed or context-invalid grouping constructs", async () => {
    for (const sql of [
      "SELECT GROUPING(status) AS value FROM service_visits GROUP BY status",
      "SELECT GROUPING(status, business_id) AS value FROM service_visits GROUP BY ROLLUP(status)",
      "SELECT status, COUNT(*) AS value FROM service_visits GROUP BY ROLLUP()",
      "SELECT status, COUNT(*) AS value FROM service_visits GROUP BY ROLLUP(status, status)",
      "SELECT status, COUNT(*) AS value FROM service_visits GROUP BY status, ROLLUP(status)",
      "SELECT status, COUNT(*) AS value FROM service_visits GROUP BY GROUPING SETS ((status),)",
      "SELECT GROUPING(name) AS value FROM service_visits GROUP BY ROLLUP(status)"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.ok([
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape,
            SQL_STUDIO_QUERY_ERROR_CODES.unknownField,
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection
          ].includes(queryError.details?.code as never));
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-grouping-test" },
    persistence: fakePersistence()
  });
}
