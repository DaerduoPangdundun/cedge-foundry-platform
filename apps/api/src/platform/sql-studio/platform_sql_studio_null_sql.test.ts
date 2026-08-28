import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official null and conditional functions", () => {
  it("executes NVL, IFNULL, and NVL2 with official null semantics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               NVL(completed_at, 0) AS completed_or_zero,
               IFNULL(NULLIF(status, status), 'missing') AS normalized_status,
               NVL2(completed_at, 'present', 'missing') AS completion_state,
               NVL2(NULL, business_id * 2, business_id + 1) AS fallback_id
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["completed_or_zero", "long"],
      ["normalized_status", "string"],
      ["completion_state", "string"],
      ["fallback_id", "long"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 12,
      completed_or_zero: 0,
      normalized_status: "missing",
      completion_state: "missing",
      fallback_id: 13
    }]);
  });

  it("preserves branch types and composes through CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_null_states AS
        SELECT business_id,
               NVL2(completed_at, completed_at, 0) AS completion_value,
               COALESCE(NULL, NULL, name) AS selected_name
        FROM service_visits
        WHERE business_id >= 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.equal(response.execution.savedTable?.rows.length, 3);
    assert.ok(response.execution.savedTable?.rows.every((row) =>
      row.completion_value !== null && typeof row.selected_name === "string"
    ));
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("keeps existing greatest, least, coalesce, and nullif behavior after extraction", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT GREATEST(NULL, 3, 7) AS greatest_value,
               LEAST(NULL, 3, 7) AS least_value,
               COALESCE(NULL, 'ready') AS coalesced_value,
               NULLIF('same', 'same') AS nulled_value
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      greatest_value: 7,
      least_value: 3,
      coalesced_value: "ready",
      nulled_value: null
    }]);
  });

  it("fails closed for invalid conditional signatures", async () => {
    for (const sql of [
      "SELECT NVL(name) AS value FROM service_visits",
      "SELECT IFNULL(name, 'x', 'y') AS value FROM service_visits",
      "SELECT NVL2(name, 'x') AS value FROM service_visits",
      "SELECT COALESCE() AS value FROM service_visits",
      "SELECT GREATEST() AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-null-test" },
    persistence: fakePersistence()
  });
}
