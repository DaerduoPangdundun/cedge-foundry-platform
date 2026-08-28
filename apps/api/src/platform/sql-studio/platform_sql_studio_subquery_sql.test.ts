import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio inline subquery execution", () => {
  it("executes a filtered FROM subquery without requiring an alias", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT business_id, status
        FROM (
          SELECT business_id, status
          FROM service_visits
          WHERE status = 'missed'
        )
        WHERE business_id < 30
        ORDER BY business_id
        LIMIT 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 14, status: "missed" },
      { business_id: 17, status: "missed" },
      { business_id: 28, status: "missed" }
    ]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
    assert.equal(response.workspace.history[0]?.sourceTableId, "service_visits");
  });

  it("applies relation column aliases to subquery output", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT visit_id, visit_status
        FROM (
          SELECT business_id, status
          FROM service_visits
          WHERE business_id <= 2
        ) AS visits (visit_id, visit_status)
        ORDER BY visit_id DESC
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { visit_id: 2, visit_status: "completed" },
      { visit_id: 1, visit_status: "completed" }
    ]);
  });

  it("joins two independently evaluated inline subqueries", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT left_rows.business_id, right_rows.status
        FROM (
          SELECT business_id
          FROM service_visits
          WHERE business_id <= 3
        ) left_rows
        JOIN (
          SELECT business_id, status
          FROM service_visits
          WHERE business_id >= 2 AND business_id <= 4
        ) right_rows
          ON left_rows.business_id = right_rows.business_id
        ORDER BY left_rows.business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 2, status: "completed" },
      { business_id: 3, status: "completed" }
    ]);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
  });

  it("composes a CTE and set query inside an outer aggregate subquery", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT COUNT(*) AS combined_count
        FROM (
          WITH early_visits AS (
            SELECT business_id FROM service_visits WHERE business_id <= 2
          )
          SELECT business_id FROM early_visits
          UNION
          SELECT business_id FROM service_visits WHERE business_id = 3
        ) combined
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{ combined_count: 3 }]);
  });

  it("materializes subquery results with expanded base-dataset lineage", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE early_visit_statuses AS
        SELECT status
        FROM (
          SELECT DISTINCT status
          FROM service_visits
          WHERE business_id <= 5
        ) statuses
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{ status: "completed" }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("rejects malformed, duplicate, and mismatched inline relations", async () => {
    const service = queryService();
    for (const sql of [
      "SELECT * FROM (SELECT * FROM service_visits",
      "SELECT * FROM (SELECT business_id FROM service_visits) rows JOIN (SELECT business_id FROM service_visits) rows ON rows.business_id = rows.business_id",
      "SELECT * FROM (SELECT business_id FROM service_visits) AS rows (id, status)"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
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
    storage: { namespace: "sql-studio-subquery-test" },
    persistence: fakePersistence()
  });
}
