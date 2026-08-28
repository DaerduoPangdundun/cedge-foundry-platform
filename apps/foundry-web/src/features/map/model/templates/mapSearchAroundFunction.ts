import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicParameterDefinition
} from "#shared/logic";

export type MapSearchAroundFunctionCandidate = {
  definition: LogicFunctionDefinition;
  objectInput: LogicParameterDefinition & {
    type: "object" | "object_set";
    objectTypeId: string;
  };
  scalarInputs: LogicParameterDefinition[];
  output: LogicParameterDefinition & { type: "object" };
};

export type MapSearchAroundObjectIdentity = {
  rid: string;
  objectTypeId: string;
  objectId: string;
};

export type MapSearchAroundFunctionEdge = {
  sourceObjectRid: string;
  targetObjectRid: string;
  intermediaryObjectRids: string[];
};

export type MapSearchAroundFunctionMeasure = {
  objectRids: string[];
  measureId: string;
};

export type MapSearchAroundFunctionResults = {
  objectRids: string[];
  edges: MapSearchAroundFunctionEdge[];
  measures: MapSearchAroundFunctionMeasure[];
};

type MapSearchAroundSelection = {
  objectTypeId: string;
  renderSource?: "object" | "tile" | "choropleth";
};

export type MapSearchAroundScalarValues = Readonly<
  Record<string, string | number | boolean>
>;

const MAP_RESULT_FIELD_TYPES = new Map([
  ["objectRids", "object_set"],
  ["edges", "object_set"],
  ["measures", "object_set"]
]);

export function mapSearchAroundFunctionCandidate(
  definition: LogicFunctionDefinition,
  projectId?: string
): MapSearchAroundFunctionCandidate | null {
  if (
    definition.status === "draft"
    || definition.status === "preview"
    || !definition.execution.allowedModes.includes("read_only")
    || (
      projectId
      && definition.projectBinding?.projectId
      && definition.projectBinding.projectId !== projectId
    )
  ) return null;
  const objectInputs = definition.inputs.filter(
    (input): input is MapSearchAroundFunctionCandidate["objectInput"] => (
      (input.type === "object" || input.type === "object_set")
      && Boolean(input.objectTypeId?.trim())
    )
  );
  if (objectInputs.length !== 1) return null;
  const scalarInputs = definition.inputs.filter((input) => input !== objectInputs[0]);
  if (scalarInputs.some((input) => !["string", "number", "boolean"].includes(input.type))) {
    return null;
  }
  if (definition.outputs.length !== 1 || definition.outputs[0]?.type !== "object") {
    return null;
  }
  const output = definition.outputs[0];
  const fields = output.structFields ?? [];
  if (!fields.length || fields.some((field) => (
    MAP_RESULT_FIELD_TYPES.get(field.name) !== field.type
    && MAP_RESULT_FIELD_TYPES.get(field.id) !== field.type
  ))) return null;
  if (!fields.some((field) => MAP_RESULT_FIELD_TYPES.has(field.name) || MAP_RESULT_FIELD_TYPES.has(field.id))) {
    return null;
  }
  return {
    definition,
    objectInput: objectInputs[0] as MapSearchAroundFunctionCandidate["objectInput"],
    scalarInputs,
    output: output as MapSearchAroundFunctionCandidate["output"]
  };
}

export function mapSearchAroundFunctionCandidates(
  definitions: readonly LogicFunctionDefinition[],
  projectId?: string
): MapSearchAroundFunctionCandidate[] {
  return definitions.flatMap((definition) => {
    const candidate = mapSearchAroundFunctionCandidate(definition, projectId);
    return candidate ? [candidate] : [];
  });
}

export function mapSearchAroundFunctionCandidatesForSelections(
  candidates: readonly MapSearchAroundFunctionCandidate[],
  selections: readonly MapSearchAroundSelection[]
): MapSearchAroundFunctionCandidate[] {
  if (!selections.length || selections.some((selection) => selection.renderSource === "tile")) {
    return [];
  }
  const objectTypeIds = new Set(selections.map((selection) => selection.objectTypeId));
  if (objectTypeIds.size !== 1) return [];
  const objectTypeId = selections[0]?.objectTypeId;
  if (!objectTypeId) return [];
  return candidates.filter((candidate) => (
    candidate.objectInput.objectTypeId === objectTypeId
    && (candidate.objectInput.type === "object_set" || selections.length === 1)
  ));
}

export function mapObjectRid(objectTypeId: string, objectId: string): string {
  return `foundry-object://${encodeURIComponent(objectTypeId)}/${encodeURIComponent(objectId)}`;
}

export function mapObjectIdentityFromRid(rid: string): MapSearchAroundObjectIdentity | null {
  const match = /^foundry-object:\/\/([^/]+)\/(.+)$/.exec(rid.trim());
  if (!match) return null;
  try {
    const objectTypeId = decodeURIComponent(match[1]!);
    const objectId = decodeURIComponent(match[2]!);
    return objectTypeId && objectId ? { rid: rid.trim(), objectTypeId, objectId } : null;
  } catch {
    return null;
  }
}

export function parseMapSearchAroundFunctionResults(
  value: unknown
): MapSearchAroundFunctionResults {
  if (!isRecord(value)) {
    throw new Error("Map Search Around function returned an invalid result");
  }
  const objectRids = optionalStringArray(value.objectRids, "objectRids");
  const edges = optionalRecordArray(value.edges, "edges").map((edge) => {
    const sourceObjectRid = text(edge.sourceObjectRid);
    const targetObjectRid = text(edge.targetObjectRid);
    if (!sourceObjectRid || !targetObjectRid) {
      throw new Error("Map Search Around function returned an invalid edge");
    }
    return {
      sourceObjectRid,
      targetObjectRid,
      intermediaryObjectRids: optionalStringArray(
        edge.intermediaryObjectRids,
        "intermediaryObjectRids"
      )
    };
  });
  const measures = optionalRecordArray(value.measures, "measures").map((measure) => {
    const measureId = text(measure.measureId);
    const measureObjectRids = optionalStringArray(measure.objectRids, "objectRids");
    if (!measureId || !measureObjectRids.length) {
      throw new Error("Map Search Around function returned an invalid measure");
    }
    return { objectRids: measureObjectRids, measureId };
  });
  return {
    objectRids: uniqueTexts([
      ...objectRids,
      ...edges.flatMap((edge) => [
        edge.sourceObjectRid,
        edge.targetObjectRid,
        ...edge.intermediaryObjectRids
      ]),
      ...measures.flatMap((measure) => measure.objectRids)
    ]),
    edges,
    measures
  };
}

export async function runMapSearchAroundFunction(
  candidate: MapSearchAroundFunctionCandidate,
  sourceObjectIds: readonly string[],
  scalarValues: MapSearchAroundScalarValues,
  runFunction: (
    request: LogicFunctionRunRequest,
    signal?: AbortSignal
  ) => Promise<LogicFunctionRunResponse>,
  signal?: AbortSignal
): Promise<MapSearchAroundFunctionResults> {
  const scalarInputIds = new Set(candidate.scalarInputs.map((input) => input.id));
  if (Object.keys(scalarValues).some((inputId) => !scalarInputIds.has(inputId))) {
    throw new Error(`Map Search Around function inputs changed: ${candidate.definition.id}`);
  }
  const scalarInput = Object.fromEntries(candidate.scalarInputs.flatMap((input) => {
    const value = scalarValues[input.id];
    if (value === undefined && !input.required) return [];
    if (!validScalarValue(input.type, value)) {
      throw new Error(
        `${value === undefined ? "Missing" : "Invalid"} Map Search Around function input: ${input.id}`
      );
    }
    return [[input.id, value]];
  }));
  const objectReferences = uniqueTexts(sourceObjectIds).map((objectId) => ({
    objectTypeId: candidate.objectInput.objectTypeId,
    objectId,
    rid: mapObjectRid(candidate.objectInput.objectTypeId, objectId)
  }));
  const objectInputs = candidate.objectInput.type === "object"
    ? objectReferences
    : [objectReferences];
  const results: MapSearchAroundFunctionResults[] = [];
  for (const objectInput of objectInputs) {
    const response = await runFunction({
      functionId: candidate.definition.id,
      version: candidate.definition.version,
      input: {
        ...scalarInput,
        [candidate.objectInput.id]: objectInput
      },
      mode: "read_only",
      dryRun: false
    }, signal);
    if (response.run.status !== "completed") {
      throw new Error(
        `Map Search Around function did not complete: ${candidate.definition.id}`
      );
    }
    results.push(parseMapSearchAroundFunctionResults(
      response.run.outputs[candidate.output.id]
    ));
  }
  return mergeMapSearchAroundFunctionResults(results);
}

export function mergeMapSearchAroundFunctionResults(
  results: readonly MapSearchAroundFunctionResults[]
): MapSearchAroundFunctionResults {
  return {
    objectRids: uniqueTexts(results.flatMap((result) => result.objectRids)),
    edges: results.flatMap((result) => result.edges),
    measures: results.flatMap((result) => result.measures)
  };
}

function optionalStringArray(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => !text(item))) {
    throw new Error(`Map Search Around function returned invalid ${field}`);
  }
  return uniqueTexts(value as string[]);
}

function optionalRecordArray(value: unknown, field: string): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => !isRecord(item))) {
    throw new Error(`Map Search Around function returned invalid ${field}`);
  }
  return value as Record<string, unknown>[];
}

function validScalarValue(type: string, value: unknown): value is string | number | boolean {
  if (type === "string") return typeof value === "string";
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "boolean") return typeof value === "boolean";
  return false;
}

function uniqueTexts(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
