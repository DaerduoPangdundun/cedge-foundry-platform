import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchesPlatformNumericValueType,
  parsePlatformNumericValue
} from "./numeric_types.js";

describe("platform numeric value types", () => {
  it("enforces short, integer, long, float, and double semantics", () => {
    assert.equal(matchesPlatformNumericValueType(32_767, "short"), true);
    assert.equal(matchesPlatformNumericValueType(32_768, "short"), false);
    assert.equal(matchesPlatformNumericValueType(2_147_483_647, "integer"), true);
    assert.equal(matchesPlatformNumericValueType(2_147_483_648, "integer"), false);
    assert.equal(matchesPlatformNumericValueType(Number.MAX_SAFE_INTEGER, "long"), true);
    assert.equal(matchesPlatformNumericValueType(Number.MAX_SAFE_INTEGER + 1, "long"), false);
    assert.equal(matchesPlatformNumericValueType(3.4e38, "float"), true);
    assert.equal(matchesPlatformNumericValueType(3.5e38, "float"), false);
    assert.equal(matchesPlatformNumericValueType(Number.MAX_VALUE, "double"), true);
  });

  it("parses only values representable by the declared numeric type", () => {
    assert.deepEqual(parsePlatformNumericValue("42", "integer"), { ok: true, value: 42 });
    assert.deepEqual(parsePlatformNumericValue("42.5", "integer"), { ok: false });
    assert.deepEqual(parsePlatformNumericValue("Infinity", "double"), { ok: false });
  });
});
