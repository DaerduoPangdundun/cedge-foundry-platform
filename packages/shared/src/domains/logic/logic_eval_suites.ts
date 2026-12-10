import type {
  LogicEvalCaseDefinition,
  LogicEvalObjectSetCaseSource,
  LogicEvalResultDatasetBinding,
  LogicEvalSuiteDefinition,
  LogicFunctionId
} from "../../logic.js";
import type { LocalizedText } from "../../ontology.js";

export interface LogicEvalEvaluatorDefinition {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  metricType: "boolean" | "number";
  builtIn: boolean;
  configuration?: "actual_expected";
  outputs?: Array<{
    id: string;
    label: LocalizedText;
    metricType: "boolean" | "number";
  }>;
}

export type LogicEvalEvaluatorObjective =
  | { kind: "boolean"; expected: boolean }
  | {
      kind: "number";
      operator: "equal" | "greater_than" | "greater_than_or_equal" | "less_than" | "less_than_or_equal";
      target: number;
      /** Used only by equal; defaults to exact equality. */
      tolerance?: number;
    };

export type LogicEvalCustomEvaluatorInputMapping =
  | { kind: "tested_input"; path: string }
  | { kind: "tested_output"; path: string }
  | { kind: "expected"; path: string }
  | { kind: "static"; value: unknown };

export interface LogicEvalCustomEvaluatorOutputMapping {
  outputId: string;
  /** Required when outputId is a struct/object containing multiple metrics. */
  path?: string;
}

/** One read-only published Function may emit one metric or a struct of metrics. */
export interface LogicEvalCustomEvaluatorBinding {
  id: string;
  functionId: LogicFunctionId;
  inputMappings: Record<string, LogicEvalCustomEvaluatorInputMapping>;
  outputMappings: Record<string, LogicEvalCustomEvaluatorOutputMapping>;
}

export type LogicEvalBuiltInEvaluatorActualMapping =
  | { kind: "tested_input"; path: string }
  | { kind: "tested_output"; path: string };

export type LogicEvalBuiltInEvaluatorExpectedMapping =
  | { kind: "expected"; path: string }
  | { kind: "static"; value: unknown };

export interface LogicEvalBuiltInEvaluatorOutputMapping {
  outputId: string;
}

/** Explicit output-to-metric mappings support both single- and multi-metric built-ins. */
export interface LogicEvalBuiltInEvaluatorBinding {
  id: string;
  evaluatorId: "exact_match" | "exact_boolean_match" | "exact_boolean_array_match"
    | "exact_string_match" | "exact_string_array_match" | "regex_match" | "levenshtein_distance"
    | "string_length" | "keyword_checker"
    | "exact_numeric_match" | "exact_numeric_array_match"
    | "exact_object_match"
    | "integer_range" | "floating_point_range" | "temporal_range"
    | "object_set_contains" | "object_set_size_range";
  outputMappings: Record<string, LogicEvalBuiltInEvaluatorOutputMapping>;
  actual: LogicEvalBuiltInEvaluatorActualMapping;
  expected: LogicEvalBuiltInEvaluatorExpectedMapping;
  /** Exact string match is strict by default; relaxations must be explicit and persisted. */
  options?: {
    ignoreCase?: boolean;
    trimWhitespace?: boolean;
    orderIndependent?: boolean;
  };
}

export function logicEvalBuiltInMetricIds(binding: LogicEvalBuiltInEvaluatorBinding): string[] {
  return Object.keys(binding.outputMappings);
}

export function logicEvalBuiltInMetricIdForOutput(
  binding: LogicEvalBuiltInEvaluatorBinding,
  outputId: string
): string | undefined {
  return Object.entries(binding.outputMappings)
    .find(([, mapping]) => mapping.outputId === outputId)?.[0];
}

export interface LogicEvalEvaluatorCatalogResponse {
  ok: true;
  generatedAt: string;
  functionId: LogicFunctionId;
  evaluators: LogicEvalEvaluatorDefinition[];
}

export interface LogicEvalSuiteCreateRequest {
  title: string;
  functionId: LogicFunctionId;
  projectId: string;
}

export interface LogicEvalSuiteUpdateRequest {
  title: string;
  caseDefinitions: LogicEvalCaseDefinition[];
  /** Omit to preserve, provide null to remove, or provide all sources to replace. */
  objectSetCaseSources?: LogicEvalObjectSetCaseSource[] | null;
  /** Omit to preserve, provide null to remove, or bind an active same-project Dataset. */
  resultDataset?: LogicEvalResultDatasetBinding | null;
  metrics: string[];
  /** Omit to preserve existing bindings; provide an empty array to remove all. */
  customEvaluators?: LogicEvalCustomEvaluatorBinding[];
  /** Omit to preserve existing bindings; provide an empty array to remove all. */
  builtInEvaluators?: LogicEvalBuiltInEvaluatorBinding[];
  evaluatorObjectives?: Record<string, LogicEvalEvaluatorObjective>;
  expectedUpdatedAt: string;
}

export interface LogicEvalSuiteResponse {
  ok: true;
  generatedAt: string;
  suite: LogicEvalSuiteDefinition;
}
