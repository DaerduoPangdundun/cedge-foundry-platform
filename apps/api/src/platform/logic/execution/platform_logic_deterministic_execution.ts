import {
  evaluateCalculation,
  evaluateCalculationAggregation,
  evaluateCalculationBatch,
  evaluateCalculationCollection,
  evaluateCalculationJoin,
  evaluateCalculationTable,
  evaluateCalculationTextProjection,
  evaluateObjectSetOperation,
  isPlatformCollectionValueType,
  isPlatformNumericValueType,
  matchesPlatformNumericValueType,
  normalizeCalculationTemporal,
  normalizePlatformCollectionValue,
  tryParseCalculationExpression
} from "#shared";
import type {
  LogicBlockDefinition,
  LogicBlockRunRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicRunProblem
} from "#shared/logic";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import { isRecord } from "../models/platform_logic_errors.js";

const LOGIC_LITERAL_BINDING_PREFIX = "literal:";

type LogicBlockRunBase = Pick<
  LogicBlockRunRecord,
  "blockId" | "kind" | "label" | "startedAt" | "inputPreview" | "outputKey"
>;

export type DeterministicLogicBlockRun = Omit<
  LogicBlockRunRecord,
  "completedAt" | "durationMs"
>;

/**
 * Executes only configuration-defined, deterministic Create variable modes.
 * Returning undefined means the block is not a deterministic calculation block.
 */
export function executeDeterministicVariableBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun | undefined {
  if (block.batchCalculation) {
    return executeBatch(base, block, definition, request, executionContext);
  }
  if (block.calculation || block.calculationSource !== undefined) {
    return executeScalar(base, block, definition, request, executionContext);
  }
  if (block.aggregation) {
    return executeAggregation(base, block, definition, request, executionContext);
  }
  if (block.table) {
    return executeTable(base, block, definition, request, executionContext);
  }
  if (block.objectSetOperation) {
    return executeObjectSetOperation(base, block, definition, request, executionContext);
  }
  if (block.collectionCalculation) {
    return executeCollection(base, block, definition, request, executionContext);
  }
  if (block.joinCalculation) {
    return executeJoin(base, block, definition, request, executionContext);
  }
  if (block.textProjection) {
    return executeTextProjection(base, block, definition, request, executionContext);
  }
  return undefined;
}

function executeScalar(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const expression = block.calculationSource !== undefined
    ? tryParseCalculationExpression(block.calculationSource)
    : { ok: true as const, expression: block.calculation! };
  if (!expression.ok) {
    return failed(base, block, "logic_calculation_parse_error",
      `Calculation expression is invalid at offset ${expression.offset}: ${expression.error}`,
      { offset: expression.offset });
  }
  const bindings = resolveBindings(block, request, executionContext);
  const result = evaluateCalculation(expression.expression, {
    ...request.input,
    ...executionContext,
    input: request.input,
    blocks: executionContext,
    bindings
  });
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "calculation_execution_failed",
      first?.message ?? "Calculation execution failed.", { problems: result.problems });
  }
  const output = outputForBlock(definition, block);
  if (!output || !valueMatchesType(result.value, output.type)) {
    return failed(base, block, "logic_calculation_output_type_mismatch",
      `Calculation result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { actualType: result.value === null ? "null" : typeof result.value, expectedType: output?.type });
  }
  return completed(base, "Create variable evaluated a deterministic calculation.", bindings, result.value);
}

function executeBatch(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.batchCalculation!;
  const source = resolveRef(configuration.sourceRef, request, executionContext);
  if (!recordList(source)) {
    return failed(base, block, "calculation_batch_input_invalid",
      `Batch calculation source ${configuration.sourceRef} must resolve to a list of records.`,
      { sourceRef: configuration.sourceRef });
  }
  const expression = configuration.calculationSource !== undefined
    ? tryParseCalculationExpression(configuration.calculationSource)
    : { ok: true as const, expression: configuration.calculation! };
  if (!expression.ok) {
    return failed(base, block, "logic_calculation_parse_error",
      `Batch calculation expression is invalid at offset ${expression.offset}: ${expression.error}`,
      { offset: expression.offset });
  }
  const bindings = resolveBindings(block, request, executionContext);
  const items = source.map((item) => {
    const identity = resolveLogicValueRef(item, configuration.identityPath);
    return {
      objectId: typeof identity === "string" || typeof identity === "number" ? String(identity) : "",
      inputs: {
        ...item,
        item,
        object: item,
        input: request.input,
        parameters: request.input,
        bindings
      }
    };
  });
  const result = evaluateCalculationBatch(expression.expression, items);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "calculation_batch_execution_failed",
      first?.message ?? "Batch calculation failed.",
      { problems: result.problems, sourceRef: configuration.sourceRef });
  }
  const unsupported = Object.entries(result.values).find(([, value]) =>
    typeof value !== "string" && typeof value !== "number");
  if (unsupported) {
    return failed(base, block, "logic_batch_calculation_output_type_mismatch",
      `Batch calculation value for ${unsupported[0]} must be a string or number.`,
      { objectId: unsupported[0], actualType: unsupported[1] === null ? "null" : typeof unsupported[1] });
  }
  const output = outputForBlock(definition, block);
  if (!output || output.type !== "object") {
    return failed(base, block, "logic_batch_calculation_output_must_be_object",
      `Batch calculation result must target an object output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type });
  }
  return completed(base, "Create variable evaluated a deterministic object batch.", {
    sourceRef: configuration.sourceRef,
    identityPath: configuration.identityPath,
    itemCount: source.length,
    bindings
  }, result.values);
}

function executeAggregation(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.aggregation!;
  const source = resolveRef(configuration.sourceRef, request, executionContext);
  if (!recordList(source)) {
    return failed(base, block, "calculation_aggregation_input_invalid",
      `Aggregation source ${configuration.sourceRef} must resolve to a list of records.`,
      { sourceRef: configuration.sourceRef });
  }
  const result = evaluateCalculationAggregation(configuration.definition, source);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "calculation_aggregation_failed",
      first?.message ?? "Calculation aggregation failed.",
      { problems: result.problems, sourceRef: configuration.sourceRef });
  }
  const output = outputForBlock(definition, block);
  if (!output || !valueMatchesType(result.value, output.type)) {
    return failed(base, block, "logic_calculation_output_type_mismatch",
      `Aggregation result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type });
  }
  return completed(base, "Create variable evaluated a deterministic aggregation.", {
    sourceRef: configuration.sourceRef,
    itemCount: source.length
  }, result.value);
}

function executeTable(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.table!;
  const source = resolveRef(configuration.sourceRef, request, executionContext);
  if (!recordList(source)) {
    return failed(base, block, "calculation_table_input_invalid",
      `Table source ${configuration.sourceRef} must resolve to a list of records.`,
      { sourceRef: configuration.sourceRef });
  }
  const result = evaluateCalculationTable(configuration.definition, source, request.input);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "calculation_table_failed",
      first?.message ?? "Calculation table failed.",
      { problems: result.problems, sourceRef: configuration.sourceRef });
  }
  const output = outputForBlock(definition, block);
  if (!output || !valueMatchesType(result.rows, output.type)) {
    return failed(base, block, "logic_calculation_output_type_mismatch",
      `Table result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type });
  }
  return completed(base, "Create variable evaluated a deterministic table projection.", {
    sourceRef: configuration.sourceRef,
    inputCount: source.length,
    outputCount: result.rows.length
  }, result.rows);
}

function executeObjectSetOperation(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.objectSetOperation!;
  const sources: Record<string, unknown>[][] = [];
  for (const sourceRef of configuration.sourceRefs) {
    const source = resolveRef(sourceRef, request, executionContext);
    if (!recordList(source)) {
      return failed(base, block, "logic_object_set_operation_input_invalid",
        `ObjectSet source ${sourceRef} must resolve to a list of records.`, { sourceRef });
    }
    sources.push(source);
  }
  const result = evaluateObjectSetOperation(configuration.definition, sources);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "logic_object_set_operation_failed",
      first?.message ?? "ObjectSet operation failed.",
      { problems: result.problems, sourceRefs: configuration.sourceRefs });
  }
  const output = outputForBlock(definition, block);
  if (!output || output.type !== "object_set") {
    return failed(base, block, "logic_calculation_output_type_mismatch",
      `ObjectSet operation result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type });
  }
  return completed(base, `Create variable evaluated ObjectSet ${configuration.definition.operation}.`, {
    sourceRefs: configuration.sourceRefs,
    sourceCounts: sources.map((source) => source.length),
    identityPath: configuration.definition.identityPath,
    objectTypePath: configuration.definition.objectTypePath
  }, result.records);
}

function executeCollection(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.collectionCalculation!;
  const sources = configuration.sourceRefs.map((sourceRef) =>
    resolveRef(sourceRef, request, executionContext));
  if (sources.some((source) => source === undefined)) {
    return failed(base, block, "logic_collection_calculation_input_missing",
      "Collection calculation source could not be resolved.",
      { sourceRefs: configuration.sourceRefs });
  }
  const result = evaluateCalculationCollection(configuration.definition, sources);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "logic_collection_calculation_failed",
      first?.message ?? "Collection calculation failed.",
      { problems: result.problems, sourceRefs: configuration.sourceRefs });
  }
  const output = outputForBlock(definition, block);
  if (!output
    || output.type !== configuration.definition.outputType
    || !valueMatchesType(result.value, output.type, output)) {
    return failed(base, block, "logic_collection_calculation_output_type_mismatch",
      `Collection calculation result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type, calculatedType: configuration.definition.outputType });
  }
  return completed(base,
    `Create variable evaluated collection ${configuration.definition.operation}.`,
    {
      sourceRefs: configuration.sourceRefs,
      sourceCounts: sources.map((source) =>
        Array.isArray(source) ? source.length : isRecord(source) ? Object.keys(source).length : 1)
    },
    result.value);
}

function executeJoin(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.joinCalculation!;
  const left = resolveRef(configuration.leftSourceRef, request, executionContext);
  const right = resolveRef(configuration.rightSourceRef, request, executionContext);
  if (!recordList(left) || !recordList(right)) {
    return failed(base, block, "logic_join_calculation_input_invalid",
      "Join calculation sources must resolve to lists of records.",
      { leftSourceRef: configuration.leftSourceRef, rightSourceRef: configuration.rightSourceRef });
  }
  const result = evaluateCalculationJoin(configuration.definition, left, right);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(base, block, first?.code ?? "logic_join_calculation_failed",
      first?.message ?? "Join calculation failed.", { problems: result.problems });
  }
  const output = outputForBlock(definition, block);
  if (!output || output.type !== "list" || !valueMatchesType(result.rows, output.type, output)) {
    return failed(base, block, "logic_join_calculation_output_type_mismatch",
      `Join calculation result does not match declared output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type, elementType: output?.elementType });
  }
  return completed(base, `Create variable evaluated ${configuration.definition.joinType} join.`, {
    leftSourceRef: configuration.leftSourceRef,
    rightSourceRef: configuration.rightSourceRef,
    leftCount: left.length,
    rightCount: right.length,
    outputCount: result.rows.length,
    cardinality: configuration.definition.cardinality
  }, result.rows);
}

function executeTextProjection(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): DeterministicLogicBlockRun {
  const configuration = block.textProjection!;
  const source = resolveRef(configuration.sourceRef, request, executionContext);
  if (source === undefined) {
    return failed(
      base,
      block,
      "logic_text_projection_input_missing",
      `Text projection source ${configuration.sourceRef} could not be resolved.`,
      { sourceRef: configuration.sourceRef }
    );
  }
  const result = evaluateCalculationTextProjection(configuration.definition, source);
  if (!result.ok) {
    const first = result.problems[0];
    return failed(
      base,
      block,
      first?.code ?? "logic_text_projection_failed",
      first?.message ?? "Text projection failed.",
      { problems: result.problems, sourceRef: configuration.sourceRef }
    );
  }
  const output = outputForBlock(definition, block);
  if (!output || output.type !== "string") {
    return failed(
      base,
      block,
      "logic_text_projection_output_must_be_string",
      `Text projection must target a string output ${block.outputKey ?? "(missing)"}.`,
      { expectedType: output?.type }
    );
  }
  return completed(base, "Create variable evaluated a deterministic text projection.", {
    sourceRef: configuration.sourceRef,
    itemCount: result.itemCount
  }, result.value);
}

function resolveBindings(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(block.inputBindings ?? {}).map(([name, valueRef]) => [
    name,
    resolveRef(valueRef, request, executionContext)
  ]));
}

function resolveRef(
  valueRef: string,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  if (valueRef.startsWith(LOGIC_LITERAL_BINDING_PREFIX)) {
    const encoded = valueRef.slice(LOGIC_LITERAL_BINDING_PREFIX.length);
    try {
      return JSON.parse(encoded) as unknown;
    } catch {
      return encoded;
    }
  }
  return resolveLogicValueRef(executionContext, valueRef)
    ?? resolveLogicValueRef(request.input, valueRef);
}

function outputForBlock(
  definition: LogicFunctionDefinition,
  block: LogicBlockDefinition
): LogicFunctionDefinition["outputs"][number] | undefined {
  return definition.outputs.find((candidate) => candidate.id === block.outputKey);
}

function valueMatchesType(
  value: unknown,
  type: LogicFunctionDefinition["outputs"][number]["type"],
  schema: Pick<
    LogicFunctionDefinition["outputs"][number],
    "elementType" | "mapValueType" | "rangeValueType"
  > = {}
): boolean {
  if (type === "void") return value === null;
  if (isPlatformNumericValueType(type)) return matchesPlatformNumericValueType(value, type);
  if (type === "string" || type === "boolean") return typeof value === type;
  if (type === "date" || type === "timestamp") return normalizeCalculationTemporal(type, value).ok;
  if (type === "object") return isRecord(value);
  if (type === "object_set") return Array.isArray(value);
  if (isPlatformCollectionValueType(type)) {
    return normalizePlatformCollectionValue(type, value, schema).ok;
  }
  return false;
}

function recordList(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((item) => isRecord(item));
}

function completed(
  base: LogicBlockRunBase,
  summary: string,
  inputPreview: unknown,
  outputPreview: unknown
): DeterministicLogicBlockRun {
  return { ...base, status: "completed", summary, inputPreview, outputPreview };
}

function failed(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): DeterministicLogicBlockRun {
  const problem = {
    id: `${block.id}.${code}`,
    severity: "error",
    code,
    message,
    audience: "operator",
    blockId: block.id,
    details
  } satisfies LogicRunProblem;
  return {
    ...base,
    status: "failed",
    summary: message,
    outputPreview: details ?? null,
    diagnostics: [problem]
  };
}
