import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertCalculationUnit, normalizeCalculationUnit } from "./calculation_units.js";

describe("calculation unit conversion", () => {
  it("converts maritime speed, distance, and mass units", () => {
    const knots = convertCalculationUnit(10, "m/s", "kn");
    assert.equal(knots.ok, true);
    assert.ok(knots.ok && Math.abs(knots.value - 19.4384449244) < 1e-9);
    assert.deepEqual(convertCalculationUnit(1, "nautical miles", "km"), {
      ok: true,
      value: 1.852,
      dimension: "length"
    });
    assert.deepEqual(convertCalculationUnit(12, "tonnes", "kg"), {
      ok: true,
      value: 12_000,
      dimension: "mass"
    });
  });

  it("converts angle, temperature, and pressure units", () => {
    const radians = convertCalculationUnit(180, "degree", "rad");
    assert.ok(radians.ok && Math.abs(radians.value - Math.PI) < 1e-12);
    assert.deepEqual(convertCalculationUnit(32, "fahrenheit", "celsius"), {
      ok: true,
      value: 0,
      dimension: "temperature"
    });
    assert.deepEqual(convertCalculationUnit(1_013.25, "hPa", "Pa"), {
      ok: true,
      value: 101_325,
      dimension: "pressure"
    });
  });

  it("normalizes aliases and rejects unsupported or incompatible conversions", () => {
    assert.equal(normalizeCalculationUnit(" knots "), "kn");
    assert.equal(normalizeCalculationUnit("unknown"), null);
    assert.equal(convertCalculationUnit(1, "kg", "kn").ok, false);
    assert.equal(convertCalculationUnit(Number.NaN, "kg", "t").ok, false);
  });
});
