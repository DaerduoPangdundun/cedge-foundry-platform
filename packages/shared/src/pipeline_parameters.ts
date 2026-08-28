import type {
  PipelineParameterDefinition,
  PipelineTransformStep,
  PipelineWorkspaceState
} from "./pipeline.js";

export type PipelineParameterIssueCode =
  | "duplicate_id"
  | "duplicate_name"
  | "invalid_definition"
  | "missing_definition"
  | "missing_value"
  | "stale_output"
  | "stale_transform"
  | "unsupported_usage";

export interface PipelineParameterIssue {
  code: PipelineParameterIssueCode;
  message: string;
  parameterId?: string;
  stepId?: string;
  transformId?: string;
  outputId?: string;
}

const PARAMETER_KINDS = new Set([
  "constant",
  "regex",
  "struct_locator",
  "column",
  "expression"
]);

const PARAMETER_VALUE_TYPES = new Set([
  "String",
  "Integer",
  "Long",
  "Double",
  "Boolean",
  "Date",
  "Timestamp"
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizedText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

function normalizedConstantValue(
  value: unknown,
  valueType: Extract<PipelineParameterDefinition, { kind: "constant" }>["valueType"]
): string | number | boolean | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (valueType === "Boolean") {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
  }
  if (valueType === "Integer" || valueType === "Long" || valueType === "Double") {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return undefined;
    if ((valueType === "Integer" || valueType === "Long") && !Number.isInteger(numeric)) return undefined;
    return numeric;
  }
  return typeof value === "string" ? value : String(value);
}

export function normalizePipelineParameterDefinition(
  value: unknown
): PipelineParameterDefinition | null {
  if (!isRecord(value)) return null;
  const id = normalizedText(value.id);
  const name = normalizedText(value.name);
  const kind = normalizedText(value.kind);
  if (!id || !name || !kind || !PARAMETER_KINDS.has(kind)) return null;
  const description = normalizedText(value.description);
  if (kind === "constant") {
    const valueType = normalizedText(value.valueType);
    if (!valueType || !PARAMETER_VALUE_TYPES.has(valueType)) return null;
    const typedValueType = valueType as Extract<PipelineParameterDefinition, { kind: "constant" }>["valueType"];
    const normalizedValue = normalizedConstantValue(value.value, typedValueType);
    return {
      id,
      name,
      kind,
      valueType: typedValueType,
      ...(description ? { description } : {}),
      ...(normalizedValue !== undefined ? { value: normalizedValue } : {})
    };
  }
  return {
    id,
    name,
    kind: kind as Exclude<PipelineParameterDefinition["kind"], "constant">,
    ...(description ? { description } : {}),
    ...(typeof value.value === "string" && value.value.length ? { value: value.value } : {})
  };
}

export function normalizePipelineParameters(value: unknown): PipelineParameterDefinition[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const parameter = normalizePipelineParameterDefinition(candidate);
    return parameter ? [parameter] : [];
  });
}

export function pipelineParameterHasValue(parameter: PipelineParameterDefinition): boolean {
  return parameter.value !== undefined;
}

export function pipelineParameterValueText(parameter: PipelineParameterDefinition): string | undefined {
  if (!pipelineParameterHasValue(parameter)) return undefined;
  return String(parameter.value);
}

export function pipelineParameterReferencesInStep(step: PipelineTransformStep): string[] {
  return Array.from(new Set(
    (step.expressionValues ?? [])
      .filter((value): value is Extract<NonNullable<PipelineTransformStep["expressionValues"]>[number], { kind: "parameter" }> =>
        value.kind === "parameter")
      .map((value) => value.parameterId)
      .filter(Boolean)
  ));
}

export function pipelineParameterReferencesInTransform(
  transform: PipelineWorkspaceState["localTransforms"][number]
): string[] {
  return Array.from(new Set(transform.steps.flatMap(pipelineParameterReferencesInStep)));
}

export function pipelineParametersFingerprint(parameters: PipelineParameterDefinition[] | undefined): string {
  const canonical = normalizePipelineParameters(parameters)
    .map((parameter) => ({ ...parameter }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const text = JSON.stringify(canonical);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function parameterizedTransformIds(
  localTransforms: PipelineWorkspaceState["localTransforms"]
): Set<string> {
  const parameterized = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const transform of localTransforms) {
      if (
        parameterized.has(transform.id)
        || (
          !pipelineParameterReferencesInTransform(transform).length
          && !parameterized.has(transform.sourceNodeId)
        )
      ) continue;
      parameterized.add(transform.id);
      changed = true;
    }
  }
  return parameterized;
}

export function pipelineParameterIssues({
  localOutputs,
  localTransforms,
  parameters: raw
}: Pick<PipelineWorkspaceState, "localOutputs" | "localTransforms" | "parameters">
): PipelineParameterIssue[] {
  const parameters = normalizePipelineParameters(raw);
  const issues: PipelineParameterIssue[] = [];
  const containsInvalidValue = Array.isArray(raw) && raw.some((candidate) => {
    if (!isRecord(candidate)) return false;
    const normalized = normalizePipelineParameterDefinition(candidate);
    if (!normalized || candidate.value === undefined || candidate.value === null || candidate.value === "") return false;
    return normalized.value === undefined;
  });
  if (Array.isArray(raw) && (parameters.length !== raw.length || containsInvalidValue)) {
    issues.push({
      code: "invalid_definition",
      message: "Pipeline parameters contain an invalid definition."
    });
  }
  const parameterById = new Map<string, PipelineParameterDefinition>();
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const parameter of parameters) {
    const normalizedName = parameter.name.toLocaleLowerCase();
    if (ids.has(parameter.id)) {
      issues.push({
        code: "duplicate_id",
        message: `Pipeline parameter id '${parameter.id}' is duplicated.`,
        parameterId: parameter.id
      });
    }
    if (names.has(normalizedName)) {
      issues.push({
        code: "duplicate_name",
        message: `Pipeline parameter name '${parameter.name}' is duplicated.`,
        parameterId: parameter.id
      });
    }
    ids.add(parameter.id);
    names.add(normalizedName);
    parameterById.set(parameter.id, parameter);
  }

  const fingerprint = pipelineParametersFingerprint(parameters);
  const parameterized = parameterizedTransformIds(localTransforms);
  for (const transform of localTransforms) {
    const references = pipelineParameterReferencesInTransform(transform);
    for (const step of transform.steps) {
      for (const parameterId of pipelineParameterReferencesInStep(step)) {
        const parameter = parameterById.get(parameterId);
        if (!parameter) {
          issues.push({
            code: "missing_definition",
            message: `Transform '${transform.id}' references missing pipeline parameter '${parameterId}'.`,
            parameterId,
            stepId: step.id,
            transformId: transform.id
          });
          continue;
        }
        if (!pipelineParameterHasValue(parameter)) {
          issues.push({
            code: "missing_value",
            message: `Pipeline parameter '${parameter.name}' requires a value before deployment.`,
            parameterId,
            stepId: step.id,
            transformId: transform.id
          });
        }
        if (parameter.kind !== "constant" && parameter.kind !== "column") {
          issues.push({
            code: "unsupported_usage",
            message: `Pipeline parameter '${parameter.name}' cannot be used in this transform expression.`,
            parameterId,
            stepId: step.id,
            transformId: transform.id
          });
        }
      }
    }
    if (parameterized.has(transform.id) && transform.parameterDigest !== fingerprint) {
      issues.push({
        code: "stale_transform",
        message: `Transform '${transform.id}' must be recomputed for the current pipeline parameter values.`,
        transformId: transform.id
      });
    }
  }

  for (const output of localOutputs) {
    if (parameterized.has(output.sourceNodeId) && output.parameterDigest !== fingerprint) {
      issues.push({
        code: "stale_output",
        message: `Output '${output.id}' must be recomputed for the current pipeline parameter values.`,
        outputId: output.id
      });
    }
  }
  return issues;
}

export function pipelineWorkspaceParameterIssues(
  workspace: PipelineWorkspaceState
): PipelineParameterIssue[] {
  return pipelineParameterIssues(workspace);
}
