import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official temporal functions", () => {
  it("keeps current date and timestamp stable for the whole query", async () => {
    const now = Date.UTC(2026, 6, 30, 4, 5, 6, 789);
    const response = await queryService(now).execute({
      sql: `
        SELECT business_id, query_date, query_timestamp,
               CURRENT_TIMESTAMP() AS outer_timestamp,
               NOW() AS furnace_now
        FROM (
          SELECT business_id,
                 CURRENT_DATE() AS query_date,
                 CURRENT_TIMESTAMP() AS query_timestamp
          FROM service_visits
        ) timed_rows
        WHERE business_id <= 2
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      {
        business_id: 1,
        query_date: "2026-07-30",
        query_timestamp: now,
        outer_timestamp: now,
        furnace_now: now
      },
      {
        business_id: 2,
        query_date: "2026-07-30",
        query_timestamp: now,
        outer_timestamp: now,
        furnace_now: now
      }
    ]);
  });

  it("executes DATE and TIMESTAMP literals with shared date functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               DATE '2024-01-15' AS order_date,
               TIMESTAMP '2024-01-15 10:30:45' AS event_timestamp,
               DATE_ADD(DATE '2024-01-31', 1) AS next_day,
               DATE_SUB(DATE '2024-01-15', 7) AS previous_week,
               DATE_FORMAT(TIMESTAMP '2024-01-15 10:30:45', 'yyyy-MM-dd HH:mm:ss') AS formatted,
               DAY(DATE '2024-01-15') AS day_value,
               MONTH(DATE '2024-01-15') AS month_value,
               QUARTER(DATE '2024-05-15') AS quarter_value,
               YEAR(DATE '2024-01-15') AS year_value,
               DATE_DIFF(DATE '2024-01-01', DATE '2024-01-02') AS day_difference
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["order_date", "date"],
      ["event_timestamp", "timestamp"],
      ["next_day", "date"],
      ["previous_week", "date"],
      ["formatted", "string"],
      ["day_value", "long"],
      ["month_value", "long"],
      ["quarter_value", "long"],
      ["year_value", "long"],
      ["day_difference", "long"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 1,
      order_date: "2024-01-15",
      event_timestamp: Date.UTC(2024, 0, 15, 10, 30, 45),
      next_day: "2024-02-01",
      previous_week: "2024-01-08",
      formatted: "2024-01-15 10:30:45",
      day_value: 15,
      month_value: 1,
      quarter_value: 2,
      year_value: 2024,
      day_difference: -1
    }]);
  });

  it("executes Furnace timestamp constructors, truncation, and epoch conversions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               TO_DATE('2024-02-29') AS leap_day,
               TO_TIMESTAMP('2024-01-15 10:30:45') AS parsed_timestamp,
               TIMESTAMP_SECONDS(1609459200) AS epoch_timestamp,
               UNIX_SECONDS(TIMESTAMP '2021-01-01 00:00:00') AS epoch_seconds,
               UNIX_MILLIS(TIMESTAMP '2021-01-01 00:00:00.123') AS epoch_millis,
               DATE_TRUNC('week', TIMESTAMP '2024-01-17 10:30:45') AS week_start
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      business_id: 1,
      leap_day: "2024-02-29",
      parsed_timestamp: Date.UTC(2024, 0, 15, 10, 30, 45),
      epoch_timestamp: Date.UTC(2021, 0, 1),
      epoch_seconds: 1609459200,
      epoch_millis: 1609459200123,
      week_start: Date.UTC(2024, 0, 15)
    }]);
  });

  it("composes temporal output through a subquery and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_calendar AS
        SELECT business_id, service_month
        FROM (
          SELECT business_id,
                 DATE_TRUNC('month', TIMESTAMP '2024-05-17 12:30:00') AS service_month
          FROM service_visits
        ) calendar_rows
        WHERE business_id >= 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, service_month: Date.UTC(2024, 4, 1) },
      { business_id: 71, service_month: Date.UTC(2024, 4, 1) },
      { business_id: 72, service_month: Date.UTC(2024, 4, 1) }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("keeps NULL temporal inputs unknown", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT DATE_ADD(NULL, 1) AS next_day,
               DATE_FORMAT(NULL, 'yyyy-MM-dd') AS formatted
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      next_day: null,
      formatted: null
    }]);
  });

  it("fails closed for invalid temporal values, signatures, and formats", async () => {
    for (const sql of [
      "SELECT DATE '2024-02-30' AS value FROM service_visits",
      "SELECT TIMESTAMP '2024-02-30 00:00:00' AS value FROM service_visits",
      "SELECT TIMESTAMP '2024-01-01 25:00:00' AS value FROM service_visits",
      "SELECT TO_DATE('2024-02-30') AS value FROM service_visits",
      "SELECT DATE_ADD('2024-01-01', 1) AS value FROM service_visits",
      "SELECT DATE_ADD(DATE '2024-01-01', 1.5) AS value FROM service_visits",
      "SELECT DATE_FORMAT(TIMESTAMP '2024-01-01 00:00:00', 'EEEE') AS value FROM service_visits",
      "SELECT DATE_TRUNC('millennium', TIMESTAMP '2024-01-01 00:00:00') AS value FROM service_visits",
      "SELECT TIMESTAMP_SECONDS(999999999999999) AS value FROM service_visits",
      "SELECT CURRENT_DATE(1) AS value FROM service_visits"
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

function queryService(now?: number) {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-temporal-test" },
    persistence: fakePersistence(),
    ...(now === undefined ? {} : { now: () => now })
  });
}
