import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  MapComputedField,
  MapFunctionValueSource
} from "../shared/mapTypes";

export type MapFunctionStyleCandidate = {
  definition: LogicFunctionDefinition;
  objectInput: LogicParameterDefinition & {
    type: "object_set" | "array";
    objectTypeId: string;
  };
  output: LogicParameterDefinition & { type: "object" };
  block: LogicBlockDefinition & {
    batchCalculation: NonNullable<LogicBlockDefinition["batchCalculation"]>;
  };
  additionalInputs: LogicParameterDefinition[];
};

/**
 * The main Map application follows the Foundry Map Function contract:
 * one ObjectSet or object-array input and one object map output. Additional Function arguments
 * belong to the Workshop Map widget and are deliberately not accepted here.
 */
export function mapFunctionStyleCandidate(
  definition: LogicFunctionDefinition,
  projectId?: string
): MapFunctionStyleCandidate | null {
  return mapFunctionStyleCandidateContract(definition, projectId, false);
}

/** Workshop permits primitive Function arguments after the primary ObjectSet input. */
export function workshopMapFunctionStyleCandidate(
  definition: LogicFunctionDefinition,
  projectId?: string
): MapFunctionStyleCandidate | null {
  return mapFunctionStyleCandidateContract(definition, projectId, true);
}

function mapFunctionStyleCandidateContract(
  definition: LogicFunctionDefinition,
  projectId: string | undefined,
  allowAdditionalInputs: boolean
): MapFunctionStyleCandidate | null {
  if (
    definition.status === "draft"
    || definition.status === "preview"
    || !definition.version.trim()
    || !definition.execution.allowedModes.includes("read_only")
    || (
      projectId
      && definition.projectBinding?.projectId
      && definition.projectBinding.projectId !== projectId
    )
  ) return null;

  const firstInput = definition.inputs[0];
  if (
    !firstInput
    || !firstInput.objectTypeId?.trim()
    || (
      firstInput.type !== "object_set"
      && !(firstInput.type === "array" && firstInput.elementType === "object")
    )
  ) {
    return null;
  }
  const additionalInputs = definition.inputs.slice(1);
  if (
    (!allowAdditionalInputs && additionalInputs.length)
    || additionalInputs.some((input) => !WORKSHOP_MAP_FUNCTION_ARGUMENT_TYPES.has(input.type))
  ) return null;
  if (definition.outputs.length !== 1 || definition.outputs[0]?.type !== "object") {
    return null;
  }
  const objectInput = firstInput;
  const output = definition.outputs[0];
  if (
    output.mapValueType
    && !MAP_FUNCTION_STYLE_OUTPUT_TYPES.has(output.mapValueType)
  ) return null;
  const batchBlocks = definition.blocks.filter((candidate) => candidate.batchCalculation);
  if (batchBlocks.length !== 1) return null;
  const block = batchBlocks[0];
  const batchIndex = definition.blocks.indexOf(block!);
  if (
    block?.kind !== "create_variable"
    || !block.batchCalculation
    || block.batchCalculation.sourceRef !== objectInput.id
    || block.outputKey !== output.id
    || batchIndex !== definition.blocks.length - 1
    || definition.blocks.slice(0, batchIndex).some((candidate) =>
      candidate.kind !== "query_objects" || !candidate.objectQuery
    )
  ) return null;

  return {
    definition,
    objectInput: objectInput as MapFunctionStyleCandidate["objectInput"],
    output: output as MapFunctionStyleCandidate["output"],
    block: block as MapFunctionStyleCandidate["block"],
    additionalInputs
  };
}

const MAP_FUNCTION_STYLE_OUTPUT_TYPES = new Set([
  "string", "number", "double", "float", "integer", "long", "short"
]);

export function mapFunctionValueSource(
  candidate: MapFunctionStyleCandidate,
  argumentBindings?: Readonly<Record<string, string>>
): MapFunctionValueSource {
  return {
    type: "function",
    functionId: candidate.definition.id,
    version: candidate.definition.version,
    objectInputId: candidate.objectInput.id,
    outputId: candidate.output.id,
    identityPath: candidate.block.batchCalculation.identityPath,
    ...(argumentBindings && Object.keys(argumentBindings).length
      ? { argumentBindings: { ...argumentBindings } }
      : {})
  };
}

export function mapFunctionValueSourceKey(source: MapFunctionValueSource): string {
  return [
    source.functionId,
    source.version,
    source.objectInputId,
    source.outputId,
    source.identityPath,
    ...Object.entries(source.argumentBindings ?? {})
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([inputId, variableId]) => [inputId, variableId])
  ].map(encodeURIComponent).join(":");
}

export function parseMapFunctionValueSource(value: unknown): MapFunctionValueSource | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.type !== "function") return null;
  const functionId = cleanText(record.functionId);
  const version = cleanText(record.version);
  const objectInputId = cleanText(record.objectInputId);
  const outputId = cleanText(record.outputId);
  const identityPath = cleanText(record.identityPath);
  const argumentBindings = parseArgumentBindings(record.argumentBindings);
  if (record.argumentBindings !== undefined && !argumentBindings) return null;
  return functionId && version && objectInputId && outputId && identityPath
    ? {
        type: "function",
        functionId,
        version,
        objectInputId,
        outputId,
        identityPath,
        ...(argumentBindings && Object.keys(argumentBindings).length ? { argumentBindings } : {})
      }
    : null;
}

export function mapFunctionComputedFieldsWithCandidate(
  fields: readonly MapComputedField[] | undefined,
  candidate: MapFunctionStyleCandidate
): MapComputedField[] {
  const configured = fields ?? [];
  const valueSource = mapFunctionValueSource(candidate);
  const sourceKey = mapFunctionValueSourceKey(valueSource);
  if (configured.some(
    (field) => mapFunctionValueSourceKey(field.valueSource) === sourceKey
  )) {
    return [...configured];
  }
  return [...configured, { id: sourceKey, valueSource }];
}

export function mapFunctionComputedFieldsWithoutField(
  fields: readonly MapComputedField[] | undefined,
  fieldId: string
): MapComputedField[] {
  return (fields ?? []).filter((field) => field.id !== fieldId);
}

export function mapFunctionStyleCandidateForSource(
  candidates: readonly MapFunctionStyleCandidate[],
  source: MapFunctionValueSource,
  objectTypeId: string
): MapFunctionStyleCandidate | null {
  return candidates.find((candidate) => (
    candidate.definition.id === source.functionId
    && candidate.definition.version === source.version
    && candidate.objectInput.id === source.objectInputId
    && candidate.objectInput.objectTypeId === objectTypeId
    && candidate.output.id === source.outputId
    && candidate.block.batchCalculation.identityPath === source.identityPath
  )) ?? null;
}

export function mapFunctionStyleCandidates(
  definitions: readonly LogicFunctionDefinition[],
  projectId?: string
): MapFunctionStyleCandidate[] {
  return definitions.flatMap((definition) => {
    const candidate = mapFunctionStyleCandidate(definition, projectId);
    return candidate ? [candidate] : [];
  });
}

export function mapFunctionRecordIdentity(
  record: PlatformObjectRecord,
  path: string
): string {
  let value: unknown = record;
  for (const segment of path.split(".")) {
    if (!segment || !isRecord(value) || !Object.hasOwn(value, segment)) {
      throw new Error(`Map Function identity path is missing: ${path}`);
    }
    value = value[segment];
  }
  if (
    (typeof value !== "string" && typeof value !== "number")
    || !String(value).trim()
  ) {
    throw new Error(`Map Function identity path is invalid: ${path}`);
  }
  return String(value);
}

export function mapFunctionOutputRenderDomain(
  values: Readonly<Record<string, string | number>>
): readonly [number, number] | null {
  const numericValues = Object.values(values).flatMap((value) => {
    const numeric = typeof value === "number" ? value : Number(value);
    return Number.isFinite(numeric) ? [numeric] : [];
  });
  if (!numericValues.length) return null;
  const min = Math.min(...numericValues);
  const max = Math.max(...numericValues);
  return [min, max === min ? min + 1 : max];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseArgumentBindings(value: unknown): Record<string, string> | null {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const bindings: Record<string, string> = {};
  for (const [inputId, variableIdValue] of Object.entries(value)) {
    const variableId = cleanText(variableIdValue);
    if (!inputId.trim() || !variableId) return null;
    bindings[inputId] = variableId;
  }
  return bindings;
}

const WORKSHOP_MAP_FUNCTION_ARGUMENT_TYPES = new Set<LogicParameterDefinition["type"]>([
  "string",
  "number",
  "double",
  "float",
  "integer",
  "long",
  "short",
  "boolean",
  "date",
  "timestamp"
]);
