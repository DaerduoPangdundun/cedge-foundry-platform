import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official scalar functions", () => {
  it("executes common string functions shared by Furnace and Ontology SQL", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               CONTAINS(name, 'visit') AS has_visit,
               STARTSWITH(name, 'visit-') AS starts_with_visit,
               CHARACTER_LENGTH(name) AS name_length,
               TRIM(CONCAT('  ', name, '  ')) AS trimmed_name,
               REPLACE(name, 'visit', 'call') AS call_name,
               SUBSTR(name, 1, 5) AS prefix,
               SUBSTRING(name, -1, 1) AS suffix,
               REGEXP_EXTRACT(name, '[0-9]+') AS numeric_part,
               REGEXP_REPLACE(name, '[0-9]+', 'X') AS masked_name
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["has_visit", "boolean"],
      ["starts_with_visit", "boolean"],
      ["name_length", "long"],
      ["trimmed_name", "string"],
      ["call_name", "string"],
      ["prefix", "string"],
      ["suffix", "string"],
      ["numeric_part", "string"],
      ["masked_name", "string"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 12,
      has_visit: true,
      starts_with_visit: true,
      name_length: 8,
      trimmed_name: "visit-12",
      call_name: "call-12",
      prefix: "visit",
      suffix: "2",
      numeric_part: "12",
      masked_name: "visit-X"
    }]);
  });

  it("matches official GREATEST and LEAST null handling", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               GREATEST(NULL, business_id, 100) AS upper_value,
               LEAST(NULL, business_id, 100) AS lower_value,
               GREATEST(NULL, NULL) AS all_unknown,
               CONTAINS(NULL, 'visit') AS nullable_contains
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [column.id, column.type]), [
      ["business_id", "long"],
      ["upper_value", "long"],
      ["lower_value", "long"],
      ["all_unknown", "string"],
      ["nullable_contains", "boolean"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      business_id: 12,
      upper_value: 100,
      lower_value: 12,
      all_unknown: null,
      nullable_contains: null
    }]);
  });

  it("composes scalar output through subqueries and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE normalized_visit_names AS
        SELECT business_id, normalized_name
        FROM (
          SELECT business_id,
                 REGEXP_REPLACE(UPPER(name), '[0-9]+', 'ID') AS normalized_name
          FROM service_visits
        ) normalized
        WHERE normalized_name = 'VISIT-ID'
          AND business_id >= 70
        ORDER BY business_id
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 70, normalized_name: "VISIT-ID" },
      { business_id: 71, normalized_name: "VISIT-ID" },
      { business_id: 72, normalized_name: "VISIT-ID" }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid scalar signatures, types, and patterns", async () => {
    for (const sql of [
      "SELECT CONTAINS(name) AS value FROM service_visits",
      "SELECT SUBSTR(name, '1', 2) AS value FROM service_visits",
      "SELECT REPLACE(name, 'visit') AS value FROM service_visits",
      "SELECT REGEXP_EXTRACT(name, '[') AS value FROM service_visits",
      "SELECT SUBSTRING(name, 1, -1) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-scalar-test" },
    persistence: fakePersistence()
  });
}
