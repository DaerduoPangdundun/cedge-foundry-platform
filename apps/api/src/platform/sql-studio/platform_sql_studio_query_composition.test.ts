import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio query composition", () => {
  it("executes SELECT DISTINCT before ordering and pagination", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-composition-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: "SELECT DISTINCT status FROM service_visits ORDER BY status LIMIT 10"
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { status: "completed" },
      { status: "missed" },
      { status: "rescheduled" }
    ]);
  });

  it("executes multiple CTEs with aggregate aliases, DISTINCT, and JOIN", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-composition-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: `
        WITH status_summary (status_name, visit_count) AS (
          SELECT status, COUNT(*)
          FROM service_visits
          GROUP BY status
        ),
        status_names AS (
          SELECT DISTINCT status
          FROM service_visits
        )
        SELECT summary.status_name, summary.visit_count
        FROM status_summary summary
        JOIN status_names names ON summary.status_name = names.status
        WHERE summary.visit_count > 0
        ORDER BY summary.visit_count DESC
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.rows.length, 3);
    assert.equal(response.execution.result.rows[0]?.status_name, "completed");
    assert.equal(response.execution.result.rows.reduce(
      (total, row) => total + Number(row.visit_count),
      0
    ), 72);
    assert.deepEqual(response.execution.result.inputs, ["service_visits"]);
    assert.equal(response.workspace.history[0]?.sourceTableId, "service_visits");
  });

  it("honors LIMIT inside a CTE before the outer query runs", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-composition-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: `
        WITH first_three AS (
          SELECT business_id
          FROM service_visits
          ORDER BY business_id
          LIMIT 3
        )
        SELECT COUNT(*) AS selected_count
        FROM first_three
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{ selected_count: 3 }]);
  });

  it("materializes a CTE result with expanded base-dataset lineage", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-composition-test" },
      persistence: fakePersistence()
    });

    const response = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE completed_visit_statuses AS
        WITH completed AS (
          SELECT DISTINCT status
          FROM service_visits
          WHERE status = 'completed'
        )
        SELECT * FROM completed
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{ status: "completed" }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
    assert.equal(response.workspace.lineage.edges.some((edge) =>
      edge.from === "service_visits" && edge.to === "completed_visit_statuses"
    ), true);
  });

  it("rejects recursive and malformed CTEs instead of partially executing them", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-composition-test" },
      persistence: fakePersistence()
    });

    for (const sql of [
      "WITH RECURSIVE visits AS (SELECT * FROM service_visits) SELECT * FROM visits",
      "WITH visits AS SELECT * FROM service_visits SELECT * FROM visits"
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
