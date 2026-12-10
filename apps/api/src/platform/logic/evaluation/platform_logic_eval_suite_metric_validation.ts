import type {
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalCustomEvaluatorBinding,
  LogicFunctionDefinition
} from "#shared/logic";
import { logicEvalBuiltInMetricIds } from "#shared/logic";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { isSupportedLogicEvalMetric } from "./platform_logic_eval_run_model.js";

export function validatedLogicEvalMetrics(
  value: unknown,
  definition: LogicFunctionDefinition,
  builtInEvaluators: LogicEvalBuiltInEvaluatorBinding[],
  customEvaluators: LogicEvalCustomEvaluatorBinding[]
): string[] {
  if (!Array.isArray(value)) throw new LogicServiceError("Evaluation Suite evaluators must be an array", 400);
  if (value.length > 50) throw new LogicServiceError("Evaluation Suite must not exceed 50 evaluators", 400);
  const metrics = value.map((metric) => requiredMetricText(metric));
  if (new Set(metrics).size !== metrics.length) {
    throw new LogicServiceError("Evaluation Suite evaluators must be unique", 400);
  }
  const configuredMetricIds = new Set([
    ...builtInEvaluators.flatMap((binding) => logicEvalBuiltInMetricIds(binding)),
    ...customEvaluators.flatMap((binding) => Object.keys(binding.outputMappings))
  ]);
  const unsupported = metrics.filter((metric) => !isSupportedLogicEvalMetric(metric, definition, configuredMetricIds));
  if (unsupported.length) {
    throw new LogicServiceError(`Evaluation Suite evaluators are not supported by this Function: ${unsupported.join(", ")}`, 400);
  }
  return metrics;
}

function requiredMetricText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new LogicServiceError("Evaluation Suite evaluator is required", 400);
  if (text.length > 200) throw new LogicServiceError("Evaluation Suite evaluator must not exceed 200 characters", 400);
  return text;
}
