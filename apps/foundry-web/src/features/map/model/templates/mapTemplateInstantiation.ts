import type {
  PlatformObjectLinkTraversalResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse
} from "#shared/logic";
import { mapLayerColors } from "../shared/mapTypes";
import type {
  SavedMapLayer,
  SavedMapSearchAroundState,
  SavedMapState
} from "../resource/mapResource";
import { collectSavedObjectSetItems } from "../resource/savedObjectSetPagination";
import type {
  MapTemplateParameter,
  SavedMapTemplateState
} from "./mapTemplate";
import {
  mapSearchAroundFunctionCandidate,
  runMapSearchAroundFunction,
  type MapSearchAroundFunctionResults,
  type MapSearchAroundObjectIdentity
} from "./mapSearchAroundFunction";

const MAX_TEMPLATE_OBJECTS = 5_000;

export type MapTemplateObjectInput =
  | { kind: "object-rids"; objectRids: string[] }
  | { kind: "object-set-rid"; objectSetRid: string };

export type MapTemplateParameterValue =
  | MapTemplateObjectInput
  | string
  | number
  | boolean;

export type MapTemplateParameterValues = Record<string, MapTemplateParameterValue>;

export type MapTemplateInstantiationLoaders = {
  loadLinkedObjects: (
    request: {
      objectTypeId: string;
      objectId: string;
      linkTypeId: string;
      direction: "incoming" | "outgoing";
    },
    signal?: AbortSignal
  ) => Promise<PlatformObjectLinkTraversalResponse>;
  loadSavedObjectSetPage: (
    objectSetRid: string,
    cursor?: string,
    signal?: AbortSignal
  ) => Promise<PlatformSavedObjectSetResponse>;
  loadFunction?: (
    functionId: string,
    signal?: AbortSignal
  ) => Promise<LogicFunctionDefinition>;
  resolveObjectRids?: (
    objectRids: readonly string[],
    signal?: AbortSignal
  ) => Promise<MapSearchAroundObjectIdentity[]>;
  runFunction?: (
    request: LogicFunctionRunRequest,
    signal?: AbortSignal
  ) => Promise<LogicFunctionRunResponse>;
};

export function mapTemplateParameterValuesFromUrl(
  search: string,
  parameters: readonly MapTemplateParameter[]
): MapTemplateParameterValues {
  const query = new URLSearchParams(search);
  const values: MapTemplateParameterValues = {};
  const firstObjectParameter = parameters.find((parameter) => parameter.type === "object");
  const objectSetRid = cleanText(query.get("objectSetRid"));
  const objectRids = uniqueTexts(query.get("objectRids")?.split(",") ?? []);
  if (firstObjectParameter && objectSetRid) {
    values[firstObjectParameter.id] = { kind: "object-set-rid", objectSetRid };
  } else if (firstObjectParameter && objectRids.length) {
    values[firstObjectParameter.id] = { kind: "object-rids", objectRids };
  }
  for (const parameter of parameters) {
    const raw = query.get(`mapParameter.${parameter.id}`)
      ?? query.get(`parameter.${parameter.id}`);
    if (raw === null) continue;
    const value = mapTemplateParameterValueFromText(parameter, raw);
    if (value !== undefined) values[parameter.id] = value;
  }
  return values;
}

export function mapTemplateParameterValueFromText(
  parameter: MapTemplateParameter,
  rawValue: string
): MapTemplateParameterValue | undefined {
  const value = rawValue.trim();
  if (parameter.type === "object") {
    const objectRids = uniqueTexts(value.split(","));
    return objectRids.length ? { kind: "object-rids", objectRids } : undefined;
  }
  if (parameter.type === "boolean") {
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
  }
  if (
    parameter.type === "float"
    || parameter.type === "double"
    || parameter.type === "integer"
    || parameter.type === "long"
  ) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return undefined;
    if (
      (parameter.type === "integer" || parameter.type === "long")
      && !Number.isInteger(parsed)
    ) return undefined;
    return parsed;
  }
  if (parameter.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  if (parameter.type === "timestamp" && !Number.isFinite(Date.parse(value))) {
    return undefined;
  }
  return value || undefined;
}

export function missingMapTemplateParameterIds(
  parameters: readonly MapTemplateParameter[],
  suppliedValues: MapTemplateParameterValues
): string[] {
  return parameters.flatMap((parameter) => (
    parameter.required
    && suppliedValues[parameter.id] === undefined
    && !("defaultValue" in parameter && parameter.defaultValue !== undefined)
      ? [parameter.id]
      : []
  ));
}

export function normalizeMapTemplateParameterValues(
  parameters: readonly MapTemplateParameter[],
  suppliedValues: MapTemplateParameterValues
): MapTemplateParameterValues {
  const normalized: MapTemplateParameterValues = {};
  for (const parameter of parameters) {
    const suppliedValue = suppliedValues[parameter.id];
    if (suppliedValue === undefined) {
      if (parameter.type !== "object" && parameter.defaultValue !== undefined) {
        normalized[parameter.id] = parameter.defaultValue;
      }
      continue;
    }
    if (parameter.type === "object") {
      if (!isObjectInput(suppliedValue)) {
        throw new Error(`Invalid map template parameter: ${parameter.id}`);
      }
      normalized[parameter.id] = suppliedValue;
      continue;
    }
    const value = normalizePrimitiveParameterValue(parameter, suppliedValue);
    if (value === undefined) {
      throw new Error(`Invalid map template parameter: ${parameter.id}`);
    }
    normalized[parameter.id] = value;
  }
  return normalized;
}

export async function instantiateMapTemplate(
  template: SavedMapTemplateState,
  suppliedValues: MapTemplateParameterValues,
  loaders: MapTemplateInstantiationLoaders,
  signal?: AbortSignal
): Promise<SavedMapState> {
  const normalizedValues = normalizeMapTemplateParameterValues(
    template.parameters,
    suppliedValues
  );
  const missing = missingMapTemplateParameterIds(template.parameters, normalizedValues);
  if (missing.length) {
    throw new Error(`Missing required map template parameters: ${missing.join(", ")}`);
  }
  const objectIdsByParameter = new Map<string, string[]>();
  for (const parameter of template.parameters) {
    if (parameter.type !== "object") continue;
    const value = normalizedValues[parameter.id];
    if (!isObjectInput(value)) continue;
    const objectIds = value.kind === "object-rids"
      ? value.objectRids
      : await loadSavedObjectSetIds(
          value.objectSetRid,
          parameter.objectTypeId,
          loaders,
          signal
        );
    objectIdsByParameter.set(parameter.id, boundedObjectIds(objectIds));
  }
  const searchAroundObjectIds = new Map<string, string[]>();
  const functionEdges: SavedMapSearchAroundState["edges"] = [];
  const functionMeasures: SavedMapSearchAroundState["measures"] = [];
  for (const searchAround of template.searchArounds) {
    const parameter = template.parameters.find(
      (candidate) => candidate.id === searchAround.parameterId
    );
    if (!parameter || parameter.type !== "object") continue;
    const sourceObjectIds = objectIdsByParameter.get(parameter.id) ?? [];
    if (searchAround.kind === "function") {
      const results = await runMapTemplateSearchAroundFunction({
        searchAround,
        parameter,
        sourceObjectIds,
        suppliedValues: normalizedValues,
        loaders,
        signal
      });
      const identities = await resolveMapSearchAroundObjectRids(
        results.objectRids,
        loaders,
        signal
      );
      const identitiesByRid = new Map(identities.map((identity) => [
        identity.rid,
        { objectTypeId: identity.objectTypeId, objectId: identity.objectId }
      ]));
      for (const identity of identities) {
        searchAroundObjectIds.set(
          identity.objectTypeId,
          boundedObjectIds([
            ...(searchAroundObjectIds.get(identity.objectTypeId) ?? []),
            identity.objectId
          ])
        );
      }
      results.edges.forEach((edge, index) => {
        const source = identitiesByRid.get(edge.sourceObjectRid);
        const target = identitiesByRid.get(edge.targetObjectRid);
        if (!source || !target) return;
        functionEdges.push({
          id: `${searchAround.id}-edge-${index}`,
          source,
          target,
          intermediaries: edge.intermediaryObjectRids.flatMap((rid) => {
            const identity = identitiesByRid.get(rid);
            return identity ? [identity] : [];
          })
        });
      });
      results.measures.forEach((measure) => {
        const objects = measure.objectRids.flatMap((rid) => {
          const identity = identitiesByRid.get(rid);
          return identity ? [identity] : [];
        });
        if (objects.length) functionMeasures.push({ measureId: measure.measureId, objects });
      });
      continue;
    }
    for (const objectId of sourceObjectIds) {
      const response = await loaders.loadLinkedObjects({
        objectTypeId: parameter.objectTypeId,
        objectId,
        linkTypeId: searchAround.linkTypeId,
        direction: searchAround.direction
      }, signal);
      if (!response.source) {
        throw new Error(`Map template object was not found: ${parameter.objectTypeId}:${objectId}`);
      }
      if (response.total > response.records.length) {
        throw new Error(`Search Around ${searchAround.id} exceeded the traversal page limit`);
      }
      const targetIds = response.records.flatMap((record) => (
        record.objectTypeId === searchAround.targetObjectTypeId ? [record.objectId] : []
      ));
      searchAroundObjectIds.set(
        searchAround.targetObjectTypeId,
        boundedObjectIds([
          ...(searchAroundObjectIds.get(searchAround.targetObjectTypeId) ?? []),
          ...targetIds
        ])
      );
    }
  }
  const state = materializeMapTemplateState(
    template,
    objectIdsByParameter,
    searchAroundObjectIds
  );
  return functionEdges.length || functionMeasures.length
    ? {
        ...state,
        searchAround: { edges: functionEdges, measures: functionMeasures }
      }
    : state;
}

async function runMapTemplateSearchAroundFunction({
  searchAround,
  parameter,
  sourceObjectIds,
  suppliedValues,
  loaders,
  signal
}: {
  searchAround: Extract<SavedMapTemplateState["searchArounds"][number], { kind: "function" }>;
  parameter: Extract<MapTemplateParameter, { type: "object" }>;
  sourceObjectIds: readonly string[];
  suppliedValues: MapTemplateParameterValues;
  loaders: MapTemplateInstantiationLoaders;
  signal?: AbortSignal;
}): Promise<MapSearchAroundFunctionResults> {
  if (!loaders.loadFunction || !loaders.runFunction) {
    throw new Error("Map Search Around function runtime is unavailable");
  }
  const definition = await loaders.loadFunction(searchAround.functionId, signal);
  const candidate = mapSearchAroundFunctionCandidate(definition);
  if (
    !candidate
    || candidate.objectInput.id !== searchAround.objectInputId
    || candidate.objectInput.objectTypeId !== parameter.objectTypeId
    || candidate.output.id !== searchAround.outputId
  ) {
    throw new Error(`Map Search Around function contract changed: ${searchAround.functionId}`);
  }
  const scalarInputIds = new Set(candidate.scalarInputs.map((input) => input.id));
  if (Object.keys(searchAround.argumentMappings).some((inputId) => !scalarInputIds.has(inputId))) {
    throw new Error(`Map Search Around function inputs changed: ${searchAround.functionId}`);
  }
  const scalarInput = Object.fromEntries(candidate.scalarInputs.flatMap((input) => {
    const mapping = searchAround.argumentMappings[input.id];
    if (!mapping) {
      if (input.required) {
        throw new Error(`Missing Map Search Around function input: ${input.id}`);
      }
      return [];
    }
    const value = mapping.kind === "constant"
      ? mapping.value
      : suppliedValues[mapping.parameterId];
    if (value === undefined && !input.required) return [];
    const normalized = logicScalarValue(input.type, value);
    if (normalized === undefined) {
      throw new Error(`Invalid Map Search Around function input: ${input.id}`);
    }
    return [[input.id, normalized]];
  }));
  return runMapSearchAroundFunction(
    candidate,
    sourceObjectIds,
    scalarInput,
    loaders.runFunction,
    signal
  );
}

async function resolveMapSearchAroundObjectRids(
  objectRids: readonly string[],
  loaders: MapTemplateInstantiationLoaders,
  signal?: AbortSignal
): Promise<MapSearchAroundObjectIdentity[]> {
  if (!objectRids.length) return [];
  if (!loaders.resolveObjectRids) {
    throw new Error("Map Search Around object RID resolution is unavailable");
  }
  const identities = await loaders.resolveObjectRids(objectRids, signal);
  const resolvedRids = new Set(identities.map((identity) => identity.rid));
  const unresolved = objectRids.filter((rid) => !resolvedRids.has(rid));
  if (unresolved.length) {
    throw new Error(`Map Search Around returned unresolved object RIDs: ${unresolved.length}`);
  }
  return identities;
}

function logicScalarValue(
  type: "string" | "number" | "boolean" | string,
  value: MapTemplateParameterValue | undefined
): string | number | boolean | undefined {
  if (typeof value === "object" || value === undefined) return undefined;
  if (type === "string") return typeof value === "string" ? value : undefined;
  if (type === "number") return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
  if (type === "boolean") return typeof value === "boolean" ? value : undefined;
  return undefined;
}

export function materializeMapTemplateState(
  template: SavedMapTemplateState,
  objectIdsByParameter: ReadonlyMap<string, readonly string[]>,
  searchAroundObjectIds: ReadonlyMap<string, readonly string[]>
): SavedMapState {
  const layers = template.mapState.layers.map((layer) => ({ ...layer }));
  for (const parameter of template.parameters) {
    if (parameter.type !== "object") continue;
    const layer = layers.find((candidate) => candidate.id === parameter.layerId);
    if (layer) layer.includedObjectIds = uniqueTexts(objectIdsByParameter.get(parameter.id) ?? []);
  }
  for (const [objectTypeId, objectIds] of searchAroundObjectIds) {
    const stylingLayerId = template.layers.find(
      (configuration) => (
        configuration.objectTypeId === objectTypeId
        && configuration.mode === "styling"
      )
    )?.layerId;
    const layer = layers.find((candidate) => candidate.id === stylingLayerId);
    if (layer) {
      layer.includedObjectIds = uniqueTexts([
        ...(layer.includedObjectIds ?? []),
        ...objectIds
      ]);
    } else if (objectIds.length) {
      layers.push(defaultSearchAroundLayer(objectTypeId, objectIds, layers.length));
    }
  }
  return { ...template.mapState, layers };
}

function defaultSearchAroundLayer(
  objectTypeId: string,
  objectIds: readonly string[],
  index: number
): SavedMapLayer {
  return {
    id: `template-search-around-${encodeURIComponent(objectTypeId)}`,
    objectTypeId,
    name: objectTypeId,
    visible: true,
    locked: false,
    color: mapLayerColors[index % mapLayerColors.length]!,
    includedObjectIds: uniqueTexts(objectIds),
    excludedObjectIds: []
  };
}

async function loadSavedObjectSetIds(
  objectSetRid: string,
  expectedObjectTypeId: string,
  loaders: MapTemplateInstantiationLoaders,
  signal?: AbortSignal
): Promise<string[]> {
  return boundedObjectIds(await collectSavedObjectSetItems({
    context: "Map template Saved ObjectSet",
    expectedObjectTypeId,
    itemKey: (objectId: string) => objectId,
    items: (response) => uniqueTexts(response.objectSet.objectIds),
    loadPage: (cursor, activeSignal) => loaders.loadSavedObjectSetPage(
      objectSetRid,
      cursor,
      activeSignal
    ),
    maxItems: MAX_TEMPLATE_OBJECTS,
    signal
  }));
}

function boundedObjectIds(values: readonly string[]): string[] {
  const objectIds = uniqueTexts(values);
  if (objectIds.length > MAX_TEMPLATE_OBJECTS) {
    throw new Error("Map template parameters are limited to 5,000 objects");
  }
  return objectIds;
}

function isObjectInput(value: MapTemplateParameterValue | undefined): value is MapTemplateObjectInput {
  return Boolean(
    value
    && typeof value === "object"
    && "kind" in value
    && (value.kind === "object-rids" || value.kind === "object-set-rid")
  );
}

function normalizePrimitiveParameterValue(
  parameter: Exclude<MapTemplateParameter, { type: "object" }>,
  value: MapTemplateParameterValue
): string | number | boolean | undefined {
  if (typeof value === "object") return undefined;
  if (typeof value === "string") {
    return mapTemplateParameterValueFromText(parameter, value) as
      | string
      | number
      | boolean
      | undefined;
  }
  if (parameter.type === "boolean") {
    return typeof value === "boolean" ? value : undefined;
  }
  if (
    parameter.type === "float"
    || parameter.type === "double"
    || parameter.type === "integer"
    || parameter.type === "long"
  ) {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    if (
      (parameter.type === "integer" || parameter.type === "long")
      && !Number.isInteger(value)
    ) return undefined;
    return value;
  }
  return undefined;
}

function uniqueTexts(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function cleanText(value: string | null): string | undefined {
  return value?.trim() || undefined;
}
