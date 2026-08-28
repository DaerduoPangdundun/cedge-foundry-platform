import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio official mathematical functions", () => {
  it("executes the official Furnace mathematical function set", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT
          ACOS(1) AS acos_value,
          ASIN(1) AS asin_value,
          ATAN(1) AS atan_value,
          ATAN2(1, 1) AS atan2_value,
          CBRT(27) AS cbrt_value,
          COS(PI()) AS cos_value,
          COSH(0) AS cosh_value,
          DEGREES(PI()) AS degree_value,
          E() AS e_value,
          EXP(1) AS exp_value,
          LN(E()) AS ln_value,
          LOG(2, 8) AS log_value,
          LOG10(100) AS log10_value,
          LOG2(8) AS log2_value,
          RADIANS(180) AS radian_value,
          ROUND(-2.5) AS rounded_integer,
          ROUND(123.456, 2) AS rounded_decimal,
          SIGN(-5) AS sign_value,
          SIN(PI() / 2) AS sin_value,
          SINH(0) AS sinh_value,
          SQRT(16) AS sqrt_value,
          TAN(0) AS tan_value,
          TANH(0) AS tanh_value,
          BIN(13) AS binary_value,
          BIN(-13) AS negative_binary_value,
          ISNAN(SQRT(-1)) AS invalid_root,
          NANVL(SQRT(-1), 9) AS recovered_root,
          RAND(42) AS seeded_rand,
          RANDOM(42) AS seeded_random
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    const row = response.execution.result.rows[0]!;
    assert.equal(row.acos_value, 0);
    assert.equal(row.asin_value, Math.PI / 2);
    assert.equal(row.atan_value, Math.PI / 4);
    assert.equal(row.atan2_value, Math.PI / 4);
    assert.equal(row.cbrt_value, 3);
    assert.equal(row.cos_value, -1);
    assert.equal(row.cosh_value, 1);
    assert.equal(row.degree_value, 180);
    assert.equal(row.e_value, Math.E);
    assert.equal(row.exp_value, Math.E);
    assert.equal(row.ln_value, 1);
    assert.equal(row.log_value, 3);
    assert.equal(row.log10_value, 2);
    assert.equal(row.log2_value, 3);
    assert.equal(row.radian_value, Math.PI);
    assert.equal(row.rounded_integer, -3);
    assert.equal(row.rounded_decimal, 123.46);
    assert.equal(row.sign_value, -1);
    assert.equal(row.sin_value, 1);
    assert.equal(row.sinh_value, 0);
    assert.equal(row.sqrt_value, 4);
    assert.equal(row.tan_value, 0);
    assert.equal(row.tanh_value, 0);
    assert.equal(row.binary_value, "1101");
    assert.equal(row.negative_binary_value, `${"1".repeat(60)}0011`);
    assert.equal(row.invalid_root, true);
    assert.equal(row.recovered_root, 9);
    assert.equal(row.seeded_rand, row.seeded_random);
    assert.ok(typeof row.seeded_rand === "number" && row.seeded_rand >= 0 && row.seeded_rand < 1);
  });

  it("composes mathematical functions through CTAS with lineage and null propagation", async () => {
    const response = await queryService().execute({
      sql: `
        CREATE OR REPLACE TABLE visit_math AS
        SELECT business_id,
               SQRT(business_id) AS root,
               ROUND(POWER(business_id, 2), 1) AS squared,
               SIN(NULLIF(business_id, business_id)) AS nullable_sine
        FROM service_visits
        WHERE business_id = 12
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.savedTable?.rows, [{
      business_id: 12,
      root: Math.sqrt(12),
      squared: 144,
      nullable_sine: null
    }]);
    assert.deepEqual(response.execution.savedTable?.inputs, ["service_visits"]);
  });

  it("fails closed for invalid mathematical signatures, types, and divisors", async () => {
    for (const sql of [
      "SELECT PI(1) AS value FROM service_visits",
      "SELECT LOG(2) AS value FROM service_visits",
      "SELECT ROUND(2, 1, 1) AS value FROM service_visits",
      "SELECT RAND('seed') AS value FROM service_visits",
      "SELECT BIN('13') AS value FROM service_visits",
      "SELECT MOD(1, 0) AS value FROM service_visits"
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
    storage: { namespace: "sql-studio-math-test" },
    persistence: fakePersistence()
  });
}
