import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official calendar functions", () => {
  it("executes official month, calendar-part, and date-boundary functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          ADD_MONTHS(DATE '2016-08-31', 1) AS next_month,
          TRUNC(DATE '2024-05-17', 'QUARTER') AS quarter_start,
          DAYOFWEEK(DATE '2024-01-07') AS sunday_number,
          WEEKDAY(DATE '2024-01-07') AS monday_based_day,
          DAYOFYEAR(DATE '2024-12-31') AS leap_year_day,
          WEEKOFYEAR(DATE '2024-01-01') AS iso_week,
          LAST_DAY(DATE '2009-01-12') AS month_end,
          NEXT_DAY(DATE '2015-01-14', 'TU') AS next_tuesday
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      next_month: "2016-09-30",
      quarter_start: "2024-04-01",
      sunday_number: 1,
      monday_based_day: 6,
      leap_year_day: 366,
      iso_week: 1,
      month_end: "2009-01-31",
      next_tuesday: "2015-01-20"
    }]);
  });

  it("matches official Unix, patterned parsing, timezone, and month-difference examples", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          FROM_UNIXTIME(0) AS epoch_text,
          FROM_UNIXTIME(0, 'yyyy/MM/dd') AS formatted_epoch,
          UNIX_TIMESTAMP('1970-01-02 00:00:00') AS epoch_seconds,
          UNIX_TIMESTAMP('31/01/2024', 'dd/MM/yyyy') AS parsed_epoch,
          TO_DATE('31/01/2024', 'dd/MM/yyyy') AS parsed_date,
          TO_TIMESTAMP('31/01/2024 12:34:56', 'dd/MM/yyyy HH:mm:ss') AS parsed_timestamp,
          FROM_UTC_TIMESTAMP(TIMESTAMP '2016-08-31 00:00:00', 'Asia/Seoul') AS seoul_time,
          TO_UTC_TIMESTAMP(TIMESTAMP '2016-08-31 09:00:00', 'Asia/Seoul') AS utc_time,
          MONTHS_BETWEEN('1997-02-28 10:30:00', '1996-10-30') AS rounded_months,
          MONTHS_BETWEEN('1997-02-28 10:30:00', '1996-10-30', false) AS exact_months
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      epoch_text: "1970-01-01 00:00:00",
      formatted_epoch: "1970/01/01",
      epoch_seconds: 86_400,
      parsed_epoch: Math.trunc(Date.UTC(2024, 0, 31) / 1_000),
      parsed_date: "2024-01-31",
      parsed_timestamp: Date.UTC(2024, 0, 31, 12, 34, 56),
      seoul_time: Date.UTC(2016, 7, 31, 9),
      utc_time: Date.UTC(2016, 7, 31),
      rounded_months: 3.94959677,
      exact_months: 3.9495967741935485
    }]);
  });

  it("keeps no-argument UNIX_TIMESTAMP stable for the whole query", async () => {
    const now = Date.UTC(2026, 6, 30, 4, 5, 6, 789);
    const response = await queryService(now).execute({
      sql: `
        SELECT business_id, UNIX_TIMESTAMP() AS query_epoch
        FROM service_visits
        WHERE business_id <= 2
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, query_epoch: Math.trunc(now / 1_000) },
      { business_id: 2, query_epoch: Math.trunc(now / 1_000) }
    ]);
  });

  it("composes calendar functions through CTAS and preserves lineage and nulls", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_calendar_boundaries AS
        SELECT business_id,
               ADD_MONTHS(DATE '2024-01-31', business_id) AS shifted_month,
               LAST_DAY(NULLIF(DATE '2024-01-01', DATE '2024-01-01')) AS nullable_end
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      business_id: 1,
      shifted_month: "2024-02-29",
      nullable_end: null
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid calendar signatures, types, patterns, and zones", async () => {
    for (const sql of [
      "SELECT ADD_MONTHS(DATE '2024-01-01', 1.5) AS value FROM service_visits",
      "SELECT NEXT_DAY(DATE '2024-01-01', 'FUNDAY') AS value FROM service_visits",
      "SELECT TRUNC(DATE '2024-01-01', 'DAY') AS value FROM service_visits",
      "SELECT FROM_UNIXTIME('0') AS value FROM service_visits",
      "SELECT UNIX_TIMESTAMP('31-01-2024', 'dd/MM/yyyy') AS value FROM service_visits",
      "SELECT FROM_UTC_TIMESTAMP(TIMESTAMP '2024-01-01 00:00:00', 'Mars/Olympus') AS value FROM service_visits",
      "SELECT MONTHS_BETWEEN(DATE '2024-01-01') AS value FROM service_visits",
      "SELECT TO_DATE('2024-01-01', 'EEEE') AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-calendar-test" },
    persistence: fakePersistence(),
    ...(now === undefined ? {} : { now: () => now })
  });
}
