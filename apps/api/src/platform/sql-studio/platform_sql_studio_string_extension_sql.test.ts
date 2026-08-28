import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio Furnace string extensions", () => {
  it("executes concatenation, casing, padding, trimming, and positioning", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT CONCAT_WS('/', 'alpha', NULL, 'beta') AS joined,
               ENDSWITH(name, '12') AS has_suffix,
               INITCAP('hELLO wORLD') AS title,
               INSTR('Spark SQL', 'SQL') AS found_at,
               LOCATE('SQL', 'Spark SQL', 2) AS located_at,
               LPAD('hi', 5, 'xy') AS left_padded,
               RPAD('hi', 5, 'xy') AS right_padded,
               LTRIM('  hello') AS left_trimmed,
               RTRIM('hello  ') AS right_trimmed,
               RIGHT('hello', 3) AS rightmost
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      joined: "alpha/beta",
      has_suffix: true,
      title: "Hello World",
      found_at: 7,
      located_at: 7,
      left_padded: "xyxhi",
      right_padded: "hixyx",
      left_trimmed: "hello",
      right_trimmed: "hello",
      rightmost: "llo"
    }]);
  });

  it("matches official split, part, substring-index, and reverse semantics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT SPLIT('a,b,c', ',') AS parts,
               SPLIT_PART('a,b,c', ',', 2) AS second_part,
               SPLIT_PART('a,b,c', ',', -1) AS last_part,
               SPLIT_PART('a,b,c', ',', 5) AS missing_part,
               SUBSTRING_INDEX('a.b.c.d', '.', 2) AS leading_parts,
               SUBSTRING_INDEX('a.b.c.d', '.', -2) AS trailing_parts,
               REVERSE('abc') AS reversed_text,
               REVERSE(ARRAY(1, 2, 3)) AS reversed_array
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["parts", "array"],
      ["second_part", "string"],
      ["last_part", "string"],
      ["missing_part", "string"],
      ["leading_parts", "string"],
      ["trailing_parts", "string"],
      ["reversed_text", "string"],
      ["reversed_array", "array"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      parts: ["a", "b", "c"],
      second_part: "b",
      last_part: "c",
      missing_part: "",
      leading_parts: "a.b",
      trailing_parts: "c.d",
      reversed_text: "cba",
      reversed_array: [3, 2, 1]
    }]);
  });

  it("executes official regular-expression predicates, counts, and arrays", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT REGEXP_LIKE('a1b22c333', '[0-9]+') AS matches,
               RLIKE('a1b22c333', '^[a-z][0-9]') AS rlike_matches,
               REGEXP('a1b22c333', 'c[0-9]+$') AS regexp_matches,
               REGEXP_COUNT('a1b22c333', '[0-9]+') AS match_count,
               REGEXP_EXTRACT_ALL('a1b22c333', '[0-9]+') AS matches_array,
               REGEXP_EXTRACT_ALL('100-200, 300-400', '([0-9]+)-([0-9]+)', 1)
                 AS first_groups
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      matches: true,
      rlike_matches: true,
      regexp_matches: true,
      match_count: 3,
      matches_array: ["1", "22", "333"],
      first_groups: ["100", "300"]
    }]);
  });

  it("composes split output through EXPLODE, CTE, and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_name_tokens AS
        WITH tokenized AS (
          SELECT business_id, SPLIT(name, '-') AS tokens
          FROM service_visits
          WHERE business_id <= 2
        )
        SELECT business_id, EXPLODE(tokens) AS token
        FROM tokenized
        ORDER BY business_id, token
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 1, token: "1" },
      { business_id: 1, token: "visit" },
      { business_id: 2, token: "2" },
      { business_id: 2, token: "visit" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("preserves null behavior and fails closed for invalid signatures and patterns", async () => {
    const nullable = await queryService().execute({
      sql: `
        SELECT CONCAT_WS('-', NULL, 'known') AS skipped_null,
               SPLIT(NULL, ',') AS null_split,
               LPAD('hello', -1, 'x') AS invalid_length
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });
    assert.deepEqual(nullable.execution.result.rows, [{
      skipped_null: "known",
      null_split: null,
      invalid_length: null
    }]);

    for (const sql of [
      "SELECT SPLIT(name) AS value FROM service_visits",
      "SELECT SPLIT_PART(name, '-', 0) AS value FROM service_visits",
      "SELECT LPAD(name, '5', 'x') AS value FROM service_visits",
      "SELECT LOCATE(name) AS value FROM service_visits",
      "SELECT REGEXP_LIKE(name, '[') AS value FROM service_visits",
      "SELECT REGEXP_EXTRACT_ALL(name, '[0-9]+', 1.5) AS value FROM service_visits",
      "SELECT REVERSE(business_id) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-string-extension-test" },
    persistence: fakePersistence()
  });
}
