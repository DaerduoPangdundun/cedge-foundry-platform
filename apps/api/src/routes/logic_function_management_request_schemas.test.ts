import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { logicEvalSuiteUpdateRequestBodySchema } from "./logic_function_management_request_schemas.js";

describe("Logic Function management request schemas", () => {
  it("accepts an explicitly mapped Exact Match evaluator", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "Exact match suite",
      caseDefinitions: [{
        id: "case-one",
        title: "Case one",
        input: { prompt: "hello" },
        expected: { response: "hello" }
      }],
      metrics: ["response_matches"],
      builtInEvaluators: [{
        id: "exact-response",
        evaluatorId: "exact_match",
        metricId: "response_matches",
        actual: { kind: "tested_output", path: "response" },
        expected: { kind: "expected", path: "response" }
      }],
      evaluatorObjectives: { response_matches: { kind: "boolean", expected: true } },
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });

    assert.equal(parsed.builtInEvaluators?.[0]?.evaluatorId, "exact_match");
  });

  it("accepts an Ontology ObjectSet contains evaluator", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "ObjectSet membership suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["selected_account_allowed"],
      builtInEvaluators: [{
        id: "selected-account-in-allowed-set",
        evaluatorId: "object_set_contains",
        metricId: "selected_account_allowed",
        actual: { kind: "tested_output", path: "selectedAccount" },
        expected: { kind: "expected", path: "allowedAccounts" }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });

    assert.equal(parsed.builtInEvaluators?.[0]?.evaluatorId, "object_set_contains");
  });

  it("accepts explicit exact string match options", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "String match suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["response_matches"],
      builtInEvaluators: [{
        id: "exact-string-response",
        evaluatorId: "exact_string_match",
        metricId: "response_matches",
        actual: { kind: "tested_output", path: "response" },
        expected: { kind: "expected", path: "response" },
        options: { ignoreCase: true, trimWhitespace: true }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });
    assert.deepEqual(parsed.builtInEvaluators?.[0]?.options, { ignoreCase: true, trimWhitespace: true });
  });

  it("accepts an Ontology ObjectSet size range evaluator", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "ObjectSet size suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["candidate_account_count_valid"],
      builtInEvaluators: [{
        id: "candidate-account-count-range",
        evaluatorId: "object_set_size_range",
        metricId: "candidate_account_count_valid",
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "static", value: { min: 1, max: 10 } }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });

    assert.equal(parsed.builtInEvaluators?.[0]?.evaluatorId, "object_set_size_range");
  });

  it("accepts an explicitly mapped Regex Match evaluator", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "Regex suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["response_format_valid"],
      builtInEvaluators: [{
        id: "response-regex",
        evaluatorId: "regex_match",
        metricId: "response_format_valid",
        actual: { kind: "tested_output", path: "response" },
        expected: { kind: "static", value: "^READY: .+$" }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });
    assert.equal(parsed.builtInEvaluators?.[0]?.evaluatorId, "regex_match");
  });

  it("accepts integer and floating-point range evaluators", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "Numeric range suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["priority_valid", "confidence_valid"],
      builtInEvaluators: [{
        id: "priority-range",
        evaluatorId: "integer_range",
        metricId: "priority_valid",
        actual: { kind: "tested_input", path: "priority" },
        expected: { kind: "static", value: { min: 1, max: 5 } }
      }, {
        id: "confidence-range",
        evaluatorId: "floating_point_range",
        metricId: "confidence_valid",
        actual: { kind: "tested_output", path: "confidence" },
        expected: { kind: "static", value: { min: 0, max: 1 } }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });
    assert.deepEqual(parsed.builtInEvaluators?.map((binding) => binding.evaluatorId), [
      "integer_range",
      "floating_point_range"
    ]);
  });

  it("accepts a Temporal Range evaluator", () => {
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "Temporal range suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["due_date_valid"],
      builtInEvaluators: [{
        id: "due-date-range",
        evaluatorId: "temporal_range",
        metricId: "due_date_valid",
        actual: { kind: "tested_output", path: "dueDate" },
        expected: { kind: "static", value: { min: "2026-08-01", max: "2026-08-31" } }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });
    assert.equal(parsed.builtInEvaluators?.[0]?.evaluatorId, "temporal_range");
  });

  it("accepts type-specific scalar, array, and string-length evaluators", () => {
    const evaluatorIds = [
      "exact_boolean_match",
      "exact_boolean_array_match",
      "exact_string_array_match",
      "string_length",
      "exact_numeric_match",
      "exact_numeric_array_match",
      "keyword_checker",
      "levenshtein_distance",
      "exact_object_match"
    ] as const;
    const parsed = logicEvalSuiteUpdateRequestBodySchema.parse({
      title: "Typed evaluator suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: evaluatorIds.map((id) => `${id}_metric`),
      builtInEvaluators: evaluatorIds.map((evaluatorId) => ({
        id: `${evaluatorId}-binding`,
        evaluatorId,
        metricId: `${evaluatorId}_metric`,
        actual: { kind: "tested_output", path: "value" },
        expected: { kind: "expected", path: "value" },
        ...(evaluatorId.endsWith("array_match") ? { options: { orderIndependent: true } } : {})
      })),
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });
    assert.deepEqual(parsed.builtInEvaluators?.map((binding) => binding.evaluatorId), evaluatorIds);
  });

  it("rejects unsupported or incomplete built-in evaluator mappings", () => {
    const result = logicEvalSuiteUpdateRequestBodySchema.safeParse({
      title: "Invalid evaluator suite",
      caseDefinitions: [{ id: "case-one", title: "Case one", input: {} }],
      metrics: ["response_matches"],
      builtInEvaluators: [{
        id: "exact-response",
        evaluatorId: "contains",
        metricId: "response_matches",
        actual: { kind: "tested_output", path: "response" },
        expected: { kind: "expected" }
      }],
      expectedUpdatedAt: "2026-08-24T00:00:00.000Z"
    });

    assert.equal(result.success, false);
  });
});
