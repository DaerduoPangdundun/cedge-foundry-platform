import type { Dispatch, SetStateAction } from "react";
import type {
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalCustomEvaluatorBinding,
  LogicEvalObjectSetCaseValueMapping,
  LogicEvalSuiteUpdateRequest,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicRunStatus
} from "#shared/logic";
import type { I18nApi } from "../../../i18n/core";

export type EditableCase = {
  id: string;
  title: string;
  inputJson: string;
  expectedJson: string;
  mode: LogicExecutionMode;
  expectedStatus: LogicRunStatus;
  requiredOutputs: string;
};

export type EditableObjectSetMapping = {
  kind: "none" | LogicEvalObjectSetCaseValueMapping["kind"];
  value: string;
  linkTypeId: string;
  direction: "incoming" | "outgoing";
  linkedObjectTypeId: string;
  limit: number;
};

export type EditableExpectedMapping = {
  id: string;
  mapping: EditableObjectSetMapping;
};

export type EditableObjectSetSource = {
  id: string;
  objectTypeId: string;
  limit: number;
  filterJson: string;
  mappings: Record<string, EditableObjectSetMapping>;
  expectedMappings: EditableExpectedMapping[];
};

export const emptyObjectSetMapping: EditableObjectSetMapping = {
  kind: "none",
  value: "",
  linkTypeId: "",
  direction: "outgoing",
  linkedObjectTypeId: "",
  limit: 10
};

export function isLinkedMapping(
  kind: EditableObjectSetMapping["kind"]
): kind is "linked_object" | "linked_object_set" | "linked_property" | "linked_properties" {
  return kind === "linked_object" || kind === "linked_object_set"
    || kind === "linked_property" || kind === "linked_properties";
}

export function linkSelectionValue(
  selection: Pick<EditableObjectSetMapping, "linkTypeId" | "direction" | "linkedObjectTypeId">
): string {
  return selection.linkTypeId
    ? [selection.linkTypeId, selection.direction, selection.linkedObjectTypeId].join("\u001f")
    : "";
}

export function linkedSelectionPatch(value: string): Partial<EditableObjectSetMapping> {
  const [linkTypeId = "", direction = "outgoing", linkedObjectTypeId = ""] = value.split("\u001f");
  return {
    linkTypeId,
    direction: direction === "incoming" ? "incoming" : "outgoing",
    linkedObjectTypeId,
    value: ""
  };
}

function boundedLinkedLimit(value: number): number {
  return Math.max(1, Math.min(50, Math.floor(value)));
}

export function objectSetSource(
  source: EditableObjectSetSource,
  definition: LogicFunctionDefinition | null,
  i18n: I18nApi
): NonNullable<LogicEvalSuiteUpdateRequest["objectSetCaseSources"]>[number] {
  const { id, objectTypeId, limit, filterJson, mappings } = source;
  if (!definition || !objectTypeId) throw new Error(i18n.t("agentStudio.evaluation.objectTypeRequired"));
  const inputMappings: Record<string, LogicEvalObjectSetCaseValueMapping> = {};
  for (const [inputId, mapping] of Object.entries(mappings)) {
    if (mapping.kind === "none") continue;
    if (mapping.kind === "object") {
      inputMappings[inputId] = { kind: "object" };
      continue;
    }
    if (mapping.kind === "property") {
      if (!mapping.value) throw new Error(i18n.t("agentStudio.evaluation.mappingPropertyRequired", { input: inputId }));
      inputMappings[inputId] = { kind: "property", propertyId: mapping.value };
      continue;
    }
    if (isLinkedMapping(mapping.kind)) {
      if (!mapping.linkTypeId || !mapping.linkedObjectTypeId) {
        throw new Error(i18n.t("agentStudio.evaluation.mappingLinkRequired", { input: inputId }));
      }
      const base = {
        linkTypeId: mapping.linkTypeId,
        direction: mapping.direction,
        linkedObjectTypeId: mapping.linkedObjectTypeId
      };
      if (mapping.kind === "linked_object") {
        inputMappings[inputId] = { kind: "linked_object", ...base };
        continue;
      }
      if (mapping.kind === "linked_object_set") {
        inputMappings[inputId] = {
          kind: "linked_object_set",
          ...base,
          limit: boundedLinkedLimit(mapping.limit)
        };
        continue;
      }
      if (!mapping.value) {
        throw new Error(i18n.t("agentStudio.evaluation.mappingLinkedPropertyRequired", { input: inputId }));
      }
      if (mapping.kind === "linked_property") {
        inputMappings[inputId] = { kind: "linked_property", ...base, propertyId: mapping.value };
        continue;
      }
      inputMappings[inputId] = {
        kind: "linked_properties",
        ...base,
        propertyId: mapping.value,
        limit: boundedLinkedLimit(mapping.limit)
      };
      continue;
    }
    try {
      inputMappings[inputId] = { kind: "static", value: JSON.parse(mapping.value) };
    } catch {
      throw new Error(i18n.t("agentStudio.evaluation.mappingStaticInvalid", { input: inputId }));
    }
  }
  const missing = definition.inputs.filter((parameter) => parameter.required && !Object.hasOwn(inputMappings, parameter.id));
  if (missing.length) throw new Error(i18n.t("agentStudio.evaluation.mappingRequired", {
    inputs: missing.map((parameter) => parameter.id).join(", ")
  }));
  const expectedMappings: Record<string, LogicEvalObjectSetCaseValueMapping> = {};
  for (const expected of source.expectedMappings) {
    const expectedId = expected.id.trim();
    if (!expectedId) throw new Error(i18n.t("agentStudio.evaluation.expectedMappingIdRequired"));
    if (Object.hasOwn(expectedMappings, expectedId)) {
      throw new Error(i18n.t("agentStudio.evaluation.expectedMappingIdDuplicate", { id: expectedId }));
    }
    if (expected.mapping.kind === "none") {
      throw new Error(i18n.t("agentStudio.evaluation.expectedMappingKindRequired", { id: expectedId }));
    }
    expectedMappings[expectedId] = objectSetValueMapping(expected.mapping, expectedId, i18n);
  }
  let filterExpression: unknown;
  if (filterJson.trim()) {
    try {
      filterExpression = JSON.parse(filterJson);
    } catch {
      throw new Error(i18n.t("agentStudio.evaluation.objectSetFilterInvalid"));
    }
  }
  return {
    id,
    kind: "object_set",
    objectTypeId,
    limit: Math.max(1, Math.min(50, Math.floor(limit))),
    inputMappings,
    ...(Object.keys(expectedMappings).length ? { expectedMappings } : {}),
    ...(filterExpression ? { filterExpression: filterExpression as never } : {})
  };
}

export function newEditableObjectSetSource(definition: LogicFunctionDefinition | null): EditableObjectSetSource {
  return {
    id: `object-set-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    objectTypeId: definition?.ontologyBinding.objectTypeIds[0] ?? "",
    limit: 10,
    filterJson: "",
    mappings: Object.fromEntries((definition?.inputs ?? []).map((parameter) => [
      parameter.id,
      { ...emptyObjectSetMapping }
    ])),
    expectedMappings: []
  };
}

function objectSetValueMapping(
  mapping: EditableObjectSetMapping,
  columnId: string,
  i18n: I18nApi
): LogicEvalObjectSetCaseValueMapping {
  if (mapping.kind === "object") return { kind: "object" };
  if (mapping.kind === "property") {
    if (!mapping.value) throw new Error(i18n.t("agentStudio.evaluation.mappingPropertyRequired", { input: columnId }));
    return { kind: "property", propertyId: mapping.value };
  }
  if (isLinkedMapping(mapping.kind)) {
    if (!mapping.linkTypeId || !mapping.linkedObjectTypeId) {
      throw new Error(i18n.t("agentStudio.evaluation.mappingLinkRequired", { input: columnId }));
    }
    const base = {
      linkTypeId: mapping.linkTypeId,
      direction: mapping.direction,
      linkedObjectTypeId: mapping.linkedObjectTypeId
    };
    if (mapping.kind === "linked_object") return { kind: "linked_object", ...base };
    if (mapping.kind === "linked_object_set") {
      return { kind: "linked_object_set", ...base, limit: boundedLinkedLimit(mapping.limit) };
    }
    if (!mapping.value) {
      throw new Error(i18n.t("agentStudio.evaluation.mappingLinkedPropertyRequired", { input: columnId }));
    }
    if (mapping.kind === "linked_property") {
      return { kind: "linked_property", ...base, propertyId: mapping.value };
    }
    return {
      kind: "linked_properties",
      ...base,
      propertyId: mapping.value,
      limit: boundedLinkedLimit(mapping.limit)
    };
  }
  if (mapping.kind === "static") {
    try {
      return { kind: "static", value: JSON.parse(mapping.value) };
    } catch {
      throw new Error(i18n.t("agentStudio.evaluation.mappingStaticInvalid", { input: columnId }));
    }
  }
  throw new Error(i18n.t("agentStudio.evaluation.expectedMappingKindRequired", { id: columnId }));
}

export function updateObjectSetSource(
  setSources: Dispatch<SetStateAction<EditableObjectSetSource[]>>,
  sourceId: string,
  patch: Partial<EditableObjectSetSource>
): void {
  setSources((current) => current.map((source) => source.id === sourceId ? { ...source, ...patch } : source));
}

export function updateObjectSetSourceMapping(
  setSources: Dispatch<SetStateAction<EditableObjectSetSource[]>>,
  sourceId: string,
  inputId: string,
  patch: Partial<EditableObjectSetMapping>
): void {
  setSources((current) => current.map((source) => source.id === sourceId ? {
    ...source,
    mappings: {
      ...source.mappings,
      [inputId]: { ...(source.mappings[inputId] ?? emptyObjectSetMapping), ...patch }
    }
  } : source));
}

export function updateObjectSetExpectedMapping(
  setSources: Dispatch<SetStateAction<EditableObjectSetSource[]>>,
  sourceId: string,
  index: number,
  patch: Partial<EditableExpectedMapping>
): void {
  setSources((current) => current.map((source) => source.id === sourceId ? {
    ...source,
    expectedMappings: source.expectedMappings.map((expected, candidateIndex) => candidateIndex === index
      ? { ...expected, ...patch }
      : expected)
  } : source));
}

export function customEvaluatorMetricIds(bindings: LogicEvalCustomEvaluatorBinding[]): Set<string> {
  return new Set(bindings.flatMap((binding) => Object.keys(binding.outputMappings)));
}

export function builtInEvaluatorMetricIds(bindings: LogicEvalBuiltInEvaluatorBinding[]): Set<string> {
  return new Set(bindings.flatMap((binding) => Object.keys(binding.outputMappings)));
}

export function builtInEvaluatorLabelKey(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"]
): "agentStudio.evaluation.exactMatch" | "agentStudio.evaluation.exactStringMatch"
  | "agentStudio.evaluation.exactBooleanMatch" | "agentStudio.evaluation.exactBooleanArrayMatch"
  | "agentStudio.evaluation.exactStringArrayMatch" | "agentStudio.evaluation.stringLength"
  | "agentStudio.evaluation.keywordChecker"
  | "agentStudio.evaluation.levenshteinDistance"
  | "agentStudio.evaluation.exactNumericMatch" | "agentStudio.evaluation.exactNumericArrayMatch"
  | "agentStudio.evaluation.exactObjectMatch"
  | "agentStudio.evaluation.regexMatch" | "agentStudio.evaluation.integerRange"
  | "agentStudio.evaluation.floatingPointRange" | "agentStudio.evaluation.temporalRange"
  | "agentStudio.evaluation.objectSetContains"
  | "agentStudio.evaluation.objectSetSizeRange" {
  if (evaluatorId === "exact_boolean_match") return "agentStudio.evaluation.exactBooleanMatch";
  if (evaluatorId === "exact_boolean_array_match") return "agentStudio.evaluation.exactBooleanArrayMatch";
  if (evaluatorId === "exact_string_match") return "agentStudio.evaluation.exactStringMatch";
  if (evaluatorId === "exact_string_array_match") return "agentStudio.evaluation.exactStringArrayMatch";
  if (evaluatorId === "regex_match") return "agentStudio.evaluation.regexMatch";
  if (evaluatorId === "levenshtein_distance") return "agentStudio.evaluation.levenshteinDistance";
  if (evaluatorId === "string_length") return "agentStudio.evaluation.stringLength";
  if (evaluatorId === "keyword_checker") return "agentStudio.evaluation.keywordChecker";
  if (evaluatorId === "exact_numeric_match") return "agentStudio.evaluation.exactNumericMatch";
  if (evaluatorId === "exact_numeric_array_match") return "agentStudio.evaluation.exactNumericArrayMatch";
  if (evaluatorId === "exact_object_match") return "agentStudio.evaluation.exactObjectMatch";
  if (evaluatorId === "integer_range") return "agentStudio.evaluation.integerRange";
  if (evaluatorId === "floating_point_range") return "agentStudio.evaluation.floatingPointRange";
  if (evaluatorId === "temporal_range") return "agentStudio.evaluation.temporalRange";
  if (evaluatorId === "object_set_contains") return "agentStudio.evaluation.objectSetContains";
  if (evaluatorId === "object_set_size_range") return "agentStudio.evaluation.objectSetSizeRange";
  return "agentStudio.evaluation.exactMatch";
}

export function builtInEvaluatorAllowedActualTypes(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"]
): readonly string[] | null {
  if (evaluatorId === "object_set_contains") return ["object"];
  if (evaluatorId === "exact_object_match") return ["object"];
  if (evaluatorId === "object_set_size_range") return ["object_set"];
  if (evaluatorId === "exact_string_match" || evaluatorId === "regex_match") return ["string"];
  if (evaluatorId === "exact_boolean_match") return ["boolean"];
  if (evaluatorId === "exact_boolean_array_match"
    || evaluatorId === "exact_string_array_match"
    || evaluatorId === "exact_numeric_array_match") return ["array", "list"];
  if (evaluatorId === "string_length") return ["string"];
  if (evaluatorId === "keyword_checker") return ["string"];
  if (evaluatorId === "levenshtein_distance") return ["string"];
  if (evaluatorId === "exact_numeric_match") return ["number", "double", "float", "integer", "long", "short"];
  if (evaluatorId === "integer_range") return ["integer", "long", "short"];
  if (evaluatorId === "floating_point_range") return ["number", "double", "float", "integer", "long", "short"];
  if (evaluatorId === "temporal_range") return ["date", "timestamp"];
  return null;
}

export function builtInEvaluatorActualParameterSupported(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"],
  parameter: LogicFunctionDefinition["inputs"][number]
): boolean {
  const allowedTypes = builtInEvaluatorAllowedActualTypes(evaluatorId);
  if (allowedTypes && !allowedTypes.includes(parameter.type)) return false;
  if (evaluatorId === "exact_boolean_array_match") return parameter.elementType === "boolean";
  if (evaluatorId === "exact_string_array_match") return parameter.elementType === "string";
  if (evaluatorId === "exact_numeric_array_match") {
    return ["number", "double", "float", "integer", "long", "short"].includes(parameter.elementType ?? "");
  }
  return true;
}

export function builtInEvaluatorDefaultStaticExpected(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"],
  actualType?: string
): string {
  if (evaluatorId === "object_set_size_range") return '{"min":1}';
  if (evaluatorId === "integer_range" || evaluatorId === "floating_point_range" || evaluatorId === "string_length") {
    return '{"min":0}';
  }
  if (evaluatorId === "temporal_range") {
    return actualType === "timestamp"
      ? '{"min":"2026-01-01T00:00:00.000Z"}'
      : '{"min":"2026-01-01"}';
  }
  if (evaluatorId === "regex_match") return '"^$"';
  if (evaluatorId === "exact_string_match") return '""';
  if (evaluatorId === "exact_boolean_match") return "false";
  if (evaluatorId === "exact_numeric_match") return "0";
  if (evaluatorId === "exact_object_match") return '{"objectTypeId":"ObjectType","objectId":"object-id"}';
  if (evaluatorId === "exact_boolean_array_match"
    || evaluatorId === "exact_string_array_match"
    || evaluatorId === "exact_numeric_array_match") return "[]";
  if (evaluatorId === "keyword_checker") return '["keyword"]';
  return "null";
}

export function defaultBuiltInEvaluatorBinding(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"],
  definition: LogicFunctionDefinition,
  usedMetricIds: ReadonlySet<string>,
  i18n: I18nApi,
  preferredObjectSetExpectedPath?: string
): LogicEvalBuiltInEvaluatorBinding {
  const allowedActualTypes = builtInEvaluatorAllowedActualTypes(evaluatorId);
  const output = allowedActualTypes
    ? definition.outputs.find((candidate) => builtInEvaluatorActualParameterSupported(evaluatorId, candidate))
    : definition.outputs[0];
  const input = allowedActualTypes
    ? definition.inputs.find((candidate) => builtInEvaluatorActualParameterSupported(evaluatorId, candidate))
    : definition.inputs[0];
  const actual = output
    ? { kind: "tested_output" as const, path: output.id }
    : input
      ? { kind: "tested_input" as const, path: input.id }
      : null;
  if (!actual) throw new Error(i18n.t("agentStudio.evaluation.builtInEvaluatorValueRequired"));
  const baseMetricId = `${evaluatorId}_${actual.path.replace(/[^a-zA-Z0-9._-]+/g, "_")}`;
  let metricId = baseMetricId;
  let suffix = 2;
  while (usedMetricIds.has(metricId)) metricId = `${baseMetricId}_${suffix++}`;
  return {
    id: `${evaluatorId.replaceAll("_", "-")}-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    evaluatorId,
    outputMappings: { [metricId]: { outputId: "value" } },
    actual,
    ...(evaluatorId === "exact_string_match" || evaluatorId === "exact_string_array_match" ? {
      options: {
        ignoreCase: false,
        trimWhitespace: false,
        ...(evaluatorId === "exact_string_array_match" ? { orderIndependent: false } : {})
      }
    } : evaluatorId === "exact_boolean_array_match" || evaluatorId === "exact_numeric_array_match" ? {
      options: { orderIndependent: false }
    } : {}),
    expected: evaluatorId === "object_set_size_range"
      || evaluatorId === "integer_range"
      || evaluatorId === "floating_point_range"
      || evaluatorId === "temporal_range"
      || evaluatorId === "string_length"
      || evaluatorId === "keyword_checker"
      ? { kind: "static", value: builtInEvaluatorDefaultStaticExpected(evaluatorId, output?.type ?? input?.type) }
      : {
          kind: "expected",
          path: evaluatorId === "object_set_contains"
            ? preferredObjectSetExpectedPath || "targetObjectSet"
            : actual.path
        }
  };
}

export function normalizedBuiltInEvaluators(
  bindings: LogicEvalBuiltInEvaluatorBinding[],
  i18n: I18nApi
): LogicEvalBuiltInEvaluatorBinding[] {
  return bindings.map((binding) => {
    if (binding.expected.kind !== "static" || typeof binding.expected.value !== "string") return binding;
    try {
      return { ...binding, expected: { kind: "static" as const, value: JSON.parse(binding.expected.value) } };
    } catch {
      const metric = Object.keys(binding.outputMappings)[0] ?? binding.id;
      throw new Error(i18n.t("agentStudio.evaluation.builtInEvaluatorStaticInvalid", { metric }));
    }
  });
}

export function editableBuiltInEvaluators(
  bindings: LogicEvalBuiltInEvaluatorBinding[]
): LogicEvalBuiltInEvaluatorBinding[] {
  return bindings.map((binding) => binding.expected.kind === "static"
    ? {
        ...structuredClone(binding),
        expected: { kind: "static" as const, value: JSON.stringify(binding.expected.value) }
      }
    : structuredClone(binding));
}

export function builtInExpectedMappingValue(
  mapping: LogicEvalBuiltInEvaluatorBinding["expected"]
): string {
  if (mapping.kind === "expected") return mapping.path;
  return typeof mapping.value === "string" ? mapping.value : JSON.stringify(mapping.value);
}

export function defaultCustomEvaluatorBinding(definition: LogicFunctionDefinition): LogicEvalCustomEvaluatorBinding {
  return {
    id: `custom-${definition.id.replace(/[^a-zA-Z0-9._-]+/g, "-")}`,
    functionId: definition.id,
    inputMappings: Object.fromEntries(definition.inputs.map((input) => [
      input.id,
      { kind: "tested_input" as const, path: input.id }
    ])),
    outputMappings: Object.fromEntries(definition.outputs.filter((output) => (
      output.type === "boolean" || numericOutputType(output.type)
    )).map((output) => [
      `custom:${definition.id}:${output.id}`,
      { outputId: output.id }
    ]))
  };
}

export function numericOutputType(type: string | undefined): boolean {
  return Boolean(type && ["number", "double", "float", "integer", "long", "short"].includes(type));
}

export function updateCustomEvaluatorInput(
  setBindings: Dispatch<SetStateAction<LogicEvalCustomEvaluatorBinding[]>>,
  bindingId: string,
  inputId: string,
  mapping: LogicEvalCustomEvaluatorBinding["inputMappings"][string]
): void {
  setBindings((current) => current.map((binding) => binding.id === bindingId
    ? { ...binding, inputMappings: { ...binding.inputMappings, [inputId]: mapping } }
    : binding));
}

export function customEvaluatorMappingValue(
  mapping: LogicEvalCustomEvaluatorBinding["inputMappings"][string]
): string {
  if (mapping.kind !== "static") return mapping.path;
  return typeof mapping.value === "string" ? mapping.value : JSON.stringify(mapping.value);
}

export function normalizedCustomEvaluators(
  bindings: LogicEvalCustomEvaluatorBinding[],
  i18n: I18nApi
): LogicEvalCustomEvaluatorBinding[] {
  return bindings.map((binding) => ({
    ...binding,
    inputMappings: Object.fromEntries(Object.entries(binding.inputMappings).map(([inputId, mapping]) => {
      if (mapping.kind !== "static" || typeof mapping.value !== "string") return [inputId, mapping];
      try {
        return [inputId, { kind: "static" as const, value: JSON.parse(mapping.value) }];
      } catch {
        throw new Error(i18n.t("agentStudio.evaluation.customEvaluatorStaticInvalid", { input: inputId }));
      }
    }))
  }));
}

export function updateCase(
  setCases: Dispatch<SetStateAction<EditableCase[]>>,
  id: string,
  patch: Partial<EditableCase>
) {
  setCases((current) => current.map((testCase) => testCase.id === id ? { ...testCase, ...patch } : testCase));
}
