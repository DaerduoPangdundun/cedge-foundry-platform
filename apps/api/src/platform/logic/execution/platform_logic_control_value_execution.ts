import { normalizePlatformCollectionValue } from "#shared";
import type { LogicBlockDefinition, LogicBlockRunRecord, LogicFunctionDefinition, LogicFunctionRunRequest, LogicRunProblem } from "#shared/logic";
import { previewBlockInput, resolveBlockInputBindingValue, resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import { evaluateCondition } from "../models/platform_logic_condition_model.js";
import { isRecord } from "../models/platform_logic_errors.js";

type LogicBlockRunBase = Pick<LogicBlockRunRecord, "blockId" | "kind" | "label" | "startedAt" | "inputPreview" | "outputKey">;
type LogicBlockRunWithoutTiming = Omit<LogicBlockRunRecord, "completedAt" | "durationMs">;

export function executeArrayToListBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): LogicBlockRunWithoutTiming {
  const sourceRef = arrayToListSourceRef(block);
  const source = resolveBlockInputBindingValue(sourceRef, request, executionContext);
  if (!Array.isArray(source)) {
    return failedBlock(
      base,
      block,
      "logic_array_to_list_input_type_mismatch",
      `Array to List source ${sourceRef} must resolve to an array.`,
      { sourceRef }
    );
  }
  const output = definition.outputs.find((candidate) => candidate.id === block.outputKey);
  if (!output || output.type !== "list") {
    return failedBlock(
      base,
      block,
      "logic_array_to_list_output_must_be_list",
      `Array to List must target a list output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type }
    );
  }
  const normalized = normalizePlatformCollectionValue("list", source, output);
  if (!normalized.ok) {
    return failedBlock(
      base,
      block,
      normalized.problems[0]?.code ?? "logic_array_to_list_output_invalid",
      normalized.problems[0]?.message ?? "Array to List output is invalid.",
      { problems: normalized.problems }
    );
  }
  return {
    ...base,
    status: "completed",
    summary: "Array-to-List block converted the source value into a loop-ready list.",
    inputPreview: { sourceRef, itemCount: source.length },
    outputPreview: normalized.value
  };
}

export function executeCreateArrayBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): LogicBlockRunWithoutTiming {
  const values = (block.inputRefs ?? [])
    .map((inputRef) => inputRef.trim())
    .filter(Boolean)
    .map((inputRef) => resolveBlockInputBindingValue(inputRef, request, executionContext));
  const output = definition.outputs.find((candidate) => candidate.id === block.outputKey);
  if (!output || output.type !== "array") {
    return failedBlock(
      base,
      block,
      "logic_create_array_output_must_be_array",
      `Create Array must target an array output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type }
    );
  }
  const normalized = normalizePlatformCollectionValue("array", values, output);
  if (!normalized.ok) {
    return failedBlock(
      base,
      block,
      normalized.problems[0]?.code ?? "logic_create_array_output_invalid",
      normalized.problems[0]?.message ?? "Create Array output is invalid.",
      { problems: normalized.problems }
    );
  }
  return {
    ...base,
    status: "completed",
    summary: "Create Array block assembled the selected expressions into an array.",
    inputPreview: { inputRefs: block.inputRefs ?? [], itemCount: values.length },
    outputPreview: normalized.value
  };
}

function arrayToListSourceRef(block: LogicBlockDefinition): string {
  return block.condition?.trim() || block.inputRefs?.[0] || "items";
}

export function createLoopOutput(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  const input = previewBlockInput(block, request, executionContext);
  const items = loopItems(block, input, request, executionContext);
  const elementVariable = loopElementVariable(block);
  const indexVariable = loopIndexVariable(block);
  return {
    collectionRef: loopCollectionRef(block),
    elementVariable,
    indexVariable,
    inputKind: block.loop?.inputKind ?? "list",
    arrayToListApplied: block.loop?.inputKind === "array",
    itemCount: items.length,
    items,
    iterations: items.map((element, index) => ({
      [elementVariable]: element,
      [indexVariable]: index,
      transformedValue: transformLoopElement(element, index)
    }))
  };
}

function loopCollectionRef(block: LogicBlockDefinition): string {
  return block.loop?.collectionRef?.trim() || block.condition?.trim() || block.inputRefs?.[0] || "items";
}

export function loopElementVariable(block: LogicBlockDefinition): string {
  return normalizedLoopVariable(block.loop?.elementVariable, "element");
}

export function loopIndexVariable(block: LogicBlockDefinition): string {
  return normalizedLoopVariable(block.loop?.indexVariable, "index");
}

function normalizedLoopVariable(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().replace(/[^A-Za-z0-9_$]/g, "");
  return normalized || fallback;
}

export function lastChildOutput(childRuns: LogicBlockRunRecord[]): unknown {
  for (let index = childRuns.length - 1; index >= 0; index -= 1) {
    if (childRuns[index]?.outputPreview !== undefined) return childRuns[index]?.outputPreview;
  }
  return undefined;
}

function loopItems(
  block: LogicBlockDefinition,
  input: unknown,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown[] {
  const configuredCollectionRef = loopCollectionRef(block);
  if (configuredCollectionRef) {
    const configured = resolveBlockInputBindingValue(configuredCollectionRef, request, executionContext);
    if (Array.isArray(configured)) return configured;
    if (isRecord(configured) && Array.isArray(configured.items)) return configured.items;
  }
  if (Array.isArray(input)) return input;
  if (isRecord(input)) {
    if (Array.isArray(input.items)) return input.items;
    const arrayInput = Object.values(input).find(Array.isArray);
    if (Array.isArray(arrayInput)) return arrayInput;
  }
  return [];
}

function transformLoopElement(element: unknown, index: number): unknown {
  if (isRecord(element)) {
    return {
      ...element,
      loopIndex: index,
      transformed: true
    };
  }
  return {
    value: element,
    loopIndex: index,
    transformed: true
  };
}

export function executeConditionBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  executionContext: Record<string, unknown>
): LogicBlockRunWithoutTiming {
  const evaluation = evaluateCondition(block.condition, executionContext);
  if (!evaluation.supported) {
    const problem = {
      id: `${block.id}.condition-unsupported`,
      severity: "error",
      code: "condition_not_supported",
      message: `Condition expression is not supported by the Logic runtime: ${block.condition ?? ""}`,
      blockId: block.id,
      details: evaluation
    } satisfies LogicRunProblem;
    return {
      ...base,
      status: "blocked",
      summary: problem.message,
      outputPreview: evaluation,
      diagnostics: [problem]
    };
  }
  if (!evaluation.passed) {
    const problem = {
      id: `${block.id}.condition-false`,
      severity: "warning",
      code: "condition_not_met",
      message: `Condition evaluated to false: ${block.condition ?? "true"}`,
      blockId: block.id,
      details: evaluation
    } satisfies LogicRunProblem;
    return {
      ...base,
      status: "completed",
      summary: problem.message,
      outputPreview: evaluation,
      diagnostics: [problem]
    };
  }
  return {
    ...base,
    status: "completed",
    summary: `Condition evaluated: ${block.condition ?? "true"}.`,
    outputPreview: evaluation
  };
}


function failedBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicBlockRunWithoutTiming {
  const problem = {
    id: block.id + "." + code,
    severity: "error",
    code,
    message,
    audience: "operator",
    blockId: block.id,
    details
  } satisfies LogicRunProblem;
  return { ...base, status: "failed", summary: message, outputPreview: details ?? null, diagnostics: [problem] };
}
