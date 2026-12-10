import { randomUUID } from "node:crypto";
import type {
  LogicEvalExperimentRequest,
  LogicEvalExperimentRunMetadata,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition
} from "#shared/logic";
import { generatedEvalCaseDefinitions } from "./platform_logic_eval_execution.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

const MAX_PARAMETERS = 5;
const MAX_VALUES_PER_PARAMETER = 25;
const MAX_COMBINATIONS = 25;
const MAX_CASE_ITERATIONS = 500;

export interface LogicEvalExperimentPlan {
  experimentId: string;
  name: string;
  parameterOptions: Record<string, unknown[]>;
  combinations: Record<string, unknown>[];
}

export function createLogicEvalExperimentPlan(
  value: LogicEvalExperimentRequest | undefined,
  definition: LogicFunctionDefinition,
  materializedCaseCount: number,
  iterations: number
): LogicEvalExperimentPlan | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogicServiceError("Logic Evaluation experiment must be an object", 400);
  }
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name || name.length > 100) {
    throw new LogicServiceError("Logic Evaluation experiment name must contain 1 to 100 characters", 400);
  }
  if (!value.parameters || typeof value.parameters !== "object" || Array.isArray(value.parameters)) {
    throw new LogicServiceError("Logic Evaluation experiment parameters must be an object", 400);
  }
  const requestedIds = Object.keys(value.parameters);
  if (!requestedIds.length || requestedIds.length > MAX_PARAMETERS) {
    throw new LogicServiceError(`Logic Evaluation experiment must define 1 to ${MAX_PARAMETERS} parameters`, 400);
  }
  const inputIds = new Set(definition.inputs.map((input) => input.id));
  const unknown = requestedIds.filter((id) => !inputIds.has(id));
  if (unknown.length) {
    throw new LogicServiceError(`Logic Evaluation experiment references unknown Function inputs: ${unknown.join(", ")}`, 400);
  }
  const orderedIds = definition.inputs.map((input) => input.id).filter((id) => requestedIds.includes(id));
  const parameterOptions: Record<string, unknown[]> = {};
  let combinationCount = 1;
  for (const id of orderedIds) {
    const values = value.parameters[id];
    if (!Array.isArray(values) || !values.length || values.length > MAX_VALUES_PER_PARAMETER) {
      throw new LogicServiceError(
        `Logic Evaluation experiment parameter ${id} must contain 1 to ${MAX_VALUES_PER_PARAMETER} values`,
        400
      );
    }
    if (!values.every(isJsonValue)) {
      throw new LogicServiceError(`Logic Evaluation experiment parameter ${id} values must be JSON`, 400);
    }
    const serialized = values.map((candidate) => JSON.stringify(candidate));
    if (new Set(serialized).size !== values.length) {
      throw new LogicServiceError(`Logic Evaluation experiment parameter ${id} values must be unique`, 400);
    }
    combinationCount *= values.length;
    if (combinationCount > MAX_COMBINATIONS) {
      throw new LogicServiceError(
        `Logic Evaluation experiment grid must not exceed ${MAX_COMBINATIONS} combinations`,
        400
      );
    }
    parameterOptions[id] = structuredClone(values);
  }
  const totalCaseIterations = combinationCount * materializedCaseCount * iterations;
  if (totalCaseIterations > MAX_CASE_ITERATIONS) {
    throw new LogicServiceError(
      `Logic Evaluation experiment must not exceed ${MAX_CASE_ITERATIONS} case iterations`,
      400
    );
  }
  return {
    experimentId: randomUUID(),
    name,
    parameterOptions,
    combinations: gridCombinations(parameterOptions)
  };
}

export function logicEvalSuiteWithExperimentParameters(
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition,
  parameters: Record<string, unknown>
): LogicEvalSuiteDefinition {
  const caseDefinitions = suite.caseDefinitions ?? generatedEvalCaseDefinitions(suite, definition);
  return {
    ...suite,
    caseDefinitions: caseDefinitions.map((testCase) => ({
      ...testCase,
      input: { ...structuredClone(testCase.input), ...structuredClone(parameters) }
    }))
  };
}

export function logicEvalExperimentRunMetadata(
  plan: LogicEvalExperimentPlan,
  parameters: Record<string, unknown>,
  combinationIndex: number
): LogicEvalExperimentRunMetadata {
  return {
    experimentId: plan.experimentId,
    name: plan.name,
    combinationIndex,
    combinationCount: plan.combinations.length,
    parameters: structuredClone(parameters)
  };
}

function gridCombinations(parameterOptions: Record<string, unknown[]>): Record<string, unknown>[] {
  return Object.entries(parameterOptions).reduce<Record<string, unknown>[]>((combinations, [id, values]) => (
    combinations.flatMap((combination) => values.map((value) => ({
      ...combination,
      [id]: structuredClone(value)
    })))
  ), [{}]);
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!value || typeof value !== "object") return false;
  return Object.values(value).every(isJsonValue);
}
