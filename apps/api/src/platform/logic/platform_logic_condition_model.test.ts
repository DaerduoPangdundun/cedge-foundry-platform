import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCondition } from "./platform_logic_condition_model.js";

describe("platform logic condition model", () => {
  const context = {
    count: 3,
    enabled: true,
    risk: { flag: "ready", score: 0 },
    status: "ready",
    unset: null
  };

  it("evaluates fixed boolean expressions", () => {
    assert.deepEqual(evaluateCondition(undefined, context), {
      supported: true,
      passed: true,
      expression: "true",
      actual: true,
      expected: true
    });
    assert.deepEqual(evaluateCondition(" false ", context), {
      supported: true,
      passed: false,
      expression: "false",
      actual: false,
      expected: true
    });
  });

  it("evaluates truthy path expressions", () => {
    assert.deepEqual(evaluateCondition("risk.flag", context), {
      supported: true,
      passed: true,
      expression: "risk.flag",
      actual: "ready",
      expected: true
    });
    assert.deepEqual(evaluateCondition("risk.score", context), {
      supported: true,
      passed: false,
      expression: "risk.score",
      actual: 0,
      expected: true
    });
  });

  it("evaluates equality and inequality comparisons", () => {
    assert.deepEqual(evaluateCondition("status == \"ready\"", context), {
      supported: true,
      passed: true,
      expression: "status == \"ready\"",
      actual: "ready",
      expected: "ready",
      operator: "=="
    });
    assert.deepEqual(evaluateCondition("status == \" Ready \"", context), {
      supported: true,
      passed: true,
      expression: "status == \" Ready \"",
      actual: "ready",
      expected: " Ready ",
      operator: "=="
    });
    assert.deepEqual(evaluateCondition("status === \"READY\"", context), {
      supported: true,
      passed: false,
      expression: "status === \"READY\"",
      actual: "ready",
      expected: "READY",
      operator: "==="
    });
    assert.deepEqual(evaluateCondition("count === 3", context), {
      supported: true,
      passed: true,
      expression: "count === 3",
      actual: 3,
      expected: 3,
      operator: "==="
    });
    assert.deepEqual(evaluateCondition("enabled !== false", context), {
      supported: true,
      passed: true,
      expression: "enabled !== false",
      actual: true,
      expected: false,
      operator: "!=="
    });
    assert.deepEqual(evaluateCondition("unset == null", context), {
      supported: true,
      passed: true,
      expression: "unset == null",
      actual: null,
      expected: null,
      operator: "=="
    });
  });

  it("returns unsupported for unsupported or missing expressions", () => {
    assert.deepEqual(evaluateCondition("count > 1", context), {
      supported: false,
      passed: false,
      expression: "count > 1"
    });
    assert.deepEqual(evaluateCondition("missing.path", context), {
      supported: false,
      passed: false,
      expression: "missing.path"
    });
  });
});
