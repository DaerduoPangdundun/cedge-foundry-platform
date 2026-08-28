import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio set query execution", () => {
  it("implements UNION distinct and UNION ALL multiplicity", async () => {
    const service = queryService();
    const distinct = await service.execute({
      sql: `
        SELECT status FROM service_visits WHERE status = 'missed'
        UNION
        SELECT status FROM service_visits WHERE status = 'missed'
      `
    }, { projectId: "project-one" });
    const all = await service.execute({
      sql: `
        SELECT status FROM service_visits WHERE status = 'missed'
        UNION ALL
        SELECT status FROM service_visits WHERE status = 'missed'
      `
    }, { projectId: "project-one" });

    assert.deepEqual(distinct.execution.result.rows, [{ status: "missed" }]);
    assert.equal(all.execution.result.rows.length > 2, true);
    assert.equal(all.execution.result.rows.length % 2, 0);
  });

  it("implements INTERSECT and EXCEPT by row value", async () => {
    const service = queryService();
    const intersect = await service.execute({
      sql: `
        SELECT business_id FROM service_visits WHERE business_id <= 5
        INTERSECT
        SELECT business_id FROM service_visits WHERE business_id >= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });
    const except = await service.execute({
      sql: `
        SELECT business_id FROM service_visits WHERE business_id <= 5
        EXCEPT
        SELECT business_id FROM service_visits WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(intersect.execution.result.rows, [
      { business_id: 3 },
      { business_id: 4 },
      { business_id: 5 }
    ]);
    assert.deepEqual(except.execution.result.rows, [
      { business_id: 4 },
      { business_id: 5 }
    ]);
  });

  it("preserves multiset counts for INTERSECT ALL and EXCEPT ALL", async () => {
    const service = queryService();
    const intersectAll = await service.execute({
      sql: `
        SELECT status FROM service_visits WHERE business_id <= 5
        INTERSECT ALL
        SELECT status FROM service_visits WHERE business_id <= 3
      `
    }, { projectId: "project-one" });
    const exceptAll = await service.execute({
      sql: `
        SELECT status FROM service_visits WHERE business_id <= 5
        EXCEPT ALL
        SELECT status FROM service_visits WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(intersectAll.execution.result.rows, [
      { status: "completed" },
      { status: "completed" },
      { status: "completed" }
    ]);
    assert.deepEqual(exceptAll.execution.result.rows, [
      { status: "completed" },
      { status: "completed" }
    ]);
  });

  it("promotes compatible numeric set columns", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT COUNT(*) AS metric FROM service_visits
        UNION ALL
        SELECT AVG(business_id) AS metric FROM service_visits
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.result.columns[0]?.type, "double");
    assert.deepEqual(response.execution.result.rows, [
      { metric: 72 },
      { metric: 36.5 }
    ]);
  });

  it("evaluates INTERSECT before UNION and applies the global result limit", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT business_id FROM service_visits WHERE business_id = 1
        UNION
        SELECT business_id FROM service_visits WHERE business_id <= 3
        INTERSECT
        SELECT business_id FROM service_visits WHERE business_id >= 2
        ORDER BY business_id
        LIMIT 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1 },
      { business_id: 2 },
      { business_id: 3 }
    ]);
    assert.equal(response.execution.rowLimit, 3);
  });

  it("aligns set columns by position using the first SELECT names", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        SELECT name FROM service_visits WHERE business_id = 1
        UNION ALL
        SELECT status FROM service_visits WHERE business_id = 2
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => column.id), ["name"]);
    assert.deepEqual(response.execution.result.rows, [
      { name: "visit-1" },
      { name: "completed" }
    ]);
  });

  it("composes CTEs with set queries and expands CTAS lineage", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE exceptional_visit_statuses AS
        WITH missed AS (
          SELECT DISTINCT status FROM service_visits WHERE status = 'missed'
        )
        SELECT status FROM missed
        UNION
        SELECT status FROM service_visits WHERE status = 'rescheduled'
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { status: "missed" },
      { status: "rescheduled" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("rejects incompatible schemas and malformed set branches", async () => {
    const service = queryService();
    for (const sql of [
      "SELECT status FROM service_visits UNION SELECT business_id FROM service_visits",
      "SELECT status, name FROM service_visits UNION SELECT status FROM service_visits",
      "SELECT status FROM service_visits UNION DELETE FROM service_visits"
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
    storage: { namespace: "sql-studio-set-query-test" },
    persistence: fakePersistence()
  });
}
