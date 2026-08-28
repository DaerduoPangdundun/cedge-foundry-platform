import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio CAST expression execution", () => {
  it("casts named expressions to official numeric, string, date, and timestamp types", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               CAST(business_id AS STRING) AS id_text,
               CAST('42.75' AS DOUBLE) AS parsed_double,
               CAST(-3.8 AS INT) AS truncated_id,
               CAST('2024-01-15' AS DATE) AS event_date,
               CAST('2024-01-15T10:30:00Z' AS TIMESTAMP) AS event_time
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["id_text", "string"],
      ["parsed_double", "double"],
      ["truncated_id", "long"],
      ["event_date", "date"],
      ["event_time", "timestamp"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 1,
      id_text: "1",
      parsed_double: 42.75,
      truncated_id: -3,
      event_date: "2024-01-15",
      event_time: Date.parse("2024-01-15T10:30:00Z")
    }]);
  });

  it("returns NULL from TRY_CAST and fails closed for an invalid CAST", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               TRY_CAST(status AS INT) AS status_number,
               TRY_CAST('12.8' AS INT) AS truncated_number
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      business_id: 1,
      status_number: null,
      truncated_number: 12
    }]);
    await assert.rejects(
      () => queryService().execute({
        sql: "SELECT CAST(status AS INT) AS status_number FROM service_visits WHERE business_id = 1"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection);
        return true;
      }
    );
  });

  it("supports the official CAST(COUNT() AS FLOAT) aggregate shape", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status, CAST(COUNT() AS FLOAT) AS visit_count
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
        GROUP BY status
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["status", "string"],
      ["visit_count", "double"]
    ]);
    assert.deepEqual(response.execution.result.rows, [
      { status: "completed", visit_count: 1 },
      { status: "missed", visit_count: 1 },
      { status: "rescheduled", visit_count: 1 }
    ]);
  });

  it("composes CAST output through CASE, subqueries, and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE casted_visits AS
        SELECT business_id, id_text, priority
        FROM (
          SELECT business_id,
                 CAST(business_id AS STRING) AS id_text,
                 CAST(CASE WHEN business_id >= 70 THEN '1' ELSE '0' END AS INT) AS priority
          FROM service_visits
        ) casted
        WHERE priority = 1
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, id_text: "70", priority: 1 },
      { business_id: 71, id_text: "71", priority: 1 },
      { business_id: 72, id_text: "72", priority: 1 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("rejects malformed casts and unsupported complex target types", async () => {
    for (const sql of [
      "SELECT CAST(status INT) AS value FROM service_visits",
      "SELECT CAST(status AS ARRAY<STRING>) AS value FROM service_visits",
      "SELECT TRY_CAST(status AS DECIMAL(10, 2)) AS value FROM service_visits"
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

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-cast-test" },
    persistence: fakePersistence()
  });
}
