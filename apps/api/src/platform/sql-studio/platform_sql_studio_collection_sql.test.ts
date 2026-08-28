import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio ARRAY, MAP, STRUCT, and JSON execution", () => {
  it("creates typed arrays and executes official set-style array functions", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT ARRAY(1, 2, 2, NULL) AS values,
               ARRAY_DISTINCT(ARRAY(1, 2, 2, NULL)) AS unique_values,
               ARRAY_INTERSECT(ARRAY(1, 2, 3), ARRAY(2, 3, 4)) AS shared_values,
               ARRAY_UNION(ARRAY(1, 2), ARRAY(2, 3)) AS union_values,
               ARRAY_EXCEPT(ARRAY(1, 2, 3), ARRAY(2, 4)) AS remaining_values,
               ARRAY_REMOVE(ARRAY('a', 'b', 'a'), 'a') AS removed_values
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["values", "array"],
      ["unique_values", "array"],
      ["shared_values", "array"],
      ["union_values", "array"],
      ["remaining_values", "array"],
      ["removed_values", "array"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      values: [1, 2, 2, null],
      unique_values: [1, 2, null],
      shared_values: [2, 3],
      union_values: [1, 2, 3],
      remaining_values: [1, 3],
      removed_values: ["b"]
    }]);
  });

  it("matches official array indexing, slicing, ordering, and null semantics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT ARRAY_JOIN(ARRAY('a', NULL, 'b'), '-', 'unknown') AS joined,
               ARRAY_MAX(ARRAY(3, NULL, 7, 2)) AS maximum,
               ARRAY_MIN(ARRAY(3, NULL, 7, 2)) AS minimum,
               ARRAY_POSITION(ARRAY('a', 'b'), 'b') AS position,
               ARRAY_SIZE(ARRAY(1, 2, 3)) AS array_count,
               ARRAY_CONTAINS(ARRAY(1, NULL), 2) AS nullable_contains,
               ARRAYS_OVERLAP(ARRAY(1, NULL), ARRAY(2)) AS nullable_overlap,
               SLICE(ARRAY(1, 2, 3, 4), -2, 2) AS tail_values,
               ARRAY_SORT(ARRAY(3, NULL, 1, 2)) AS sorted_values,
               SORT_ARRAY(ARRAY(3, NULL, 1, 2), false) AS descending_values,
               GET(ARRAY('a', 'b'), 0) AS zero_based,
               ELEMENT_AT(ARRAY('a', 'b'), -1) AS from_end
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      joined: "a-unknown-b",
      maximum: 7,
      minimum: 2,
      position: 2,
      array_count: 3,
      nullable_contains: null,
      nullable_overlap: null,
      tail_values: [3, 4],
      sorted_values: [1, 2, 3, null],
      descending_values: [3, 2, 1, null],
      zero_based: "a",
      from_end: "b"
    }]);
  });

  it("executes sequence, repeat, flatten, size, and cardinality", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT SEQUENCE(5, 1, -2) AS descending_sequence,
               ARRAY_REPEAT('x', 3) AS repeated,
               FLATTEN(ARRAY(ARRAY(1, 2), ARRAY(3), ARRAY())) AS flattened,
               SIZE(ARRAY(1, 2)) AS array_size,
               CARDINALITY(MAP('a', 1, 'b', 2)) AS map_size
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      descending_sequence: [5, 3, 1],
      repeated: ["x", "x", "x"],
      flattened: [1, 2, 3],
      array_size: 2,
      map_size: 2
    }]);
  });

  it("creates maps and structs and preserves them as complex result values", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT MAP('color', 'blue', 'count', 2) AS attributes,
               MAP_KEYS(MAP('color', 'blue', 'count', 2)) AS attribute_names,
               MAP_VALUES(MAP('color', 'blue', 'count', 2)) AS attribute_values,
               ELEMENT_AT(MAP('color', 'blue'), 'color') AS color,
               STRUCT('red', 'large', 2.5) AS product,
               TO_JSON(MAP('a', 1, 'b', ARRAY(2, 3))) AS encoded
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["attributes", "map"],
      ["attribute_names", "array"],
      ["attribute_values", "array"],
      ["color", "string"],
      ["product", "struct"],
      ["encoded", "string"]
    ]);
    assert.deepEqual(response.execution.result.rows, [{
      attributes: { color: "blue", count: 2 },
      attribute_names: ["color", "count"],
      attribute_values: ["blue", 2],
      color: "blue",
      product: { col1: "red", col2: "large", col3: 2.5 },
      encoded: "{\"a\":1,\"b\":[2,3]}"
    }]);
  });

  it("extracts JSON values and reports complex runtime types", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT GET_JSON_OBJECT('{"a":{"b":[1,2]}}', '$.a.b[1]') AS nested_value,
               JSON_ARRAY_LENGTH('[1,2,3]') AS json_length,
               JSON_OBJECT_KEYS('{"a":1,"b":2}') AS json_keys,
               GET_JSON_OBJECT('not-json', '$.a') AS invalid_json,
               ARRAY_DISTINCT(NULL) AS null_array,
               ELEMENT_AT(ARRAY(1), NULL) AS null_index,
               TO_JSON(NULL) AS null_json,
               TYPEOF(ARRAY(1, 2)) AS array_type,
               TYPEOF(MAP('a', 1)) AS map_type
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      nested_value: "2",
      json_length: 3,
      json_keys: ["a", "b"],
      invalid_json: null,
      null_array: null,
      null_index: null,
      null_json: null,
      array_type: "array",
      map_type: "map"
    }]);
  });

  it("expands one array element per result row with official EXPLODE semantics", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT business_id,
               EXPLODE(ARRAY(name, UPPER(name))) AS expanded_name
        FROM service_visits
        WHERE business_id IN (1, 2)
        ORDER BY business_id, expanded_name
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["business_id", "long"],
      ["expanded_name", "string"]
    ]);
    assert.deepEqual(response.execution.result.rows, [
      { business_id: 1, expanded_name: "visit-1" },
      { business_id: 1, expanded_name: "VISIT-1" },
      { business_id: 2, expanded_name: "visit-2" },
      { business_id: 2, expanded_name: "VISIT-2" }
    ]);
  });

  it("composes EXPLODE through a subquery and CTAS lineage", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE expanded_visit_sequence AS
        SELECT business_id, item
        FROM (
          SELECT business_id, EXPLODE(SEQUENCE(1, 3)) AS item
          FROM service_visits
          WHERE business_id = 1
        ) expanded
        ORDER BY item
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [
      { business_id: 1, item: 1 },
      { business_id: 1, item: 2 },
      { business_id: 1, item: 3 }
    ]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("collects arrays in aggregates and expands them through a CTE", async () => {
    const response = await queryService().execute({
      sql: `
        WITH collected AS (
          SELECT COLLECT_SET(status) AS statuses,
                 COLLECT_LIST(status) AS status_events
          FROM service_visits
          WHERE business_id <= 17
        )
        SELECT status_events,
               EXPLODE(statuses) AS status
        FROM collected
        ORDER BY status
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["status_events", "array"],
      ["status", "string"]
    ]);
    assert.equal(response.execution.result.rows.length, 3);
    assert.deepEqual(response.execution.result.rows.map((row) => row.status), [
      "completed",
      "missed",
      "rescheduled"
    ]);
    assert.equal(
      (response.execution.result.rows[0]?.status_events as unknown[])?.length,
      17
    );
  });

  it("fails closed for invalid collection signatures, types, bounds, and generators", async () => {
    for (const sql of [
      "SELECT ARRAY_INTERSECT('not-array', ARRAY(1)) AS value FROM service_visits",
      "SELECT MAP('a', 1, 'missing-value') AS value FROM service_visits",
      "SELECT MAP('a', 1, 'a', 2) AS value FROM service_visits",
      "SELECT EXPLODE('not-array') AS value FROM service_visits",
      "SELECT ARRAY(EXPLODE(ARRAY(1, 2))) AS value FROM service_visits",
      "SELECT EXPLODE(ARRAY(1)), EXPLODE(ARRAY(2)) FROM service_visits",
      "SELECT SEQUENCE(1, 5, -1) AS value FROM service_visits",
      "SELECT SEQUENCE(1, 20000) AS value FROM service_visits",
      "SELECT ELEMENT_AT(ARRAY(1, 2), 0) AS value FROM service_visits",
      "SELECT FLATTEN(ARRAY(1, 2)) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-collection-test" },
    persistence: fakePersistence()
  });
}
