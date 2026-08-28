import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  SQL_STUDIO_FUNCTION_CATALOG
} from "./platform_sql_studio_function_catalog.js";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official function introspection", () => {
  it("executes SHOW FUNCTIONS with the official name, kind, and signature columns", async () => {
    const response = await queryService().execute({
      sql: "SHOW FUNCTIONS;"
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.columns.map((column) => [
      column.id,
      column.type
    ]), [
      ["name", "string"],
      ["kind", "string"],
      ["signature", "string"]
    ]);
    assert.equal(response.execution.result.rowCount, SQL_STUDIO_FUNCTION_CATALOG.length);
    assert.deepEqual(response.execution.result.rows[0], {
      name: "abs",
      kind: "scalar",
      signature: "abs(number) -> number"
    });
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "grouping"
      && row.kind === "aggregate"
      && row.signature === "grouping(column) -> long"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "row_number"
      && row.kind === "window"
      && row.signature === "row_number() -> long"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "explode"
      && row.kind === "scalar"
      && row.signature === "explode(array) -> value"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "collect_set"
      && row.kind === "aggregate"
      && row.signature === "collect_set(value) -> array"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "percentile_approx"
      && row.kind === "aggregate"
      && row.signature === "percentile_approx(number, percentage[, accuracy]) -> number|array"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "regexp_extract_all"
      && row.kind === "scalar"
      && row.signature === "regexp_extract_all(string, pattern[, group]) -> array"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "sha2"
      && row.kind === "scalar"
      && row.signature === "sha2(string, bit_length) -> string"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "position"
      && row.kind === "scalar"
      && row.signature === "position(substring IN string) -> long"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "round"
      && row.kind === "scalar"
      && row.signature === "round(number[, decimal_places]) -> number"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "atan2"
      && row.kind === "scalar"
      && row.signature === "atan2(y, x) -> double"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "months_between"
      && row.kind === "scalar"
      && row.signature === "months_between(later, earlier[, round_off]) -> double"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "nvl2"
      && row.kind === "scalar"
      && row.signature === "nvl2(value, when_present, when_missing) -> value"
    ));
    assert.ok(response.execution.result.rows.some((row) =>
      row.name === "st_h3cellids"
      && row.kind === "scalar"
      && row.signature === "st_h3cellids(geometry, level, full_cover) -> array"
    ));
  });

  it("filters function names with SQL LIKE percent and underscore wildcards", async () => {
    const percent = await queryService().execute({
      sql: "SHOW FUNCTIONS LIKE 'regr_%';"
    }, { projectId: "project-one" });
    assert.deepEqual(percent.execution.result.rows.map((row) => row.name), [
      "regr_intercept",
      "regr_slope"
    ]);

    const underscore = await queryService().execute({
      sql: "SHOW FUNCTIONS LIKE 'c_me_dist'"
    }, { projectId: "project-one" });
    assert.deepEqual(underscore.execution.result.rows, [{
      name: "cume_dist",
      kind: "window",
      signature: "cume_dist() -> double"
    }]);
  });

  it("records introspection in normal query history without requiring a dataset", async () => {
    const service = queryService();
    const response = await service.execute({
      sql: "SHOW FUNCTIONS LIKE 'abs%'"
    }, { projectId: "project-one" });

    assert.equal(response.execution.status, "succeeded");
    assert.equal(response.execution.result.name, "SQL functions");
    assert.equal(response.workspace.history[0]?.sql, "SHOW FUNCTIONS LIKE 'abs%'");
    assert.equal(response.workspace.history[0]?.sourceTableId, "__sql_studio_functions");
  });

  it("fails closed for malformed SHOW statements and multiple statements", async () => {
    for (const sql of [
      "SHOW FUNCTION",
      "SHOW FUNCTIONS LIKE abs%",
      "SHOW FUNCTIONS LIMIT 10",
      "SHOW FUNCTIONS; SELECT * FROM service_visits"
    ]) {
      await assert.rejects(
        () => queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(queryError.status, 400);
          assert.equal(queryError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement);
          return true;
        }
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-function-catalog-test" },
    persistence: fakePersistence()
  });
}
