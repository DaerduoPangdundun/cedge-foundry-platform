import type {
  LogicFunctionDefinition,
  LogicFunctionId,
  LogicParameterDefinition
} from "#shared/logic";
import type { WorkshopVariable } from "#shared/workshop";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";

export type WorkshopMapFunctionUsage = "categorical" | "numeric" | "label";

export interface WorkshopMapFunctionValidationRequest {
  source: Record<string, unknown>;
  usage: WorkshopMapFunctionUsage;
  layerObjectTypeIds: readonly string[];
  variablesById: ReadonlyMap<string, WorkshopVariable>;
  projectId?: string;
}

export async function validateWorkshopMapFunctionSource(
  request: WorkshopMapFunctionValidationRequest,
  logic: PlatformLogicService,
  cache: Map<string, Promise<LogicFunctionDefinition | null>>
): Promise<string | null> {
  const functionId = text(request.source.functionId);
  if (!functionId) return "Map Function source requires a Function id.";
  let definitionRequest = cache.get(functionId);
  if (!definitionRequest) {
    definitionRequest = logic.getFunction(
      functionId as LogicFunctionId,
      request.projectId ? { projectId: request.projectId } : undefined
    );
    cache.set(functionId, definitionRequest);
  }
  const definition = await definitionRequest;
  if (!definition) return "Map Function source references an unavailable Function.";
  if (
    definition.status === "draft"
    || definition.status === "preview"
    || definition.version !== text(request.source.version)
  ) return "Map Function source must reference the current published Function version.";
  if (
    request.projectId
    && definition.projectBinding?.projectId
    && definition.projectBinding.projectId !== request.projectId
  ) return "Map Function source must belong to the Workshop project.";

  const objectInput = definition.inputs[0];
  if (!isObjectInput(objectInput)) {
    return "Map Function first input must be an ObjectSet or object array.";
  }
  if (
    objectInput.id !== text(request.source.objectInputId)
    || !request.layerObjectTypeIds.includes(objectInput.objectTypeId)
  ) return "Map Function object input does not match the configured layer Object Type.";

  const output = definition.outputs[0];
  if (
    definition.outputs.length !== 1
    || output?.type !== "object"
    || output.id !== text(request.source.outputId)
    || (output.mapValueType && !OUTPUT_VALUE_TYPES.has(output.mapValueType))
  ) return "Map Function must return one object-keyed map of string or numeric values.";
  if (request.usage === "numeric" && output.mapValueType === "string") {
    return "Numeric Map styling requires a numeric Function output.";
  }

  const batchBlocks = definition.blocks.filter((block) => block.batchCalculation);
  const block = batchBlocks[0];
  if (
    batchBlocks.length !== 1
    || !block?.batchCalculation
    || block.kind !== "create_variable"
    || block.batchCalculation.sourceRef !== objectInput.id
    || block.outputKey !== output.id
    || block.batchCalculation.identityPath !== text(request.source.identityPath)
    || definition.blocks.at(-1) !== block
    || definition.blocks.slice(0, -1).some((candidate) => (
      candidate.kind !== "query_objects" || !candidate.objectQuery
    ))
  ) return "Map Function must use one terminal batch calculation with matching object identities.";

  const additionalInputs = definition.inputs.slice(1);
  if (additionalInputs.some((input) => !ARGUMENT_TYPES.has(input.type))) {
    return "Map Function additional inputs must use supported primitive types.";
  }
  const bindings = stringBindings(request.source.argumentBindings);
  if (!bindings && request.source.argumentBindings !== undefined) {
    return "Map Function argument bindings are malformed.";
  }
  const inputsById = new Map(additionalInputs.map((input) => [input.id, input]));
  if (Object.keys(bindings ?? {}).some((inputId) => !inputsById.has(inputId))) {
    return "Map Function argument bindings contain an unknown input.";
  }
  const missing = additionalInputs.find((input) => input.required && !bindings?.[input.id]);
  if (missing) return `Map Function argument ${missing.id} requires a Workshop variable.`;
  for (const [inputId, variableId] of Object.entries(bindings ?? {})) {
    const input = inputsById.get(inputId)!;
    const variable = request.variablesById.get(variableId);
    if (!variable || !inputAcceptsVariable(input, variable)) {
      return `Map Function argument ${inputId} has an incompatible Workshop variable.`;
    }
  }
  return null;
}

function isObjectInput(
  input: LogicParameterDefinition | undefined
): input is LogicParameterDefinition & { objectTypeId: string } {
  return Boolean(
    input?.objectTypeId?.trim()
    && (
      input.type === "object_set"
      || (input.type === "array" && input.elementType === "object")
    )
  );
}

function inputAcceptsVariable(input: LogicParameterDefinition, variable: WorkshopVariable): boolean {
  if (NUMERIC_TYPES.has(input.type)) return variable.type.kind === "numeric";
  return variable.type.kind === input.type;
}

function stringBindings(value: unknown): Record<string, string> | null {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const bindings: Record<string, string> = {};
  for (const [inputId, candidate] of Object.entries(value)) {
    const variableId = text(candidate);
    if (!inputId.trim() || !variableId) return null;
    bindings[inputId] = variableId;
  }
  return bindings;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const NUMERIC_TYPES = new Set(["number", "double", "float", "integer", "long", "short"]);
const ARGUMENT_TYPES = new Set([
  "string", "number", "double", "float", "integer", "long", "short", "boolean", "date", "timestamp"
]);
const OUTPUT_VALUE_TYPES = new Set(["string", ...NUMERIC_TYPES]);
