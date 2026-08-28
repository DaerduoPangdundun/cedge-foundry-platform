import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio remaining official string functions", () => {
  it("executes character, UTF-8 length, formatting, position, and Luhn functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT CHR(65) AS chr_value,
               CHAR(321) AS char_modulo_value,
               BIT_LENGTH('Spark SQL') AS ascii_bits,
               BIT_LENGTH('你好') AS unicode_bits,
               OCTET_LENGTH('你好') AS unicode_bytes,
               FORMAT_NUMBER(12332.123456, 4) AS fixed_format,
               FORMAT_NUMBER(12332.123456, '#,###.##') AS pattern_format,
               POSITION('世界' IN '你好世界') AS found_at,
               POSITION('x' IN '你好世界') AS missing_at,
               LUHN_CHECK('79927398713') AS valid_luhn,
               LUHN_CHECK('79927398714') AS invalid_luhn
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      chr_value: "A",
      char_modulo_value: "A",
      ascii_bits: 72,
      unicode_bits: 48,
      unicode_bytes: 6,
      fixed_format: "12,332.1235",
      pattern_format: "12,332.12",
      found_at: 3,
      missing_at: 0,
      valid_luhn: true,
      invalid_luhn: false
    }]);
  });

  it("propagates null values and composes through CTAS", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE string_metric_output AS
        SELECT business_id,
               BIT_LENGTH(name) AS name_bits,
               POSITION('-' IN name) AS separator_position,
               LUHN_CHECK(NULL) AS nullable_check
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      business_id: 1,
      name_bits: 56,
      separator_position: 6,
      nullable_check: null
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for malformed signatures, types, and patterns", async () => {
    for (const sql of [
      "SELECT CHR(name) AS value FROM service_visits",
      "SELECT BIT_LENGTH(business_id) AS value FROM service_visits",
      "SELECT FORMAT_NUMBER(name, 2) AS value FROM service_visits",
      "SELECT FORMAT_NUMBER(business_id, -1) AS value FROM service_visits",
      "SELECT FORMAT_NUMBER(business_id, 'bad') AS value FROM service_visits",
      "SELECT POSITION(name, status) AS value FROM service_visits",
      "SELECT POSITION(name IN business_id) AS value FROM service_visits",
      "SELECT LUHN_CHECK(business_id) AS value FROM service_visits"
    ]) {
      await assert.rejects(
        queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          assert.equal(
            (error as { details?: { code?: string } }).details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection
          );
          return true;
        },
        sql
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-string-metrics-test" },
    persistence: fakePersistence()
  });
}
