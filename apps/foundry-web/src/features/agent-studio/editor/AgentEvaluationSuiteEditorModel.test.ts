import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createI18n } from "../../../i18n";
import {
  builtInEvaluatorLabelKey,
  builtInEvaluatorAllowedActualTypes,
  builtInExpectedMappingValue,
  defaultBuiltInEvaluatorBinding,
  editableBuiltInEvaluators,
  normalizedBuiltInEvaluators
} from "./AgentEvaluationSuiteEditorModel";

describe("Agent Evaluation Suite editor model", () => {
  it("round-trips static string expected values through JSON editor text", () => {
    const persisted = [{
      id: "exact-response",
      evaluatorId: "exact_match" as const,
      outputMappings: { response_matches: { outputId: "value" } },
      actual: { kind: "tested_output" as const, path: "response" },
      expected: { kind: "static" as const, value: "approved" }
    }];

    const editable = editableBuiltInEvaluators(persisted);
    expect(builtInExpectedMappingValue(editable[0]!.expected)).toBe('"approved"');
    expect(normalizedBuiltInEvaluators(editable, createI18n("en-US"))).toEqual(persisted);
  });

  it("rejects invalid static expected JSON instead of persisting editor text", () => {
    expect(() => normalizedBuiltInEvaluators([{
      id: "exact-response",
      evaluatorId: "exact_match",
      outputMappings: { response_matches: { outputId: "value" } },
      actual: { kind: "tested_output", path: "response" },
      expected: { kind: "static", value: "not-json" }
    }], createI18n("en-US"))).toThrow(/valid static JSON/);
  });

  it("selects an Ontology object output for ObjectSet membership", () => {
    const definition: LogicFunctionDefinition = {
      id: "logic.select-account",
      title: "Select account",
      version: "1.0.0",
      description: "",
      status: "draft",
      inputs: [],
      outputs: [
        { id: "summary", label: "Summary", type: "string", required: true },
        { id: "selectedAccount", label: "Selected account", type: "object", objectTypeId: "Account", required: true },
        { id: "candidateAccounts", label: "Candidate accounts", type: "object_set", objectTypeId: "Account", required: true }
      ],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: ["Account"], readPolicy: "current_user" },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        scope: "user_scoped",
        reviewPolicy: "none",
        auditLevel: "summary"
      },
      evalSuiteIds: [],
      tags: [],
      updatedAt: "2026-08-24T00:00:00.000Z"
    };
    const binding = defaultBuiltInEvaluatorBinding(
      "object_set_contains",
      definition,
      new Set(),
      createI18n("en-US")
    );

    expect(binding.evaluatorId).toBe("object_set_contains");
    expect(binding.actual).toEqual({ kind: "tested_output", path: "selectedAccount" });
    expect(binding.expected).toEqual({ kind: "expected", path: "targetObjectSet" });

    const sizeBinding = defaultBuiltInEvaluatorBinding(
      "object_set_size_range",
      definition,
      new Set(),
      createI18n("en-US")
    );
    expect(sizeBinding.actual).toEqual({ kind: "tested_output", path: "candidateAccounts" });
    expect(sizeBinding.expected).toEqual({ kind: "static", value: '{"min":1}' });

    const stringBinding = defaultBuiltInEvaluatorBinding(
      "exact_string_match",
      definition,
      new Set(),
      createI18n("en-US")
    );
    expect(stringBinding.actual).toEqual({ kind: "tested_output", path: "summary" });
    expect(stringBinding.expected).toEqual({ kind: "expected", path: "summary" });
    expect(stringBinding.options).toEqual({ ignoreCase: false, trimWhitespace: false });

    const regexBinding = defaultBuiltInEvaluatorBinding(
      "regex_match",
      definition,
      new Set(),
      createI18n("en-US")
    );
    expect(regexBinding.actual).toEqual({ kind: "tested_output", path: "summary" });
    expect(regexBinding.expected).toEqual({ kind: "expected", path: "summary" });
    expect(builtInEvaluatorAllowedActualTypes("regex_match")).toEqual(["string"]);
    expect(builtInEvaluatorLabelKey("regex_match")).toBe("agentStudio.evaluation.regexMatch");

    const integerBinding = defaultBuiltInEvaluatorBinding(
      "integer_range",
      {
        ...definition,
        outputs: [...definition.outputs, { id: "priority", label: "Priority", type: "integer", required: true }]
      },
      new Set(),
      createI18n("en-US")
    );
    expect(integerBinding.actual).toEqual({ kind: "tested_output", path: "priority" });
    expect(integerBinding.expected).toEqual({ kind: "static", value: '{"min":0}' });
    expect(builtInEvaluatorAllowedActualTypes("floating_point_range")).toContain("double");

    const dateBinding = defaultBuiltInEvaluatorBinding(
      "temporal_range",
      {
        ...definition,
        outputs: [...definition.outputs, { id: "dueDate", label: "Due date", type: "date", required: true }]
      },
      new Set(),
      createI18n("en-US")
    );
    expect(dateBinding.actual).toEqual({ kind: "tested_output", path: "dueDate" });
    expect(dateBinding.expected).toEqual({ kind: "static", value: '{"min":"2026-01-01"}' });
    expect(builtInEvaluatorAllowedActualTypes("temporal_range")).toEqual(["date", "timestamp"]);
    expect(builtInEvaluatorLabelKey("temporal_range")).toBe("agentStudio.evaluation.temporalRange");

    const timestampBinding = defaultBuiltInEvaluatorBinding(
      "temporal_range",
      {
        ...definition,
        outputs: [...definition.outputs, {
          id: "observedAt",
          label: "Observed at",
          type: "timestamp",
          required: true
        }]
      },
      new Set(),
      createI18n("en-US")
    );
    expect(timestampBinding.actual).toEqual({ kind: "tested_output", path: "observedAt" });
    expect(timestampBinding.expected).toEqual({
      kind: "static",
      value: '{"min":"2026-01-01T00:00:00.000Z"}'
    });

    const typedDefinition: LogicFunctionDefinition = {
      ...definition,
      outputs: [
        ...definition.outputs,
        { id: "ready", label: "Ready", type: "boolean", required: true },
        { id: "flags", label: "Flags", type: "array", elementType: "boolean", required: true },
        { id: "labels", label: "Labels", type: "array", elementType: "string", required: true },
        { id: "score", label: "Score", type: "double", required: true },
        { id: "scores", label: "Scores", type: "array", elementType: "number", required: true }
      ]
    };
    const booleanBinding = defaultBuiltInEvaluatorBinding(
      "exact_boolean_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(booleanBinding.actual).toEqual({ kind: "tested_output", path: "ready" });
    expect(booleanBinding.expected).toEqual({ kind: "expected", path: "ready" });
    const booleanArrayBinding = defaultBuiltInEvaluatorBinding(
      "exact_boolean_array_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(booleanArrayBinding.actual).toEqual({ kind: "tested_output", path: "flags" });
    expect(booleanArrayBinding.options).toEqual({ orderIndependent: false });
    const stringArrayBinding = defaultBuiltInEvaluatorBinding(
      "exact_string_array_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(stringArrayBinding.actual).toEqual({ kind: "tested_output", path: "labels" });
    expect(stringArrayBinding.options).toEqual({
      ignoreCase: false,
      trimWhitespace: false,
      orderIndependent: false
    });
    const numericBinding = defaultBuiltInEvaluatorBinding(
      "exact_numeric_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(numericBinding.actual).toEqual({ kind: "tested_output", path: "score" });
    const numericArrayBinding = defaultBuiltInEvaluatorBinding(
      "exact_numeric_array_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(numericArrayBinding.actual).toEqual({ kind: "tested_output", path: "scores" });
    expect(numericArrayBinding.options).toEqual({ orderIndependent: false });
    const lengthBinding = defaultBuiltInEvaluatorBinding(
      "string_length", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(lengthBinding.actual).toEqual({ kind: "tested_output", path: "summary" });
    expect(lengthBinding.expected).toEqual({ kind: "static", value: '{"min":0}' });
    const keywordBinding = defaultBuiltInEvaluatorBinding(
      "keyword_checker", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(keywordBinding.actual).toEqual({ kind: "tested_output", path: "summary" });
    expect(keywordBinding.expected).toEqual({ kind: "static", value: '["keyword"]' });
    const distanceBinding = defaultBuiltInEvaluatorBinding(
      "levenshtein_distance", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(distanceBinding.actual).toEqual({ kind: "tested_output", path: "summary" });
    expect(distanceBinding.expected).toEqual({ kind: "expected", path: "summary" });
    expect(builtInEvaluatorLabelKey("levenshtein_distance")).toBe("agentStudio.evaluation.levenshteinDistance");
    const objectBinding = defaultBuiltInEvaluatorBinding(
      "exact_object_match", typedDefinition, new Set(), createI18n("en-US")
    );
    expect(objectBinding.actual).toEqual({ kind: "tested_output", path: "selectedAccount" });
    expect(objectBinding.expected).toEqual({ kind: "expected", path: "selectedAccount" });
  });
});
