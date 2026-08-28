import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionRunRecord } from "#shared/logic";
import {
  evaluateLogicBuiltInEvaluators,
  logicEvalExactValueMatch,
  logicEvalExactStringMatch,
  logicEvalExactScalarArrayMatch,
  logicEvalExactScalarMatch,
  logicEvalExactObjectMatch,
  logicEvalNumericRange,
  logicEvalRegexMatch,
  logicEvalStringLength,
  logicEvalKeywordChecker,
  logicEvalLevenshteinDistance,
  logicEvalTemporalRange,
  logicEvalObjectSetContains,
  logicEvalObjectSetSizeRange
} from "./platform_logic_eval_builtin_evaluators.js";

describe("Logic Evaluation built-in evaluators", () => {
  it("compares JSON recursively and Ontology objects by reference", () => {
    assert.equal(logicEvalExactValueMatch({ b: [1, true], a: "x" }, { a: "x", b: [1, true] }), true);
    assert.equal(logicEvalExactValueMatch([1, 2], [2, 1]), false);
    assert.equal(logicEvalExactValueMatch(
      { objectTypeId: "Aircraft", objectId: "A1", properties: { speed: 100 } },
      { objectTypeId: "Aircraft", objectId: "A1" }
    ), true);
    assert.equal(logicEvalExactValueMatch(
      { objectTypeId: "Aircraft", objectId: "A1" },
      { objectTypeId: "Aircraft", objectId: "A2" }
    ), false);
  });

  it("maps actual outputs and expected columns into one Boolean metric", () => {
    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "exact-summary",
      evaluatorId: "exact_match",
      outputMappings: { summary_matches: { outputId: "value" } },
      actual: { kind: "tested_output", path: "summary" },
      expected: { kind: "expected", path: "summary" }
    }], ["summary_matches"], functionRun({ summary: "approved" }), {}, {
      id: "case-one",
      title: "Case one",
      input: {},
      expected: { summary: "approved" }
    });

    assert.deepEqual(evaluated, { values: { summary_matches: true }, problems: [] });
  });

  it("matches strings strictly by default and applies only configured relaxations", () => {
    assert.deepEqual(logicEvalExactStringMatch(" Approved ", "approved"), { valid: true, value: false });
    assert.deepEqual(logicEvalExactStringMatch(" Approved ", "approved", {
      ignoreCase: true,
      trimWhitespace: true
    }), { valid: true, value: true });
    assert.deepEqual(logicEvalExactStringMatch(1, "1"), { valid: false, value: false });
  });

  it("matches typed Boolean and numeric scalars without coercion", () => {
    assert.deepEqual(logicEvalExactScalarMatch(true, true, "boolean"), { valid: true, value: true });
    assert.deepEqual(logicEvalExactScalarMatch(true, 1, "boolean"), { valid: false, value: false });
    assert.deepEqual(logicEvalExactScalarMatch(3, 3, "number"), { valid: true, value: true });
    assert.deepEqual(logicEvalExactScalarMatch(Number.NaN, Number.NaN, "number"), { valid: false, value: false });
  });

  it("matches typed arrays in order by default and as multisets only when configured", () => {
    assert.deepEqual(logicEvalExactScalarArrayMatch([true, false], [false, true], "boolean"), {
      valid: true,
      value: false
    });
    assert.deepEqual(logicEvalExactScalarArrayMatch([true, false], [false, true], "boolean", {
      orderIndependent: true
    }), { valid: true, value: true });
    assert.deepEqual(logicEvalExactScalarArrayMatch([1, 1, 2], [1, 2, 2], "number", {
      orderIndependent: true
    }), { valid: true, value: false });
    assert.deepEqual(logicEvalExactScalarArrayMatch([" Ready ", "GO"], ["ready", "go"], "string", {
      ignoreCase: true,
      trimWhitespace: true
    }), { valid: true, value: true });
    assert.deepEqual(logicEvalExactScalarArrayMatch([1], ["1"], "number"), { valid: false, value: false });
  });

  it("fails exact string matching closed for a non-string runtime value", () => {
    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "exact-string-summary",
      evaluatorId: "exact_string_match",
      outputMappings: { summary_matches: { outputId: "value" } },
      actual: { kind: "tested_output", path: "summary" },
      expected: { kind: "static", value: "approved" },
      options: { ignoreCase: true }
    }], ["summary_matches"], functionRun({ summary: { value: "approved" } }), {}, {
      id: "case-one",
      title: "Case one",
      input: {}
    });
    assert.equal(evaluated.values.summary_matches, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_type_mismatch");
  });

  it("matches strings with a validated safe regular expression", () => {
    assert.deepEqual(logicEvalRegexMatch("Vessel SG-204 is ready", "^Vessel SG-[0-9]+ is ready$"), {
      valid: true,
      value: true
    });
    assert.deepEqual(logicEvalRegexMatch("Vessel is delayed", "^Vessel .+ is ready$"), {
      valid: true,
      value: false
    });
  });

  it("fails Regex Match closed for unsafe, invalid, or non-string values", () => {
    assert.deepEqual(logicEvalRegexMatch("aaaaaaaaaaaaaaaa!", "(a+)+$"), {
      valid: false,
      value: false,
      reason: "invalid_regex"
    });
    assert.deepEqual(logicEvalRegexMatch("ready", "["), {
      valid: false,
      value: false,
      reason: "invalid_regex"
    });
    assert.deepEqual(logicEvalRegexMatch(42, "^[0-9]+$"), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });

    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "summary-regex",
      evaluatorId: "regex_match",
      outputMappings: { summary_format_valid: { outputId: "value" } },
      actual: { kind: "tested_output", path: "summary" },
      expected: { kind: "expected", path: "pattern" }
    }], ["summary_format_valid"], functionRun({ summary: "aaaaaaaaaaaaaaaa!" }), {}, {
      id: "case-one",
      title: "Case one",
      input: {},
      expected: { pattern: "(a+)+$" }
    });
    assert.equal(evaluated.values.summary_format_valid, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_invalid_regex");
  });

  it("checks Unicode string length against an inclusive non-negative integer range", () => {
    assert.deepEqual(logicEvalStringLength("A😀B", { min: 3, max: 3 }), { valid: true, value: true });
    assert.deepEqual(logicEvalStringLength("ready", { max: 4 }), { valid: true, value: false });
    assert.deepEqual(logicEvalStringLength(5, { min: 1 }), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });
    assert.deepEqual(logicEvalStringLength("ready", { min: -1 }), {
      valid: false,
      value: false,
      reason: "invalid_range"
    });
  });

  it("requires every configured literal keyword in bounded text", () => {
    assert.deepEqual(logicEvalKeywordChecker("Vessel release is ready", ["release", "ready"]), {
      valid: true,
      value: true
    });
    assert.deepEqual(logicEvalKeywordChecker("Vessel release is delayed", ["release", "ready"]), {
      valid: true,
      value: false
    });
    assert.deepEqual(logicEvalKeywordChecker("ready", []), {
      valid: false,
      value: false,
      reason: "invalid_keywords"
    });
    assert.deepEqual(logicEvalKeywordChecker(5, ["5"]), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });
  });

  it("returns a bounded Unicode Levenshtein distance as a numeric metric", () => {
    assert.deepEqual(logicEvalLevenshteinDistance("kitten", "sitting"), { valid: true, value: 3 });
    assert.deepEqual(logicEvalLevenshteinDistance("A😀B", "A😃B"), { valid: true, value: 1 });
    assert.deepEqual(logicEvalLevenshteinDistance("same", "same"), { valid: true, value: 0 });
    assert.deepEqual(logicEvalLevenshteinDistance(1, "1"), { valid: false, reason: "type_mismatch" });
  });

  it("checks safe integers and finite numbers against inclusive ranges", () => {
    assert.deepEqual(logicEvalNumericRange(5, { min: 5, max: 10 }, true), { valid: true, value: true });
    assert.deepEqual(logicEvalNumericRange(10, { min: 5, max: 10 }, true), { valid: true, value: true });
    assert.deepEqual(logicEvalNumericRange(10.25, { min: 10, max: 10.5 }, false), { valid: true, value: true });
    assert.deepEqual(logicEvalNumericRange(-0.5, { min: 0 }, false), { valid: true, value: false });
  });

  it("fails numeric ranges closed for incompatible values and malformed bounds", () => {
    assert.deepEqual(logicEvalNumericRange(1.5, { min: 1, max: 2 }, true), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });
    assert.deepEqual(logicEvalNumericRange(Number.POSITIVE_INFINITY, { min: 1 }, false), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });
    assert.deepEqual(logicEvalNumericRange(1, { min: 2, max: 1 }, false), {
      valid: false,
      value: false,
      reason: "invalid_range"
    });
    assert.deepEqual(logicEvalNumericRange(1, { min: 0.5 }, true), {
      valid: false,
      value: false,
      reason: "invalid_range"
    });

    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "priority-range",
      evaluatorId: "integer_range",
      outputMappings: { priority_valid: { outputId: "value" } },
      actual: { kind: "tested_input", path: "priority" },
      expected: { kind: "expected", path: "priorityRange" }
    }], ["priority_valid"], functionRun({}), { priority: 2 }, {
      id: "case-one",
      title: "Case one",
      input: {},
      expected: { priorityRange: { min: 2.5 } }
    });
    assert.equal(evaluated.values.priority_valid, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_invalid_range");
  });

  it("checks strict Date and timezone-qualified Timestamp values against inclusive ranges", () => {
    assert.deepEqual(logicEvalTemporalRange("2026-08-24", {
      min: "2026-08-24",
      max: "2026-08-31"
    }), { valid: true, value: true });
    assert.deepEqual(logicEvalTemporalRange("2026-09-01", {
      min: "2026-08-24",
      max: "2026-08-31"
    }), { valid: true, value: false });
    assert.deepEqual(logicEvalTemporalRange("2026-08-24T08:00:00+08:00", {
      min: "2026-08-24T00:00:00Z",
      max: "2026-08-24T00:00:00.000Z"
    }), { valid: true, value: true });
  });

  it("fails temporal ranges closed for invalid calendars, mixed types, and inverted bounds", () => {
    assert.deepEqual(logicEvalTemporalRange("2026-02-30", { min: "2026-02-01" }), {
      valid: false,
      value: false,
      reason: "type_mismatch"
    });
    assert.deepEqual(logicEvalTemporalRange("2026-08-24", {
      min: "2026-08-24T00:00:00Z"
    }), { valid: false, value: false, reason: "invalid_range" });
    assert.deepEqual(logicEvalTemporalRange("2026-08-24T00:00:00", {
      min: "2026-08-24T00:00:00Z"
    }), { valid: false, value: false, reason: "type_mismatch" });

    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "due-date-range",
      evaluatorId: "temporal_range",
      outputMappings: { due_date_valid: { outputId: "value" } },
      actual: { kind: "tested_output", path: "dueDate" },
      expected: { kind: "expected", path: "dueDateRange" }
    }], ["due_date_valid"], functionRun({ dueDate: "2026-08-24" }), {}, {
      id: "case-one",
      title: "Case one",
      input: {},
      expected: { dueDateRange: { min: "2026-08-31", max: "2026-08-24" } }
    });
    assert.equal(evaluated.values.due_date_valid, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_invalid_range");
  });

  it("checks ObjectSet membership by Ontology identity without reading properties", () => {
    assert.deepEqual(logicEvalObjectSetContains(
      { objectTypeId: "Account", objectId: "A2", properties: { secret: "redacted" } },
      [
        { objectTypeId: "Account", objectId: "A1" },
        { objectTypeId: "Account", objectId: "A2" }
      ]
    ), { valid: true, value: true });
    assert.deepEqual(logicEvalObjectSetContains(
      { objectTypeId: "Account", objectId: "A3" },
      [{ objectTypeId: "Account", objectId: "A1" }]
    ), { valid: true, value: false });
  });

  it("matches typed Ontology objects by identity without persisting properties", () => {
    assert.deepEqual(logicEvalExactObjectMatch(
      { objectTypeId: "Account", objectId: "A1", properties: { secret: "redacted" } },
      { objectTypeId: "Account", objectId: "A1" }
    ), { valid: true, value: true });
    assert.deepEqual(logicEvalExactObjectMatch(
      { objectTypeId: "Account", objectId: "A1" },
      { objectTypeId: "Account", objectId: "A2" }
    ), { valid: true, value: false });
    assert.deepEqual(logicEvalExactObjectMatch(
      { objectTypeId: "Account" },
      { objectTypeId: "Account", objectId: "A1" }
    ), { valid: false, value: false });
  });

  it("fails ObjectSet membership closed for malformed reference values", () => {
    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "account-in-set",
      evaluatorId: "object_set_contains",
      outputMappings: { account_allowed: { outputId: "value" } },
      actual: { kind: "tested_output", path: "account" },
      expected: { kind: "expected", path: "allowedAccounts" }
    }], ["account_allowed"], functionRun({
      account: { objectTypeId: "Account", objectId: "A1" }
    }), {}, {
      id: "case-one",
      title: "Case one",
      input: {},
      expected: { allowedAccounts: [{ objectTypeId: "Account" }] }
    });

    assert.equal(evaluated.values.account_allowed, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_type_mismatch");
  });

  it("checks an Ontology ObjectSet size against an inclusive range", () => {
    const accounts = [
      { objectTypeId: "Account", objectId: "A1", properties: { secret: "redacted" } },
      { objectTypeId: "Account", objectId: "A2" }
    ];
    assert.deepEqual(logicEvalObjectSetSizeRange(accounts, { min: 1, max: 2 }), {
      valid: true,
      value: true
    });
    assert.deepEqual(logicEvalObjectSetSizeRange(accounts, { max: 1 }), {
      valid: true,
      value: false
    });
    assert.deepEqual(logicEvalObjectSetSizeRange([], { min: 0, max: 0 }), {
      valid: true,
      value: true
    });
  });

  it("fails ObjectSet size evaluation closed for malformed sets and ranges", () => {
    const duplicate = [
      { objectTypeId: "Account", objectId: "A1" },
      { objectTypeId: "Account", objectId: "A1" }
    ];
    assert.deepEqual(logicEvalObjectSetSizeRange(duplicate, { min: 1 }), { valid: false, value: false });
    assert.deepEqual(logicEvalObjectSetSizeRange([], { min: 2, max: 1 }), { valid: false, value: false });

    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "account-count-range",
      evaluatorId: "object_set_size_range",
      outputMappings: { account_count_valid: { outputId: "value" } },
      actual: { kind: "tested_output", path: "accounts" },
      expected: { kind: "static", value: { min: -1 } }
    }], ["account_count_valid"], functionRun({ accounts: [] }), {}, {
      id: "case-one",
      title: "Case one",
      input: {}
    });
    assert.equal(evaluated.values.account_count_valid, false);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_type_mismatch");
  });

  it("fails closed when a configured path cannot be resolved", () => {
    const evaluated = evaluateLogicBuiltInEvaluators([{
      id: "exact-missing",
      evaluatorId: "exact_match",
      outputMappings: { missing_matches: { outputId: "value" } },
      actual: { kind: "tested_output", path: "missing" },
      expected: { kind: "static", value: null }
    }], ["missing_matches"], functionRun({}), {}, { id: "case-one", title: "Case one", input: {} });

    assert.equal(evaluated.values.missing_matches, null);
    assert.equal(evaluated.problems[0]?.code, "logic_eval_builtin_evaluator_unresolved");
  });
});

function functionRun(outputs: Record<string, unknown>): LogicFunctionRunRecord {
  return {
    runId: "run-one",
    functionId: "logic.test",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-08-24T00:00:00.000Z",
    completedAt: "2026-08-24T00:00:01.000Z",
    input: {},
    outputs,
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}
