import type {
  PipelineCustomFunctionArgument,
  PipelineCustomFunctionDefinition,
  PipelineTransformExpressionValue,
  PipelineTransformStep,
  PipelineWorkspaceState
} from "./pipeline.js";
import { analyzeCalculationExpression } from "./calculation_analysis.js";
import { tryParseCalculationExpression } from "./calculation_parser.js";
import { validateCalculationExpression } from "./calculation_validation.js";

export type PipelineCustomFunctionIssueCode =
  | "invalid_definition"
  | "duplicate_id"
  | "duplicate_name"
  | "duplicate_argument"
  | "missing_function"
  | "missing_argument"
  | "unknown_argument"
  | "invalid_argument_binding"
  | "invalid_function_context"
  | "recursive_function"
  | "stale_transform"
  | "stale_output";

export interface PipelineCustomFunctionIssue {
  code: PipelineCustomFunctionIssueCode;
  message: string;
  functionId?: string;
  stepId?: string;
}

const VALUE_TYPES = new Set(["String", "Integer", "Long", "Double", "Boolean", "Date", "Timestamp"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.trim() || undefined;
}

function normalizeExpressionValue(value: unknown): PipelineTransformExpressionValue | null {
  if (!isRecord(value)) return null;
  if (value.kind === "column" && text(value.columnKey)) {
    return { kind: "column", columnKey: text(value.columnKey)! };
  }
  if (value.kind === "literal" && typeof value.value === "string") {
    return { kind: "literal", value: value.value };
  }
  if (value.kind === "parameter" && text(value.parameterId)) {
    return { kind: "parameter", parameterId: text(value.parameterId)! };
  }
  if (value.kind === "argument" && text(value.argumentId)) {
    return { kind: "argument", argumentId: text(value.argumentId)! };
  }
  return null;
}

function normalizeArgument(value: unknown): PipelineCustomFunctionArgument | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const name = text(value.name);
  const valueType = text(value.valueType);
  if (!id || !name || !valueType || !VALUE_TYPES.has(valueType)) return null;
  const description = text(value.description);
  const bindingMode = value.bindingMode === "column" ? "column" : undefined;
  return {
    id,
    name,
    valueType: valueType as PipelineCustomFunctionArgument["valueType"],
    ...(bindingMode ? { bindingMode } : {}),
    ...(description ? { description } : {})
  };
}

function normalizeArguments(value: unknown): PipelineCustomFunctionArgument[] | null {
  if (!Array.isArray(value)) return [];
  const argumentsList = value.map(normalizeArgument);
  return argumentsList.every(Boolean) ? argumentsList as PipelineCustomFunctionArgument[] : null;
}

export function normalizePipelineCustomFunctionDefinition(
  value: unknown
): PipelineCustomFunctionDefinition | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const name = text(value.name);
  const description = text(value.description);
  const argumentsList = normalizeArguments(value.arguments);
  if (!id || !name || !argumentsList) return null;
  if (value.kind === "expression" && isRecord(value.definition)) {
    const source = customExpressionSource(value.definition, argumentsList);
    if (!source) return null;
    const parsed = tryParseCalculationExpression(source);
    if (!parsed.ok || !validateCalculationExpression(parsed.expression).ok) return null;
    const argumentNames = new Set(argumentsList.map((argument) => argument.name));
    if (analyzeCalculationExpression(parsed.expression).inputPaths.some((path) => !argumentNames.has(path))) {
      return null;
    }
    return {
      id,
      name,
      kind: "expression",
      arguments: argumentsList,
      ...(description ? { description } : {}),
      definition: {
        language: "calculation",
        source,
        expression: parsed.expression
      }
    };
  }
  if (value.kind === "transform" && Array.isArray(value.steps)) {
    const steps = value.steps.filter((step): step is PipelineTransformStep =>
      isRecord(step) && Boolean(text(step.id)) && Boolean(text(step.kind)));
    if (!steps.length || steps.length !== value.steps.length) return null;
    return {
      id,
      name,
      kind: "transform",
      arguments: argumentsList,
      ...(description ? { description } : {}),
      steps
    };
  }
  return null;
}

function customExpressionSource(
  definition: Record<string, unknown>,
  argumentsList: PipelineCustomFunctionArgument[]
): string | null {
  if (definition.language === "calculation") return text(definition.source) ?? null;

  // Read old workspaces without keeping the old two-operation model alive.
  const values = Array.isArray(definition.values)
    ? definition.values.map(normalizeExpressionValue)
    : [];
  if (!values.length || !values.every(Boolean)) return null;
  const sourceValues = (values as PipelineTransformExpressionValue[]).map((value) => {
    if (value.kind === "argument") {
      return argumentsList.find((argument) => argument.id === value.argumentId)?.name ?? "";
    }
    if (value.kind === "literal") return JSON.stringify(value.value);
    return "";
  });
  if (sourceValues.some((value) => !value)) return null;
  if (definition.operator === "multiplyNumbers") return sourceValues.join(" * ");
  if (definition.operator === "concatenateStrings") {
    const separator = typeof definition.separator === "string" ? definition.separator : "";
    if (!separator) return `concat(${sourceValues.join(", ")})`;
    return `concat(${sourceValues.flatMap((value, index) =>
      index ? [JSON.stringify(separator), value] : [value]).join(", ")})`;
  }
  return null;
}

export function normalizePipelineCustomFunctions(value: unknown): PipelineCustomFunctionDefinition[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const definition = normalizePipelineCustomFunctionDefinition(candidate);
    return definition ? [definition] : [];
  });
}

export function pipelineCustomFunctionReferencesInStep(step: PipelineTransformStep): string[] {
  return [
    ...(step.kind === "customFunction" && step.customFunctionId ? [step.customFunctionId] : []),
    ...(step.conditions ?? []).flatMap((condition) =>
      condition.customFunctionId ? [condition.customFunctionId] : [])
  ];
}

export function pipelineCustomFunctionIssues({
  customFunctions: raw,
  localTransforms,
  localOutputs
}: Pick<PipelineWorkspaceState, "customFunctions" | "localTransforms" | "localOutputs">): PipelineCustomFunctionIssue[] {
  const functions = normalizePipelineCustomFunctions(raw);
  const issues: PipelineCustomFunctionIssue[] = [];
  if (Array.isArray(raw) && functions.length !== raw.length) {
    issues.push({ code: "invalid_definition", message: "Custom functions contain an invalid definition." });
  }
  const byId = new Map<string, PipelineCustomFunctionDefinition>();
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const definition of functions) {
    const normalizedName = definition.name.toLocaleLowerCase();
    if (ids.has(definition.id)) {
      issues.push({ code: "duplicate_id", message: `Custom function id '${definition.id}' is duplicated.`, functionId: definition.id });
    }
    if (names.has(normalizedName)) {
      issues.push({ code: "duplicate_name", message: `Custom function name '${definition.name}' is duplicated.`, functionId: definition.id });
    }
    ids.add(definition.id);
    names.add(normalizedName);
    byId.set(definition.id, definition);
    const argumentIds = new Set<string>();
    const argumentNames = new Set<string>();
    for (const argument of definition.arguments) {
      if (argumentIds.has(argument.id) || argumentNames.has(argument.name.toLocaleLowerCase())) {
        issues.push({ code: "duplicate_argument", message: `Custom function '${definition.name}' has a duplicate argument.`, functionId: definition.id });
      }
      argumentIds.add(argument.id);
      argumentNames.add(argument.name.toLocaleLowerCase());
    }
  }

  const visitStep = (step: PipelineTransformStep, ownerId?: string, stack: string[] = []) => {
    const invocations = [
      ...(step.kind === "customFunction" && step.customFunctionId
        ? [{ functionId: step.customFunctionId, bindings: step.customFunctionArguments ?? {}, expressionOnly: false }]
        : []),
      ...(step.conditions ?? []).flatMap((condition) => condition.customFunctionId
        ? [{
            functionId: condition.customFunctionId,
            bindings: condition.customFunctionArguments ?? {},
            expressionOnly: true
          }]
        : [])
    ];
    invocations.forEach(({ functionId, bindings, expressionOnly }) => {
    const definition = byId.get(functionId);
    if (!definition) {
      issues.push({ code: "missing_function", message: `Transform references missing custom function '${functionId}'.`, functionId, stepId: step.id });
      return;
    }
    if (expressionOnly && definition.kind !== "expression") {
      issues.push({
        code: "invalid_function_context",
        message: `Filter condition requires a custom expression, but '${definition.name}' is a custom transform.`,
        functionId: definition.id,
        stepId: step.id
      });
      return;
    }
    for (const argument of definition.arguments) {
      if (!bindings[argument.id]) {
        issues.push({ code: "missing_argument", message: `Custom function '${definition.name}' requires argument '${argument.name}'.`, functionId: definition.id, stepId: step.id });
      }
      if (
        bindings[argument.id]
        && argument.bindingMode === "column"
        && bindings[argument.id]?.kind !== "column"
      ) {
        issues.push({
          code: "invalid_argument_binding",
          message: `Custom function '${definition.name}' requires column binding for argument '${argument.name}'.`,
          functionId: definition.id,
          stepId: step.id
        });
      }
    }
    for (const argumentId of Object.keys(bindings)) {
      if (!definition.arguments.some((argument) => argument.id === argumentId)) {
        issues.push({ code: "unknown_argument", message: `Custom function '${definition.name}' has no argument '${argumentId}'.`, functionId: definition.id, stepId: step.id });
      }
    }
    const nextStack = [...stack, ownerId ?? "<workspace>"];
    if (nextStack.includes(definition.id)) {
      issues.push({ code: "recursive_function", message: `Custom function '${definition.name}' is recursive.`, functionId: definition.id, stepId: step.id });
      return;
    }
    if (definition.kind === "transform") {
      definition.steps.forEach((nestedStep) => visitStep(nestedStep, definition.id, nextStack));
    }
    });
  };
  functions.forEach((definition) => {
    if (definition.kind === "transform") definition.steps.forEach((step) => visitStep(step, definition.id));
  });
  localTransforms.forEach((transform) => transform.steps.forEach((step) => visitStep(step)));
  const digest = pipelineCustomFunctionsFingerprint(functions);
  const dependentIds = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const transform of localTransforms) {
      if (dependentIds.has(transform.id)) continue;
      const direct = transform.steps.some((step) => pipelineCustomFunctionReferencesInStep(step).length > 0);
      if (!direct && !dependentIds.has(transform.sourceNodeId)) continue;
      dependentIds.add(transform.id);
      changed = true;
    }
  }
  localTransforms.forEach((transform) => {
    if (dependentIds.has(transform.id) && transform.customFunctionDigest !== digest) {
      issues.push({
        code: "stale_transform",
        message: `Transform '${transform.id}' must be recomputed for the current custom functions.`,
        stepId: transform.steps.find((step) => pipelineCustomFunctionReferencesInStep(step).length > 0)?.id
      });
    }
  });
  localOutputs.forEach((output) => {
    if (dependentIds.has(output.sourceNodeId) && output.customFunctionDigest !== digest) {
      issues.push({
        code: "stale_output",
        message: `Output '${output.id}' must be recomputed for the current custom functions.`
      });
    }
  });
  return issues;
}

export function pipelineCustomFunctionsFingerprint(value: unknown): string {
  const canonical = normalizePipelineCustomFunctions(value).sort((left, right) => left.id.localeCompare(right.id));
  const serialized = JSON.stringify(canonical);
  let hash = 0x811c9dc5;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

const CUSTOM_TRANSFORM_ARGUMENT_PREFIX = "{{customFunctionArgument:";

export function pipelineCustomTransformArgumentToken(argumentId: string): string {
  return `${CUSTOM_TRANSFORM_ARGUMENT_PREFIX}${argumentId}}}`;
}

export function parameterizePipelineCustomTransformSteps(
  steps: PipelineTransformStep[],
  sourceColumnsByArgumentId: Record<string, string>
): PipelineTransformStep[] {
  const replacements = new Map(
    Object.entries(sourceColumnsByArgumentId)
      .filter(([, sourceColumn]) => Boolean(sourceColumn))
      .map(([argumentId, sourceColumn]) => [
        sourceColumn,
        pipelineCustomTransformArgumentToken(argumentId)
      ])
  );
  return steps.map((step) => replaceStepStrings(step, (value, key) =>
    key !== "id" && key !== "kind" && key !== "customFunctionId"
      ? replacements.get(value) ?? value
      : value));
}

export function materializePipelineCustomTransformSteps(
  steps: PipelineTransformStep[],
  valuesByArgumentId: Record<string, string>
): PipelineTransformStep[] {
  const replacements = new Map(
    Object.entries(valuesByArgumentId).map(([argumentId, value]) => [
      pipelineCustomTransformArgumentToken(argumentId),
      value
    ])
  );
  return steps.map((step) => replaceStepStrings(step, (value) => replacements.get(value) ?? value));
}

export function pipelineTransformStepColumnReferences(steps: PipelineTransformStep[]): string[] {
  const keys = new Set<string>();
  const columnProperties = new Set([
    "columnKey",
    "latitudeColumnKey",
    "longitudeColumnKey",
    "jsonInputColumnKey",
    "outputColumnKey",
    "aggregateColumnKey",
    "sourceColumnKeys",
    "groupColumnKeys",
    "dropColumnKeys",
    "multiColumnKeys",
    "arrayElementOutputColumnKeys"
  ]);
  const visit = (value: unknown, key = ""): void => {
    if (typeof value === "string") {
      if (columnProperties.has(key) && value) keys.add(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => visit(entry, key));
      return;
    }
    if (!isRecord(value)) return;
    if (value.kind === "column" && typeof value.columnKey === "string") keys.add(value.columnKey);
    Object.entries(value).forEach(([childKey, child]) => visit(child, childKey));
  };
  steps.forEach((step) => visit(step));
  return [...keys];
}

export function pipelineCustomTransformExternalColumnReferences(
  steps: PipelineTransformStep[]
): string[] {
  const external = new Set<string>();
  const produced = new Set<string>();
  const readColumnProperties = new Set([
    "columnKey",
    "latitudeColumnKey",
    "longitudeColumnKey",
    "jsonInputColumnKey",
    "aggregateColumnKey",
    "sourceColumnKeys",
    "groupColumnKeys",
    "dropColumnKeys",
    "multiColumnKeys"
  ]);

  const collectReads = (value: unknown, key = ""): void => {
    if (typeof value === "string") {
      if (readColumnProperties.has(key) && value && !produced.has(value)) external.add(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => collectReads(entry, key));
      return;
    }
    if (!isRecord(value)) return;
    if (
      value.kind === "column"
      && typeof value.columnKey === "string"
      && !produced.has(value.columnKey)
    ) {
      external.add(value.columnKey);
    }
    Object.entries(value).forEach(([childKey, child]) => collectReads(child, childKey));
  };

  for (const step of steps) {
    collectReads(step);
    if (step.outputColumnKey) produced.add(step.outputColumnKey);
    step.arrayElementOutputColumnKeys?.forEach((columnKey) => produced.add(columnKey));
    step.flattenFields?.forEach((field) =>
      produced.add(`${step.columnPrefix ?? ""}${field.key}`));
  }
  return [...external];
}

function replaceStepStrings(
  step: PipelineTransformStep,
  replace: (value: string, key: string) => string
): PipelineTransformStep {
  const visit = (value: unknown, key = ""): unknown => {
    if (typeof value === "string") return replace(value, key);
    if (Array.isArray(value)) return value.map((entry) => visit(entry, key));
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [
      childKey,
      visit(child, childKey)
    ]));
  };
  return visit(step) as PipelineTransformStep;
}
