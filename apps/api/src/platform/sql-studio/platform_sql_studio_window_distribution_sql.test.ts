import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio distribution window execution", () => {
  it("computes percent rank and cumulative distribution across peer groups", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id, status,
               PERCENT_RANK() OVER (ORDER BY status) AS relative_rank,
               CUME_DIST() OVER (ORDER BY status) AS cumulative_distribution
        FROM service_visits
        WHERE business_id <= 15
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    const rows = response.execution.result.rows;
    assert.deepEqual(rows.find((row) => row.business_id === 1), {
      business_id: 1,
      status: "completed",
      relative_rank: 0,
      cumulative_distribution: 13 / 15
    });
    assert.deepEqual(rows.find((row) => row.business_id === 14), {
      business_id: 14,
      status: "missed",
      relative_rank: 13 / 14,
      cumulative_distribution: 14 / 15
    });
    assert.deepEqual(rows.find((row) => row.business_id === 12), {
      business_id: 12,
      status: "rescheduled",
      relative_rank: 1,
      cumulative_distribution: 1
    });
    assert.deepEqual(
      response.execution.result.columns.slice(-2).map((column) => column.type),
      ["double", "double"]
    );
  });

  it("distributes remainder rows into the earliest NTILE buckets", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               NTILE(4) OVER (ORDER BY business_id) AS bucket
        FROM service_visits
        WHERE business_id <= 6
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, bucket: 1 },
      { business_id: 2, bucket: 1 },
      { business_id: 3, bucket: 2 },
      { business_id: 4, bucket: 2 },
      { business_id: 5, bucket: 3 },
      { business_id: 6, bucket: 4 }
    ]);
    assert.equal(response.execution.result.columns[1]?.type, "long");
  });

  it("handles single-row partitions and more buckets than rows", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               PERCENT_RANK() OVER (
                 PARTITION BY status ORDER BY business_id
               ) AS relative_rank,
               CUME_DIST() OVER (
                 PARTITION BY status ORDER BY business_id
               ) AS cumulative_distribution,
               NTILE(5) OVER (
                 PARTITION BY status ORDER BY business_id
               ) AS bucket
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      business_id: 12,
      relative_rank: 0,
      cumulative_distribution: 1,
      bucket: 1
    }]);
  });

  it("composes distribution windows through a subquery and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_quartiles AS
        SELECT business_id, bucket
        FROM (
          SELECT business_id,
                 NTILE(4) OVER (ORDER BY business_id) AS bucket
          FROM service_visits
          WHERE business_id <= 8
        ) ranked_visits
        WHERE bucket = 1
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 1, bucket: 1 },
      { business_id: 2, bucket: 1 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for missing ordering and invalid signatures", async () => {
    for (const sql of [
      "SELECT PERCENT_RANK() OVER (PARTITION BY status) AS value FROM service_visits",
      "SELECT CUME_DIST(status) OVER (ORDER BY status) AS value FROM service_visits",
      "SELECT NTILE(0) OVER (ORDER BY business_id) AS value FROM service_visits",
      "SELECT NTILE(1.5) OVER (ORDER BY business_id) AS value FROM service_visits",
      "SELECT NTILE(2) OVER (PARTITION BY status) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-distribution-window-test" },
    persistence: fakePersistence()
  });
}
