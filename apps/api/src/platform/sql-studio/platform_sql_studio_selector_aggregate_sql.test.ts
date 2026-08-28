import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio selector aggregate execution", () => {
  it("selects values associated with minimum and maximum ordering values", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT MIN_BY(name, business_id) AS earliest_name,
               MAX_BY(name, business_id) AS latest_name,
               CAST(MIN_BY(business_id, business_id) AS STRING) AS earliest_id
        FROM service_visits
        WHERE business_id <= 5
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      earliest_name: "visit-1",
      latest_name: "visit-5",
      earliest_id: "1"
    }]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "string",
      "string",
      "string"
    ]);
  });

  it("preserves NULL by default and honors FIRST/LAST ignoreNulls", async () => {
    const completedAt = 1745791382000000;
    const response = await queryService().execute({
      sql: `
        SELECT FIRST(completed_at) AS first_completion,
               FIRST(completed_at, true) AS first_known_completion,
               LAST(completed_at) AS last_completion,
               LAST(completed_at, true) AS last_known_completion
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      first_completion: null,
      first_known_completion: completedAt,
      last_completion: null,
      last_known_completion: completedAt
    }]);
  });

  it("supports grouping and selector expressions in HAVING", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               MIN_BY(name, business_id) AS earliest_name,
               MAX_BY(name, business_id) AS latest_name,
               FIRST(name) AS first_name,
               LAST(name) AS last_name
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY status
        HAVING MIN_BY(business_id, business_id) >= 14
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      status: "missed",
      earliest_name: "visit-14",
      latest_name: "visit-17",
      first_name: "visit-14",
      last_name: "visit-17"
    }]);
  });

  it("returns NULL for empty groups and all-null selector order values", async () => {
    const empty = await queryService().execute({
      sql: `
        SELECT FIRST(name) AS first_name,
               LAST(name, true) AS last_name,
               MIN_BY(name, business_id) AS minimum_name
        FROM service_visits
        WHERE business_id < 0
      `
    }, { projectId: "project-one" });
    assert.deepEqual(empty.execution.result.rows, [{
      first_name: null,
      last_name: null,
      minimum_name: null
    }]);

    const nullOrder = await queryService().execute({
      sql: `
        SELECT MIN_BY(name, completed_at) AS minimum_name,
               MAX_BY(name, completed_at) AS maximum_name
        FROM service_visits
        WHERE business_id IN (12, 14)
      `
    }, { projectId: "project-one" });
    assert.deepEqual(nullOrder.execution.result.rows, [{
      minimum_name: null,
      maximum_name: null
    }]);
  });

  it("composes selector aggregates through a subquery and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_boundaries AS
        SELECT status, earliest_name, latest_name
        FROM (
          SELECT status,
                 MIN_BY(name, business_id) AS earliest_name,
                 MAX_BY(name, business_id) AS latest_name
          FROM service_visits
          WHERE business_id <= 20
          GROUP BY status
        ) grouped_visits
        WHERE status = 'missed'
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      status: "missed",
      earliest_name: "visit-14",
      latest_name: "visit-17"
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for malformed selector aggregate signatures", async () => {
    for (const sql of [
      "SELECT MIN_BY(name) AS value FROM service_visits",
      "SELECT MAX_BY(name, business_id, status) AS value FROM service_visits",
      "SELECT FIRST() AS value FROM service_visits",
      "SELECT FIRST(name, 1) AS value FROM service_visits",
      "SELECT LAST(name, status) AS value FROM service_visits",
      "SELECT FIRST(DISTINCT name) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-selector-aggregate-test" },
    persistence: fakePersistence()
  });
}
