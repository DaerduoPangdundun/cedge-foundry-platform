import type { LogicEvalBuiltInEvaluatorBinding, LogicFunctionDefinition } from "#shared/logic";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { isLogicEvalJsonValue } from "./platform_logic_eval_builtin_value_validation.js";

function requiredMappingText(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new LogicServiceError(`${label} is required`, 400);
  if (text.length > 200) throw new LogicServiceError(`${label} must not exceed 200 characters`, 400);
  return text;
}

export function validatedBuiltInOutputMappings(
  value: unknown,
  bindingId: string
): LogicEvalBuiltInEvaluatorBinding["outputMappings"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} outputMappings must be an object`, 400);
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length !== 1) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} requires exactly one value output mapping`, 400);
  }
  const [metricIdValue, mappingValue] = entries[0]!;
  const metricId = requiredMappingText(metricIdValue, `Evaluation Suite built-in evaluator ${bindingId} metricId`);
  if (!mappingValue || typeof mappingValue !== "object" || Array.isArray(mappingValue)) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} output mapping must be an object`, 400);
  }
  const mapping = mappingValue as Record<string, unknown>;
  if (Object.keys(mapping).some((key) => key !== "outputId") || mapping.outputId !== "value") {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} must map outputId value`, 400);
  }
  return { [metricId]: { outputId: "value" } };
}

export function validatedBuiltInActualMapping(
  value: unknown,
  definition: LogicFunctionDefinition,
  bindingId: string
): LogicEvalBuiltInEvaluatorBinding["actual"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} actual mapping is invalid`, 400);
  }
  const candidate = value as { kind?: unknown; path?: unknown };
  if (candidate.kind !== "tested_input" && candidate.kind !== "tested_output") {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} actual mapping is invalid`, 400);
  }
  const path = requiredMappingText(candidate.path, `Evaluation Suite built-in evaluator ${bindingId} actual path`);
  const rootId = path.split(".")[0]!;
  const parameters = candidate.kind === "tested_input" ? definition.inputs : definition.outputs;
  if (!parameters.some((parameter) => parameter.id === rootId)) {
    throw new LogicServiceError(
      `Evaluation Suite built-in evaluator ${bindingId} references unknown ${candidate.kind}: ${rootId}`,
      400
    );
  }
  return { kind: candidate.kind, path };
}

export function validatedBuiltInExpectedMapping(
  value: unknown,
  bindingId: string
): LogicEvalBuiltInEvaluatorBinding["expected"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} expected mapping is invalid`, 400);
  }
  const candidate = value as { kind?: unknown; path?: unknown; value?: unknown };
  if (candidate.kind === "expected") {
    return {
      kind: "expected",
      path: requiredMappingText(candidate.path, `Evaluation Suite built-in evaluator ${bindingId} expected path`)
    };
  }
  if (candidate.kind === "static" && isLogicEvalJsonValue(candidate.value)) {
    return { kind: "static", value: structuredClone(candidate.value) };
  }
  throw new LogicServiceError(`Evaluation Suite built-in evaluator ${bindingId} expected mapping is invalid`, 400);
}
