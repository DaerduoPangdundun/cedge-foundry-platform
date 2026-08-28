import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCalculation } from "./calculation.js";
import {
  CalculationParseError,
  parseCalculationExpression,
  tryParseCalculationExpression
} from "./calculation_parser.js";

describe("calculation expression parser", () => {
  it("respects arithmetic precedence and parentheses", () => {
    assert.equal(evaluateCalculation(parseCalculationExpression("2 + 3 * 4"), {}).value, 14);
    assert.equal(evaluateCalculation(parseCalculationExpression("(2 + 3) * 4"), {}).value, 20);
    assert.equal(evaluateCalculation(parseCalculationExpression("2 ^ 3 ^ 2"), {}).value, 512);
  });

  it("parses paths, comparisons, booleans, and short-circuit conditions", () => {
    const expression = parseCalculationExpression(
      "input.enabled && if(bindings.windSpeed > 20, bindings.baseSpeed - 2, bindings.baseSpeed) == 12"
    );
    assert.equal(evaluateCalculation(expression, {
      input: { enabled: true },
      bindings: { windSpeed: 24, baseSpeed: 14 }
    }).value, true);
  });

  it("parses supported calculation functions", () => {
    const expression = parseCalculationExpression(
      "clamp(base - wind * factor * max(0, cosDegrees(angularDifferenceDegrees(windDirection, course))), 2, 30)"
    );
    assert.equal(evaluateCalculation(expression, {
      base: 14,
      wind: 20,
      factor: 0.1,
      windDirection: 90,
      course: 90
    }).value, 12);
  });

  it("parses generic geographic calculation functions", () => {
    assert.equal(evaluateCalculation(
      parseCalculationExpression(
        "greatCircleDistanceMeters(input.latitudeA, input.longitudeA, input.latitudeB, input.longitudeB)"
      ),
      {
        input: {
          latitudeA: 0,
          longitudeA: 0,
          latitudeB: 0,
          longitudeB: 0
        }
      }
    ).value, 0);
    assert.equal(evaluateCalculation(
      parseCalculationExpression("initialBearingDegrees(0, 0, 0, 1)"),
      {}
    ).value, 90);
  });

  it("parses unit conversion without embedding domain formulas", () => {
    const expression = parseCalculationExpression("convertUnit(input.windSpeed, \"m/s\", \"kn\")");
    const result = evaluateCalculation(expression, { input: { windSpeed: 10 } });
    assert.equal(result.ok, true);
    assert.ok(result.ok && Math.abs((result.value as number) - 19.4384449244) < 1e-9);
  });

  it("parses deterministic date and timestamp functions", () => {
    assert.equal(evaluateCalculation(
      parseCalculationExpression("dateAddDays(toDate(input.startedAt), 3)"),
      { input: { startedAt: "2026-07-27T23:30:00-04:00" } }
    ).value, "2026-07-31");
    assert.equal(evaluateCalculation(
      parseCalculationExpression(
        "timestampDifferenceSeconds(toTimestamp(input.finishedAt), toTimestamp(input.startedAt))"
      ),
      {
        input: {
          startedAt: "2026-07-27T08:00:00.000Z",
          finishedAt: "2026-07-27T08:01:30.000Z"
        }
      }
    ).value, 90);
    assert.equal(evaluateCalculation(
      parseCalculationExpression("hour(timestampAddHours(toTimestamp(input.at), 2))"),
      { input: { at: "2026-07-27T23:00:00.000Z" } }
    ).value, 1);
  });

  it("parses string, null, conversion, and coalesce expressions", () => {
    const expression = parseCalculationExpression(
      "concat('speed=', toString(coalesce(speed, 0)))"
    );
    assert.equal(evaluateCalculation(expression, { speed: null }).value, "speed=0");
    assert.equal(
      evaluateCalculation(parseCalculationExpression("concat('-', '+', '!', '(', ')', ',')"), {}).value,
      "-+!(),"
    );
  });

  it("returns stable source offsets for unsupported syntax and functions", () => {
    assert.throws(
      () => parseCalculationExpression("unknown(1)"),
      (error) => error instanceof CalculationParseError && error.offset === 0
    );
    assert.deepEqual(tryParseCalculationExpression("1 + )"), {
      ok: false,
      error: "Expected an expression, received ) at offset 4.",
      offset: 4
    });
  });
});
