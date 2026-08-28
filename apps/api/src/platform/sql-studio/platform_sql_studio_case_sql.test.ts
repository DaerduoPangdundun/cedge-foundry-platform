import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio CASE expression execution", () => {
  it("executes the official searched CASE expression shape", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               CASE
                 WHEN business_id >= 70 THEN 'high'
                 WHEN business_id >= 68 THEN 'medium'
                 ELSE 'normal'
               END AS readiness_band
        FROM service_visits
        WHERE business_id BETWEEN 67 AND 72
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 67, readiness_band: "normal" },
      { business_id: 68, readiness_band: "medium" },
      { business_id: 69, readiness_band: "medium" },
      { business_id: 70, readiness_band: "high" },
      { business_id: 71, readiness_band: "high" },
      { business_id: 72, readiness_band: "high" }
    ]);
  });

  it("reuses boolean filters and named expressions inside CASE branches", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               CASE
                 WHEN status IN ('missed', 'rescheduled')
                   OR completed_at IS NULL
                   THEN CONCAT('exception-', status)
                 ELSE UPPER(status)
               END AS status_label
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 12, status_label: "exception-rescheduled" },
      { business_id: 13, status_label: "COMPLETED" },
      { business_id: 14, status_label: "exception-missed" }
    ]);
  });

  it("returns NULL without ELSE and supports nested CASE results", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               CASE
                 WHEN business_id <= 2 THEN
                   CASE
                     WHEN business_id = 1 THEN business_id * 10
                     ELSE business_id * 20
                   END
               END AS nested_score
        FROM service_visits
        WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, nested_score: 10 },
      { business_id: 2, nested_score: 40 },
      { business_id: 3, nested_score: null }
    ]);
  });

  it("composes CASE output through a subquery and preserves CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE exceptional_visits AS
        SELECT business_id, readiness_band
        FROM (
          SELECT business_id,
                 CASE
                   WHEN status IN ('missed', 'rescheduled') THEN 'exception'
                   ELSE 'normal'
                 END AS readiness_band
          FROM service_visits
        ) classified_visits
        WHERE readiness_band = 'exception'
          AND business_id BETWEEN 12 AND 14
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 12, readiness_band: "exception" },
      { business_id: 14, readiness_band: "exception" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for simple CASE and malformed searched CASE expressions", async () => {
    for (const sql of [
      "SELECT CASE status WHEN 'completed' THEN 'done' END AS value FROM service_visits",
      "SELECT CASE WHEN status = 'completed' 'done' END AS value FROM service_visits",
      "SELECT CASE ELSE 'done' END AS value FROM service_visits",
      "SELECT CASE WHEN status = 'completed' THEN 'done' AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-case-test" },
    persistence: fakePersistence()
  });
}
