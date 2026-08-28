import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio boolean filters", () => {
  it("executes parenthesized OR expressions with AND precedence", async () => {
    const service = testService();
    const parenthesized = await service.execute({
      sql: `
        SELECT business_id, status
        FROM service_visits
        WHERE business_id <= 20
          AND (status = 'missed' OR status = 'rescheduled')
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(parenthesized.execution.result.rows, [
      { business_id: 12, status: "rescheduled" },
      { business_id: 14, status: "missed" },
      { business_id: 17, status: "missed" }
    ]);

    const precedence = await service.execute({
      sql: `
        SELECT business_id, status
        FROM service_visits
        WHERE status = 'missed' OR status = 'rescheduled' AND business_id < 20
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.equal(precedence.execution.result.rows.some((row) => row.business_id === 28), true);
    assert.deepEqual(
      precedence.execution.result.rows.filter((row) => row.status === "rescheduled"),
      [{ business_id: 12, status: "rescheduled" }]
    );
  });

  it("executes IN, NOT IN, BETWEEN, and NOT BETWEEN", async () => {
    const service = testService();
    const selected = await service.execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE business_id IN (1, 12, 14, 72)
          AND business_id BETWEEN 10 AND 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });
    assert.deepEqual(selected.execution.result.rows, [
      { business_id: 12 },
      { business_id: 14 }
    ]);

    const excluded = await service.execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE business_id NOT BETWEEN 10 AND 70
          AND status NOT IN ('missed', 'rescheduled')
        ORDER BY business_id
      `
    }, { projectId: "project-one" });
    assert.deepEqual(
      excluded.execution.result.rows.map((row) => row.business_id),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 71]
    );
  });

  it("keeps SQL null semantics for NOT IN and NOT LIKE", async () => {
    const service = testService();
    const notInNull = await service.execute({
      sql: "SELECT business_id FROM service_visits WHERE status NOT IN ('missed', NULL)"
    }, { projectId: "project-one" });
    assert.deepEqual(notInNull.execution.result.rows, []);

    const nullComparison = await service.execute({
      sql: "SELECT business_id FROM service_visits WHERE NULL NOT LIKE 'x%'"
    }, { projectId: "project-one" });
    assert.deepEqual(nullComparison.execution.result.rows, []);
  });

  it("composes the predicate contract through subqueries and materialized lineage", async () => {
    const service = testService();
    const response = await service.execute({
      sql: `
        CREATE OR REPLACE TABLE exceptional_visits AS
        SELECT business_id, status
        FROM (
          SELECT business_id, status
          FROM service_visits
          WHERE status IN ('missed', 'rescheduled')
        ) exceptional
        WHERE business_id BETWEEN 12 AND 17
          AND (status = 'missed' OR status = 'rescheduled')
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 12, status: "rescheduled" },
      { business_id: 14, status: "missed" },
      { business_id: 17, status: "missed" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for malformed boolean expressions", async () => {
    const service = testService();
    for (const sql of [
      "SELECT * FROM service_visits WHERE business_id IN ()",
      "SELECT * FROM service_visits WHERE business_id BETWEEN 1",
      "SELECT * FROM service_visits WHERE status = 'missed' OR"
    ]) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(
            queryError.details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedFilter,
            sql
          );
          return true;
        }
      );
    }
  });
});

function testService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-filter-test" },
    persistence: fakePersistence()
  });
}
