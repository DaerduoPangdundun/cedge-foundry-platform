import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio predicate projections and IF", () => {
  it("projects predicates as BOOLEAN values with SQL three-valued logic", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               business_id >= 70 AS high_priority,
               status IN ('missed', 'rescheduled') AS exceptional,
               completed_at = NULL AS unknown_comparison,
               NOT completed_at IS NULL AS completed
        FROM service_visits
        WHERE business_id BETWEEN 69 AND 71
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["high_priority", "boolean"],
      ["exceptional", "boolean"],
      ["unknown_comparison", "boolean"],
      ["completed", "boolean"]
    ]);
    assert.deepEqual(response.execution.result.rows, [
      {
        business_id: 69,
        high_priority: false,
        exceptional: false,
        unknown_comparison: null,
        completed: true
      },
      {
        business_id: 70,
        high_priority: true,
        exceptional: true,
        unknown_comparison: null,
        completed: false
      },
      {
        business_id: 71,
        high_priority: true,
        exceptional: false,
        unknown_comparison: null,
        completed: true
      }
    ]);
  });

  it("executes Furnace IF and sends UNKNOWN conditions to ELSE", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               IF(business_id >= 70, 'priority', 'normal') AS priority_band,
               IF(completed_at = NULL, 'equal', 'fallback') AS null_comparison,
               IF(status IN ('missed', 'rescheduled'), TRUE, FALSE) AS exceptional
        FROM service_visits
        WHERE business_id BETWEEN 69 AND 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      {
        business_id: 69,
        priority_band: "normal",
        null_comparison: "fallback",
        exceptional: false
      },
      {
        business_id: 70,
        priority_band: "priority",
        null_comparison: "fallback",
        exceptional: true
      }
    ]);
  });

  it("composes predicates through CAST, subqueries, and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE readiness_predicates AS
        SELECT business_id, ready, CAST(ready AS STRING) AS ready_text
        FROM (
          SELECT business_id, business_id >= 70 AS ready
          FROM service_visits
        ) flags
        WHERE ready
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, ready: true, ready_text: "true" },
      { business_id: 71, ready: true, ready_text: "true" },
      { business_id: 72, ready: true, ready_text: "true" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("supports nested IF and CASE result expressions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               IF(
                 business_id <= 2,
                 CASE WHEN business_id = 1 THEN business_id * 10 ELSE business_id * 20 END,
                 0
               ) AS score
        FROM service_visits
        WHERE business_id <= 3
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, score: 10 },
      { business_id: 2, score: 40 },
      { business_id: 3, score: 0 }
    ]);
  });

  it("fails closed for malformed IF and unsupported predicate operands", async () => {
    for (const [sql, expectedCode] of [
      [
        "SELECT IF(status = 'completed', 'done') AS value FROM service_visits",
        SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection
      ],
      [
        "SELECT IF(status, 'done', 'review') AS value FROM service_visits",
        SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection
      ],
      [
        "SELECT business_id + 1 > 2 AS value FROM service_visits",
        SQL_STUDIO_QUERY_ERROR_CODES.unknownField
      ]
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, expectedCode);
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-predicate-expression-test" },
    persistence: fakePersistence()
  });
}
