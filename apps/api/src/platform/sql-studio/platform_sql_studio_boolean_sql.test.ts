import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio BOOLEAN and three-valued logic", () => {
  it("projects BOOLEAN literals and official CAST conversions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               TRUE AS ready,
               FALSE AS blocked,
               CAST('true' AS BOOLEAN) AS parsed_ready,
               CAST(0 AS BOOLEAN) AS zero_flag,
               CAST(TRUE AS STRING) AS ready_text,
               TRY_CAST('unknown' AS BOOLEAN) AS unknown_flag
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["ready", "boolean"],
      ["blocked", "boolean"],
      ["parsed_ready", "boolean"],
      ["zero_flag", "boolean"],
      ["ready_text", "string"],
      ["unknown_flag", "boolean"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 1,
      ready: true,
      blocked: false,
      parsed_ready: true,
      zero_flag: false,
      ready_text: "true",
      unknown_flag: null
    }]);
  });

  it("preserves SQL UNKNOWN through NOT, AND, and OR", async () => {
    const unknownNot = await queryService().execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE NOT (completed_at = NULL)
      `
    }, { projectId: "project-one" });
    assert.deepEqual(unknownNot.execution.result.rows, []);

    const unknownOrTrue = await queryService().execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE completed_at = NULL OR business_id = 1
        ORDER BY business_id
      `
    }, { projectId: "project-one" });
    assert.deepEqual(unknownOrTrue.execution.result.rows, [{ business_id: 1 }]);

    const falseAndUnknown = await queryService().execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE business_id < 0 AND completed_at = NULL
      `
    }, { projectId: "project-one" });
    assert.deepEqual(falseAndUnknown.execution.result.rows, []);
  });

  it("applies NOT precedence and boolean predicates", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id
        FROM service_visits
        WHERE NOT business_id = 1
          AND business_id <= 3
          AND TRUE
          AND FALSE IS NOT TRUE
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 2 },
      { business_id: 3 }
    ]);
  });

  it("composes BOOLEAN output through subqueries and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE readiness_flags AS
        SELECT business_id, ready, blocked
        FROM (
          SELECT business_id,
                 CAST(CASE WHEN business_id >= 70 THEN TRUE ELSE FALSE END AS BOOLEAN) AS ready,
                 FALSE AS blocked
          FROM service_visits
        ) flags
        WHERE ready AND NOT blocked
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, ready: true, blocked: false },
      { business_id: 71, ready: true, blocked: false },
      { business_id: 72, ready: true, blocked: false }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed when a non-BOOLEAN field is used as a predicate", async () => {
    await assert.rejects(
      () => queryService().execute({
        sql: "SELECT business_id FROM service_visits WHERE NOT status"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(queryError.status, 400);
        assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedFilter);
        return true;
      }
    );
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-boolean-test" },
    persistence: fakePersistence()
  });
}
