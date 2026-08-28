import type {
  LogicBlockDefinition,
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "../../shared/types";
import {
  draftLogicFunctionDefinition,
  FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID,
  FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
} from "./AipLogicModel";
import type { LogicBuilderStage } from "./AipLogicModel";
import { normalizeConditionActionBranchPlacements } from "./builder/action-block-model";
import type { LogicBuilderAddBlockKind } from "./builder/canvas/control-flow/control-flow-shared";
import type { LogicInputPatch } from "./builder/canvas/shared/InputInterfaceCard";

const RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID = "runtime-default-embedding";

export function createDraftDefinition(fileName: string): LogicFunctionDefinition {
  return {
    ...draftLogicFunctionDefinition,
    id: toLogicDraftId(fileName),
    title: fileName,
    inputs: [],
    ontologyBinding: { ...draftLogicFunctionDefinition.ontologyBinding },
    tags: ["aip-logic"],
    updatedAt: new Date().toISOString()
  };
}

export function addStageBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  stage: LogicBuilderStage,
  model: string
): LogicFunctionDefinition {
  if (stage === "semanticSearch") return addSemanticSearchBlockToDraftDefinition(definition);
  if (stage === "useLlm") return addUseLlmBlockToDraftDefinition(definition, model);
  return definition;
}

function addSemanticSearchBlockToDraftDefinition(
  definition: LogicFunctionDefinition
): LogicFunctionDefinition {
  if (definition.blocks.some((block) => block.id === "semantic-search")) return definition;
  const outputExists = definition.outputs.some((output) => output.id === "semanticSearch");
  return {
    ...definition,
    outputs: outputExists ? definition.outputs : [
      ...definition.outputs,
      {
        id: "semanticSearch",
        label: "logic.semanticSearch",
        type: "object_set",
        required: true,
        description: "logic.semanticSearchDescription"
      }
    ],
    blocks: [
      ...definition.blocks,
      {
        id: "semantic-search",
        kind: "execute_function",
        label: "logic.semanticSearch",
        outputKey: "semanticSearch"
      }
    ],
    tags: definition.tags.includes("aip-logic") ? definition.tags : [...definition.tags, "aip-logic"],
    updatedAt: new Date().toISOString()
  };
}

function addUseLlmBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  model: string
): LogicFunctionDefinition {
  if (definition.blocks.some((block) => block.id === "use-llm")) return definition;
  const hasSemanticSearch = definition.blocks.some((block) => block.id === "semantic-search");
  const hasFormattedContextBlock = definition.blocks.some(
    (block) => block.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID
  );
  const hasFormattedContextOutput = definition.outputs.some(
    (output) => output.id === FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
  );
  const hasLlmOutput = definition.outputs.some((output) => output.id === "llmAnswer");
  return {
    ...definition,
    outputs: [
      ...definition.outputs,
      ...(hasSemanticSearch && !hasFormattedContextOutput ? [formattedHandbookContextOutput()] : []),
      ...(hasLlmOutput ? [] : [{
        id: "llmAnswer",
        label: "logic.useLlm",
        type: "object" as const,
        required: true,
        description: "logic.useLlmDescription"
      }])
    ],
    blocks: [
      ...definition.blocks,
      ...(hasSemanticSearch && !hasFormattedContextBlock ? [formattedHandbookContextBlock()] : []),
      {
        id: "use-llm",
        kind: "use_llm",
        label: "logic.useLlm",
        inputRefs: definition.inputs.map((input) => input.id),
        model,
        outputKey: "llmAnswer"
      }
    ],
    actionBindings: definition.actionBindings,
    tags: definition.tags.includes("aip-logic") ? definition.tags : [...definition.tags, "aip-logic"],
    updatedAt: new Date().toISOString()
  };
}

function formattedHandbookContextOutput(): LogicParameterDefinition {
  return {
    id: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID,
    label: "logic.findRelevantPartsFormatted",
    type: "string",
    required: true,
    description: "logic.formattedHandbookContextDescription"
  };
}

function formattedHandbookContextBlock(): LogicBlockDefinition {
  return {
    id: FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID,
    kind: "create_variable",
    label: "logic.findRelevantPartsFormatted",
    inputRefs: ["semanticSearch"],
    outputKey: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID,
    textProjection: {
      sourceRef: "semanticSearch",
      definition: {
        id: "semantic-search-context",
        itemSourcePaths: ["matches", "resultPreview.matches"],
        itemTextPaths: ["text", "snippet", "extractedText", "properties.Description", "properties.Name"],
        headers: [{ label: "Query", valuePath: "queryText" }],
        maxItems: 10
      }
    }
  };
}

export function ensureDraftDefinitionForStage(
  stage: LogicBuilderStage,
  current: LogicFunctionDefinition | null
): LogicFunctionDefinition {
  void stage;
  return current ?? draftLogicFunctionDefinition;
}

export function normalizeLogicDraftRecord(draft: LogicDraftRecord): LogicDraftRecord {
  const definition = normalizeConditionActionBranchPlacements(draft.definition);
  return definition === draft.definition ? draft : {
    ...draft,
    title: definition.title,
    definition
  };
}

export function addInputToDraftDefinition(
  definition: LogicFunctionDefinition,
  label: string
): LogicFunctionDefinition {
  const index = definition.inputs.length;
  const input: LogicParameterDefinition = {
    id: uniqueParameterId(label, definition.inputs, index),
    label,
    type: "string",
    required: true
  };
  return {
    ...definition,
    inputs: [...definition.inputs, input],
    updatedAt: new Date().toISOString()
  };
}

export function addBuilderBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  kind: LogicBuilderAddBlockKind,
  selectedFunction?: LogicFunctionDefinition
): LogicFunctionDefinition {
  if (kind === "execute_function") {
    return selectedFunction
      ? addNestedFunctionBlockToDraftDefinition(definition, selectedFunction)
      : addTextEmbeddingBlockToDraftDefinition(definition);
  }
  return addControlFlowBlockToDraftDefinition(definition, kind);
}

function addControlFlowBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  kind: Extract<
    LogicBlockDefinition["kind"],
    "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects"
  >
): LogicFunctionDefinition {
  const index = definition.blocks.filter((block) => block.kind === kind).length + 1;
  const blockId = uniqueBlockId(kind, definition.blocks, index);
  const outputId = uniqueOutputId(controlFlowOutputBaseId(kind), definition.outputs);
  const sourceInput = kind === "array_to_list"
    ? definition.inputs.find((input) => input.type === "array")
    : kind === "loop"
      ? definition.inputs.find((input) => input.type === "list")
      : definition.inputs[0];
  const sourceRef = sourceInput?.id ?? "";
  const block: LogicBlockDefinition = {
    id: blockId,
    kind,
    label: controlFlowLabelKey(kind),
    condition: kind === "condition" ? "true" : sourceRef,
    calculationSource: kind === "create_variable" ? (sourceRef || "0") : undefined,
    objectQuery: kind === "query_objects" ? {
      objectTypeId: definition.ontologyBinding.objectTypeIds[0] ?? "",
      limit: 100,
      scanLimit: 1_000,
      resultMode: "records"
    } : undefined,
    inputRefs: kind === "array_to_list"
      ? (sourceRef ? [sourceRef] : undefined)
      : inputRefsForNewControlFlowBlock(kind, definition.inputs.map((input) => input.id)),
    loop: kind === "loop" ? {
      collectionRef: sourceRef,
      elementVariable: "element",
      indexVariable: "index",
      inputKind: "list"
    } : undefined,
    outputKey: outputId
  };
  const output: LogicParameterDefinition = {
    id: outputId,
    label: controlFlowLabelKey(kind),
    type: kind === "condition"
      ? "string"
      : kind === "create_variable"
        ? "number"
        : kind === "query_objects"
          ? "object_set"
          : kind === "array_to_list"
            ? "list"
            : kind === "create_array"
              ? "array"
              : "object",
    elementType: kind === "array_to_list" ? sourceInput?.elementType : undefined,
    required: true
  };
  return {
    ...definition,
    blocks: [...definition.blocks, block],
    outputs: [...definition.outputs, output],
    updatedAt: new Date().toISOString()
  };
}

function addTextEmbeddingBlockToDraftDefinition(
  definition: LogicFunctionDefinition
): LogicFunctionDefinition {
  const index = definition.blocks.filter(
    (block) => block.kind === "execute_function"
      && block.functionId === RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID
  ).length + 1;
  const blockId = uniqueBlockId(RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID, definition.blocks, index);
  const outputId = uniqueOutputId("embedding", definition.outputs);
  const block: LogicBlockDefinition = {
    id: blockId,
    kind: "execute_function",
    label: "logic.embedding",
    functionId: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
    outputKey: outputId
  };
  const output: LogicParameterDefinition = {
    id: outputId,
    label: "logic.embedding",
    type: "object",
    required: true
  };
  return {
    ...definition,
    blocks: [...definition.blocks, block],
    outputs: [...definition.outputs, output],
    updatedAt: new Date().toISOString()
  };
}

function addNestedFunctionBlockToDraftDefinition(
  definition: LogicFunctionDefinition,
  selectedFunction: LogicFunctionDefinition
): LogicFunctionDefinition {
  const functionBase = `execute-${selectedFunction.id}`.replace(/[^a-zA-Z0-9-]+/g, "-");
  const index = definition.blocks.filter(
    (block) => block.kind === "execute_function" && block.functionId === selectedFunction.id
  ).length + 1;
  const blockId = uniqueBlockId(functionBase, definition.blocks, index);
  const outputId = uniqueOutputId(
    parameterIdFromLabel(selectedFunction.outputs[0]?.id ?? `${selectedFunction.id}Result`) || "functionResult",
    definition.outputs
  );
  const output = nestedFunctionOutput(selectedFunction, outputId);
  const inputRefs = selectedFunction.inputs
    .map((input) => definition.inputs.some((candidate) => candidate.id === input.id) ? input.id : "")
    .filter(Boolean);
  const inputBindings = Object.fromEntries(
    selectedFunction.inputs
      .filter((input) => definition.inputs.some((candidate) => candidate.id === input.id))
      .map((input) => [input.id, input.id])
  );
  const block: LogicBlockDefinition = {
    id: blockId,
    kind: "execute_function",
    label: selectedFunction.title,
    functionId: selectedFunction.id,
    inputRefs: inputRefs.length ? inputRefs : undefined,
    inputBindings: Object.keys(inputBindings).length ? inputBindings : undefined,
    outputKey: outputId
  };
  return {
    ...definition,
    blocks: [...definition.blocks, block],
    outputs: [...definition.outputs, output],
    updatedAt: new Date().toISOString()
  };
}

function nestedFunctionOutput(
  selectedFunction: LogicFunctionDefinition,
  outputId: string
): LogicParameterDefinition {
  const [singleOutput] = selectedFunction.outputs;
  if (singleOutput) return { ...singleOutput, id: outputId, required: true };
  return {
    id: outputId,
    label: selectedFunction.title,
    type: "object",
    required: true,
    structFields: selectedFunction.outputs.map((output) => ({
      id: output.id,
      name: output.id,
      type: output.type,
      required: output.required,
      elementType: output.elementType
    }))
  };
}

function controlFlowLabelKey(
  kind: Extract<
    LogicBlockDefinition["kind"],
    "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects"
  >
): string {
  if (kind === "condition") return "logic.conditional";
  if (kind === "array_to_list") return "logic.arrayToList";
  if (kind === "create_array") return "logic.createArray";
  if (kind === "create_variable") return "logic.createVariable";
  if (kind === "query_objects") return "logic.queryObjects";
  return "logic.loop";
}

function controlFlowOutputBaseId(
  kind: Extract<
    LogicBlockDefinition["kind"],
    "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects"
  >
): string {
  if (kind === "condition") return "conditionResult";
  if (kind === "array_to_list") return "arrayListResult";
  if (kind === "create_array") return "arrayResult";
  if (kind === "create_variable") return "variableResult";
  if (kind === "query_objects") return "queriedObjects";
  return "loopResult";
}

function inputRefsForNewControlFlowBlock(
  kind: Extract<
    LogicBlockDefinition["kind"],
    "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects"
  >,
  inputIds: string[]
): string[] | undefined {
  if (kind === "array_to_list") return inputIds[0] ? [inputIds[0]] : undefined;
  if (kind === "create_array") return inputIds.slice(0, 2);
  return undefined;
}

export function removeInputFromDraftDefinition(
  definition: LogicFunctionDefinition,
  index: number
): LogicFunctionDefinition {
  if (!definition.inputs[index]) return definition;
  return {
    ...definition,
    inputs: definition.inputs.filter((_, inputIndex) => inputIndex !== index),
    updatedAt: new Date().toISOString()
  };
}

export function reorderInputInDraftDefinition(
  definition: LogicFunctionDefinition,
  fromIndex: number,
  toIndex: number
): LogicFunctionDefinition {
  if (fromIndex === toIndex || !definition.inputs[fromIndex] || !definition.inputs[toIndex]) return definition;
  const inputs = [...definition.inputs];
  const [movedInput] = inputs.splice(fromIndex, 1);
  inputs.splice(toIndex, 0, movedInput);
  return {
    ...definition,
    inputs,
    updatedAt: new Date().toISOString()
  };
}

export function updateBlockLabelInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  label: string
): LogicFunctionDefinition {
  const blocks = definition.blocks.map((block) =>
    block.id === blockId ? { ...block, label } : block
  );
  if (blocks.every((block, index) => block === definition.blocks[index])) return definition;
  return {
    ...definition,
    blocks,
    updatedAt: new Date().toISOString()
  };
}

export function updateBlockConditionInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  condition: string
): LogicFunctionDefinition {
  const blocks = definition.blocks.map((block) => {
    if (block.id !== blockId) return block;
    return block.kind === "create_variable"
      ? { ...block, calculationSource: condition }
      : { ...block, condition };
  });
  if (blocks.every((block, index) => block === definition.blocks[index])) return definition;
  return {
    ...definition,
    blocks,
    updatedAt: new Date().toISOString()
  };
}

export function updateBlockConfigurationInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  blockPatch: Partial<LogicBlockDefinition>,
  outputPatch?: Partial<LogicParameterDefinition>
): LogicFunctionDefinition {
  const block = definition.blocks.find((candidate) => candidate.id === blockId);
  if (!block) return definition;
  const blocks = definition.blocks.map((candidate) =>
    candidate.id === blockId
      ? { ...candidate, ...blockPatch, id: candidate.id, kind: candidate.kind }
      : candidate
  );
  const outputs = outputPatch && block.outputKey
    ? definition.outputs.map((output) =>
        output.id === block.outputKey ? { ...output, ...outputPatch, id: output.id } : output)
    : definition.outputs;
  return {
    ...definition,
    blocks,
    outputs,
    updatedAt: new Date().toISOString()
  };
}

export function updateBlockInputRefsInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  inputRefs: string[]
): LogicFunctionDefinition {
  const normalizedRefs = inputRefs.map((ref) => ref.trim()).filter(Boolean);
  const blocks = definition.blocks.map((block) =>
    block.id === blockId ? { ...block, inputRefs: normalizedRefs } : block
  );
  if (blocks.every((block, index) => block === definition.blocks[index])) return definition;
  return {
    ...definition,
    blocks,
    updatedAt: new Date().toISOString()
  };
}

export function updateBlockLoopConfigurationInDraftDefinition(
  definition: LogicFunctionDefinition,
  blockId: string,
  patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>
): LogicFunctionDefinition {
  const blocks = definition.blocks.map((block) => {
    if (block.id !== blockId || block.kind !== "loop") return block;
    const loop = {
      ...(block.loop ?? {}),
      ...patch
    };
    if (patch.collectionRef !== undefined) loop.collectionRef = patch.collectionRef.trim();
    if (patch.elementVariable !== undefined) {
      loop.elementVariable = normalizeLoopVariableName(patch.elementVariable, "element");
    }
    if (patch.indexVariable !== undefined) {
      loop.indexVariable = normalizeLoopVariableName(patch.indexVariable, "index");
    }
    return { ...block, loop };
  });
  if (blocks.every((block, index) => block === definition.blocks[index])) return definition;
  return {
    ...definition,
    blocks,
    updatedAt: new Date().toISOString()
  };
}

function normalizeLoopVariableName(value: string, defaultName: string): string {
  const normalized = value.trim().replace(/[^A-Za-z0-9_$]/g, "");
  return normalized || defaultName;
}

export function updateInputInDraftDefinition(
  definition: LogicFunctionDefinition,
  index: number,
  patch: LogicInputPatch
): LogicFunctionDefinition {
  if (!definition.inputs[index]) return definition;
  const inputs = definition.inputs.map((input, inputIndex) => {
    if (inputIndex !== index) return input;
    const nextLabel = patch.label ?? input.label;
    return {
      ...input,
      ...patch,
      id: patch.id ? uniqueParameterId(String(patch.id), definition.inputs, index) : input.id,
      label: nextLabel,
      type: patch.type ?? input.type,
      required: patch.required ?? input.required
    };
  });
  return {
    ...definition,
    inputs,
    updatedAt: new Date().toISOString()
  };
}

function uniqueParameterId(
  raw: string,
  inputs: readonly LogicParameterDefinition[],
  currentIndex: number
): string {
  const base = parameterIdFromLabel(raw) || `input${currentIndex + 1}`;
  let candidate = base;
  let suffix = 2;
  while (inputs.some((input, index) => index !== currentIndex && input.id === candidate)) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function uniqueBlockId(
  kind: string,
  blocks: readonly LogicBlockDefinition[],
  index: number
): string {
  const base = kind.replace(/_/g, "-");
  const candidate = index > 1 ? `${base}-${index}` : base;
  if (!blocks.some((block) => block.id === candidate)) return candidate;
  let suffix = index + 1;
  while (blocks.some((block) => block.id === `${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function uniqueOutputId(
  base: string,
  outputs: readonly LogicParameterDefinition[]
): string {
  if (!outputs.some((output) => output.id === base)) return base;
  let suffix = 2;
  while (outputs.some((output) => output.id === `${base}${suffix}`)) suffix += 1;
  return `${base}${suffix}`;
}

function parameterIdFromLabel(raw: string): string {
  const words = raw.trim().match(/[A-Za-z0-9]+/g) ?? [];
  return words.map((word, index) => {
    const normalized = word.toLowerCase();
    return index === 0
      ? normalized
      : `${normalized.slice(0, 1).toUpperCase()}${normalized.slice(1)}`;
  }).join("");
}

function toLogicDraftId(fileName: string): string {
  const slug = fileName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `logic.draft.${slug || "new"}`;
}
