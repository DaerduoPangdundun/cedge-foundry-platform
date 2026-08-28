import type {
  LogicFunctionDefinition,
  LogicFunctionResponse,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicRegistryResponse
} from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import { apiGet, apiPost } from "../../../../shared/api";
import { AbortableSingleFlight } from "../../../../shared/abortableSingleFlight";
import { withProjectIdQuery } from "../../../../shared/project-query";
import {
  mapFunctionRecordIdentity,
  type MapFunctionStyleCandidate
} from "../../model/functions/mapFunctionStyle";
import type { MapProjectScope } from "./mapObjectRecordService";
import {
  MAP_FUNCTION_BATCH_CONCURRENCY,
  MAP_FUNCTION_OBJECT_LIMIT,
  lengthPrefixed,
  mapFunctionRecordsRevision,
  planMapFunctionExecution
} from "./mapFunctionExecutionPlan";
import { measureMapPerformance } from "./mapPerformance";

type MapFunctionValues = Record<string, string | number>;

const mapFunctionFlights = new AbortableSingleFlight<MapFunctionValues>();

export function loadMapLogicRegistry(
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<LogicRegistryResponse> {
  return apiGet<LogicRegistryResponse>(
    withProjectIdQuery("/api/v1/logic/functions", scope.projectId),
    { signal }
  );
}

export async function loadMapLogicFunction(
  functionId: string,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<LogicFunctionDefinition> {
  const response = await apiGet<LogicFunctionResponse>(
    withProjectIdQuery(
      `/api/v1/logic/functions/${encodeURIComponent(functionId)}`,
      scope.projectId
    ),
    { signal }
  );
  return response.function;
}

export function runMapLogicFunction(
  request: LogicFunctionRunRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<LogicFunctionRunResponse> {
  return apiPost<LogicFunctionRunResponse>(
    withProjectIdQuery("/api/v1/logic/runs", scope.projectId),
    request,
    { signal }
  );
}

export async function runMapFunctionStyle(
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  scope: MapProjectScope,
  signal?: AbortSignal,
  additionalInput: Readonly<Record<string, unknown>> = {}
): Promise<MapFunctionValues> {
  validateMapFunctionRequest(candidate, records, scope, additionalInput);
  const identities = records.map((record) => (
    mapFunctionRecordIdentity(record, candidate.block.batchCalculation.identityPath)
  ));
  if (new Set(identities).size !== identities.length) {
    throw new Error("Map Function input contains duplicate object identities");
  }
  const key = mapFunctionRequestKey(candidate, records, identities, scope, additionalInput);
  return mapFunctionFlights.run(
    key,
    (sharedSignal) => measureMapPerformance(
      "function",
      {
        operation: "style",
        functionId: candidate.definition.id,
        recordCount: records.length,
        inputTransport: "object_query_binding"
      },
      () => executeMapFunctionStyle(
        candidate,
        records,
        identities,
        scope,
        sharedSignal,
        additionalInput
      ),
      (values) => ({ outputCount: Object.keys(values).length })
    ),
    signal
  );
}

function validateMapFunctionRequest(
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  scope: MapProjectScope,
  additionalInput: Readonly<Record<string, unknown>>
): void {
  if (records.length > MAP_FUNCTION_OBJECT_LIMIT) {
    throw new Error("Map Function styling is limited to 10,000 objects");
  }
  if (
    candidate.definition.projectBinding?.projectId
    && candidate.definition.projectBinding.projectId !== scope.projectId
  ) {
    throw new Error("Map Function does not belong to the active project");
  }
  const additionalInputs = candidate.additionalInputs ?? [];
  const knownInputIds = new Set(additionalInputs.map((input) => input.id));
  if (Object.keys(additionalInput).some((inputId) => !knownInputIds.has(inputId))) {
    throw new Error("Map Function received an unknown additional argument");
  }
  const missingInput = additionalInputs.find((input) => (
    input.required && additionalInput[input.id] === undefined
  ));
  if (missingInput) throw new Error(`Map Function argument is required: ${missingInput.id}`);
}

async function executeMapFunctionStyle(
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  identities: readonly string[],
  scope: MapProjectScope,
  signal: AbortSignal,
  additionalInput: Readonly<Record<string, unknown>>
): Promise<MapFunctionValues> {
  const batches = planMapFunctionExecution(records, identities);
  const outputs = new Array<MapFunctionValues>(batches.length);
  let batchIndex = 0;
  await Promise.all(Array.from(
    { length: Math.min(MAP_FUNCTION_BATCH_CONCURRENCY, batches.length) },
    async () => {
      while (batchIndex < batches.length) {
        const index = batchIndex++;
        const batch = batches[index]!;
        outputs[index] = await runMapFunctionBatch(
          candidate,
          batch.records,
          batch.identities,
          scope,
          signal,
          additionalInput
        );
      }
    }
  ));

  const merged: MapFunctionValues = Object.create(null);
  for (const output of outputs) Object.assign(merged, output);
  return merged;
}

function mapFunctionRequestKey(
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  identities: readonly string[],
  scope: MapProjectScope,
  additionalInput: Readonly<Record<string, unknown>>
): string {
  return lengthPrefixed([
    scope.projectId ?? "",
    candidate.definition.id,
    candidate.definition.version,
    candidate.objectInput.id,
    candidate.output.id,
    candidate.block.batchCalculation.identityPath,
    mapFunctionRecordsRevision(records, identities),
    stableInputKey(additionalInput)
  ]);
}

async function runMapFunctionBatch(
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  identities: readonly string[],
  scope: MapProjectScope,
  signal: AbortSignal,
  additionalInput: Readonly<Record<string, unknown>>
): Promise<MapFunctionValues> {
  const response = await runMapLogicFunction({
    functionId: candidate.definition.id,
    version: candidate.definition.version,
    input: { ...additionalInput },
    inputBindings: {
      [candidate.objectInput.id]: {
        kind: "object_query",
        objectTypeId: candidate.objectInput.objectTypeId,
        filterExpression: {
          kind: "object_ids",
          objectIds: records.map((record) => record.objectId)
        },
        limit: records.length
      }
    },
    mode: "read_only"
  }, scope, signal);
  if (response.run.status !== "completed") {
    throw new Error(`Map Function run ${response.run.status}`);
  }
  const output = response.run.outputs[candidate.output.id];
  if (!isRecord(output)) {
    throw new Error("Map Function returned an invalid object map");
  }

  const outputKeys = Object.keys(output);
  const identitySet = new Set(identities);
  if (
    outputKeys.length !== identities.length
    || outputKeys.some((identity) => !identitySet.has(identity))
  ) {
    throw new Error("Map Function output identities do not exactly match the input batch");
  }
  const result: MapFunctionValues = Object.create(null);
  for (const identity of identities) {
    const value = output[identity];
    if (
      typeof value !== "string"
      && !(typeof value === "number" && Number.isFinite(value))
    ) {
      throw new Error("Map Function values must be strings or finite numbers");
    }
    result[identity] = value;
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stableInputKey(value: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(Object.fromEntries(
    Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
  ));
}
