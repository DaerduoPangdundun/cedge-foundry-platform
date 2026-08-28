import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio window execution", () => {
  it("numbers rows inside partitions before applying the outer ordering and limit", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, status,
               ROW_NUMBER() OVER (PARTITION BY status ORDER BY business_id) AS visit_sequence
        FROM service_visits
        WHERE business_id <= 20
        ORDER BY business_id DESC
        LIMIT 4
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 20, status: "completed", visit_sequence: 17 },
      { business_id: 19, status: "completed", visit_sequence: 16 },
      { business_id: 18, status: "completed", visit_sequence: 15 },
      { business_id: 17, status: "missed", visit_sequence: 2 }
    ]);
  });

  it("implements rank gaps and dense ranks for tied order values", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, status,
               RANK() OVER (ORDER BY status) AS status_rank,
               DENSE_RANK() OVER (ORDER BY status) AS dense_status_rank
        FROM service_visits
        WHERE business_id <= 15
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    const rows = response.execution.result.rows;
    assert.deepEqual(rows.find((row) => row.business_id === 1), {
      business_id: 1,
      status: "completed",
      status_rank: 1,
      dense_status_rank: 1
    });
    assert.deepEqual(rows.find((row) => row.business_id === 14), {
      business_id: 14,
      status: "missed",
      status_rank: 14,
      dense_status_rank: 2
    });
    assert.deepEqual(rows.find((row) => row.business_id === 12), {
      business_id: 12,
      status: "rescheduled",
      status_rank: 15,
      dense_status_rank: 3
    });
  });

  it("keeps explicit NULL placement independent from descending value order", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, completed_at,
               ROW_NUMBER() OVER (ORDER BY completed_at DESC NULLS LAST) AS completion_sequence
        FROM service_visits
        WHERE business_id <= 15
        ORDER BY completion_sequence
        LIMIT 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows.map((row) => row.business_id), [15, 13, 11]);
    assert.equal(response.execution.result.rows.every((row) => row.completed_at !== null), true);
  });

  it("evaluates offset and value functions with the default ordered frame", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               LAG(business_id, 1, 0) OVER (ORDER BY business_id) AS previous_id,
               LEAD(business_id, 1, 999) OVER (ORDER BY business_id) AS next_id,
               FIRST_VALUE(business_id) OVER (ORDER BY business_id) AS first_id,
               LAST_VALUE(business_id) OVER (ORDER BY business_id) AS current_last_id,
               NTH_VALUE(business_id, 2) OVER (ORDER BY business_id) AS second_id
        FROM service_visits
        WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, previous_id: 0, next_id: 2, first_id: 1, current_last_id: 1, second_id: null },
      { business_id: 2, previous_id: 1, next_id: 3, first_id: 1, current_last_id: 2, second_id: 2 },
      { business_id: 3, previous_id: 2, next_id: 999, first_id: 1, current_last_id: 3, second_id: 2 }
    ]);
  });

  it("supports aggregate windows and a reusable named WINDOW specification", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, status,
               COUNT(*) OVER (PARTITION BY status) AS status_count,
               SUM(business_id) OVER visit_window AS running_id_sum
        FROM service_visits
        WHERE business_id <= 5
        WINDOW visit_window AS (PARTITION BY status ORDER BY business_id)
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, status: "completed", status_count: 5, running_id_sum: 1 },
      { business_id: 2, status: "completed", status_count: 5, running_id_sum: 3 },
      { business_id: 3, status: "completed", status_count: 5, running_id_sum: 6 },
      { business_id: 4, status: "completed", status_count: 5, running_id_sum: 10 },
      { business_id: 5, status: "completed", status_count: 5, running_id_sum: 15 }
    ]);
  });

  it("composes window output through an inline relation with base-dataset lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE latest_two_visits AS
        SELECT business_id, visit_sequence
        FROM (
          SELECT business_id,
                 ROW_NUMBER() OVER (ORDER BY business_id DESC) AS visit_sequence
          FROM service_visits
          WHERE business_id <= 5
        ) ranked_visits
        WHERE visit_sequence <= 2
        ORDER BY visit_sequence
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 5, visit_sequence: 1 },
      { business_id: 4, visit_sequence: 2 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for unsupported frames, missing named windows, and unordered offsets", async () => {
    for (const sql of [
      "SELECT ROW_NUMBER() OVER (ORDER BY business_id ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS n FROM service_visits",
      "SELECT ROW_NUMBER() OVER missing_window AS n FROM service_visits",
      "SELECT LAG(business_id) OVER (PARTITION BY status) AS prior_id FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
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
    storage: { namespace: "sql-studio-window-test" },
    persistence: fakePersistence()
  });
}
