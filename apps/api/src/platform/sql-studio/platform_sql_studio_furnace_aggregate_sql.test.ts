import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio Furnace aggregate execution", () => {
  it("computes exact bitwise aggregates without 32-bit truncation", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT BIT_AND(business_id) AS common_bits,
               BIT_OR(business_id) AS combined_bits,
               BIT_XOR(business_id) AS toggled_bits,
               BIT_AND(scheduled_at) AS large_common_bits,
               BIT_OR(scheduled_at) AS large_combined_bits,
               BIT_XOR(scheduled_at) AS large_toggled_bits
        FROM service_visits
        WHERE business_id IN (1, 2)
      `
    }, { projectId: "project-one" });

    const firstTimestamp = 1745779620000000n;
    const secondTimestamp = firstTimestamp + 960000000n;
    assert.deepEqual(response.execution.result.rows, [{
      common_bits: 0,
      combined_bits: 3,
      toggled_bits: 3,
      large_common_bits: Number(firstTimestamp & secondTimestamp),
      large_combined_bits: Number(firstTimestamp | secondTimestamp),
      large_toggled_bits: Number(firstTimestamp ^ secondTimestamp)
    }]);
    assert.deepEqual(response.execution.result.columns.map((column) => column.type), [
      "long",
      "long",
      "long",
      "long",
      "long",
      "long"
    ]);
  });

  it("supports EVERY as the official BOOL_AND alias and preserves empty-group NULLs", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT EVERY(completed_at IS NOT NULL) AS every_completed,
               BOOL_AND(completed_at IS NOT NULL) AS all_completed
        FROM service_visits
        WHERE business_id BETWEEN 12 AND 14
      `
    }, { projectId: "project-one" });
    assert.deepEqual(response.execution.result.rows, [{
      every_completed: false,
      all_completed: false
    }]);

    const empty = await queryService().execute({
      sql: `
        SELECT BIT_AND(business_id) AS common_bits,
               EVERY(completed_at IS NOT NULL) AS every_completed,
               SKEWNESS(business_id) AS distribution_skewness
        FROM service_visits
        WHERE business_id > 1000
      `
    }, { projectId: "project-one" });
    assert.deepEqual(empty.execution.result.rows, [{
      common_bits: null,
      every_completed: null,
      distribution_skewness: null
    }]);
  });

  it("matches Spark-compatible population skewness semantics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT SKEWNESS(business_id) AS distribution_skewness
        FROM service_visits
        WHERE business_id IN (1, 2, 4)
      `
    }, { projectId: "project-one" });

    const values = [1, 2, 4];
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    const m2 = values.reduce((total, value) => total + ((value - mean) ** 2), 0);
    const m3 = values.reduce((total, value) => total + ((value - mean) ** 3), 0);
    const expected = Math.sqrt(values.length) * m3 / Math.sqrt(m2 ** 3);
    assert.ok(
      Math.abs(Number(response.execution.result.rows[0]?.distribution_skewness) - expected) < 1e-12
    );

    const constant = await queryService().execute({
      sql: `
        SELECT SKEWNESS(business_id) AS distribution_skewness
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });
    assert.deepEqual(constant.execution.result.rows, [{ distribution_skewness: null }]);
  });

  it("supports grouped and unprojected Furnace aggregates in HAVING", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT status,
               BIT_OR(business_id) AS combined_bits,
               EVERY(business_id <= 20) AS all_in_range
        FROM service_visits
        WHERE business_id <= 20
        GROUP BY status
        HAVING SKEWNESS(business_id) >= 0
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows.map((row) => ({
      status: row.status,
      all_in_range: row.all_in_range
    })), [
      { status: "completed", all_in_range: true },
      { status: "missed", all_in_range: true }
    ]);
  });

  it("reuses the same kernel for ordered aggregate windows", async () => {
    const response = await queryService().execute({
      sql: `
        WITH visit_flags AS (
          SELECT business_id,
                 completed_at IS NOT NULL AS is_completed
          FROM service_visits
          WHERE business_id <= 3
        )
        SELECT business_id,
               BIT_OR(business_id) OVER (ORDER BY business_id) AS running_bits,
               EVERY(is_completed) OVER (ORDER BY business_id) AS every_completed,
               SKEWNESS(business_id) OVER (ORDER BY business_id) AS running_skewness
        FROM visit_flags
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, running_bits: 1, every_completed: true, running_skewness: null },
      { business_id: 2, running_bits: 3, every_completed: true, running_skewness: 0 },
      { business_id: 3, running_bits: 3, every_completed: true, running_skewness: 0 }
    ]);
  });

  it("composes Furnace aggregates through CTAS with lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_flag_summary AS
        SELECT BIT_AND(business_id) AS common_bits,
               BIT_OR(business_id) AS combined_bits,
               EVERY(completed_at IS NOT NULL) AS all_completed,
               SKEWNESS(business_id) AS distribution_skewness
        FROM service_visits
        WHERE business_id <= 3
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      common_bits: 0,
      combined_bits: 3,
      all_completed: true,
      distribution_skewness: 0
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid integer, numeric, and boolean inputs", async () => {
    for (const sql of [
      "SELECT BIT_AND(status) AS value FROM service_visits",
      "SELECT BIT_OR(business_id, business_id) AS value FROM service_visits",
      "SELECT SKEWNESS(status) AS value FROM service_visits",
      "SELECT EVERY(status) AS value FROM service_visits",
      "SELECT BIT_XOR(status) OVER (ORDER BY business_id) AS value FROM service_visits",
      "SELECT EVERY(status) OVER (ORDER BY business_id) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-furnace-aggregate-test" },
    persistence: fakePersistence()
  });
}
