import { MAP_TEMPLATE_RESOURCE_TYPE } from "#shared/projects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import {
  savedMapState,
  type SavedMapState
} from "../resource/mapResource";

export { MAP_TEMPLATE_RESOURCE_TYPE };

export const MAP_TEMPLATE_SCHEMA_VERSION = 1;

export type MapTemplateLayerMode = "constant" | "styling" | "excluded";

export type MapTemplateLayerConfiguration = {
  layerId: string;
  objectTypeId: string;
  mode: MapTemplateLayerMode;
};

export type MapTemplateInterfaceConfiguration = {
  flyToObjects: boolean;
  timelineOpen: boolean;
};

export type MapTemplatePrimitiveType =
  | "string"
  | "float"
  | "double"
  | "integer"
  | "long"
  | "boolean"
  | "date"
  | "timestamp";

export type MapTemplateParameter =
  | {
      id: string;
      name: string;
      type: "object";
      objectTypeId: string;
      layerId: string;
      required: boolean;
    }
  | {
      id: string;
      name: string;
      type: MapTemplatePrimitiveType;
      required: boolean;
      defaultValue?: string | number | boolean;
    };

export type MapTemplateFunctionArgumentValue =
  | { kind: "constant"; value: string | number | boolean }
  | { kind: "parameter"; parameterId: string };

export type MapTemplateLinkSearchAround = {
  id: string;
  kind?: "link";
  parameterId: string;
  linkTypeId: string;
  direction: "incoming" | "outgoing";
  targetObjectTypeId: string;
};

export type MapTemplateFunctionSearchAround = {
  id: string;
  kind: "function";
  parameterId: string;
  functionId: string;
  objectInputId: string;
  outputId: string;
  argumentMappings: Record<string, MapTemplateFunctionArgumentValue>;
};

export type MapTemplateSearchAround =
  | MapTemplateLinkSearchAround
  | MapTemplateFunctionSearchAround;

export type SavedMapTemplateState = {
  schemaVersion: typeof MAP_TEMPLATE_SCHEMA_VERSION;
  mapState: SavedMapState;
  layers: MapTemplateLayerConfiguration[];
  parameters: MapTemplateParameter[];
  searchArounds: MapTemplateSearchAround[];
  interface: MapTemplateInterfaceConfiguration;
};

export function buildMapTemplateState(
  mapState: SavedMapState,
  layerModes: ReadonlyMap<string, MapTemplateLayerMode>,
  interfaceConfiguration: MapTemplateInterfaceConfiguration,
  parameters: MapTemplateParameter[] = [],
  searchArounds: MapTemplateSearchAround[] = []
): SavedMapTemplateState {
  const layers = mapState.layers.map((layer, index) => {
    const layerId = layer.id ?? `${layer.objectTypeId}:${index}`;
    return {
      layerId,
      objectTypeId: layer.objectTypeId,
      mode: layerModes.get(layerId) ?? "constant"
    };
  });
  const persistedLayers = layers.filter((layer) => layer.mode !== "excluded");
  const includedLayerIds = new Set(persistedLayers.map((layer) => layer.layerId));
  const configuredMapState: SavedMapState = {
    ...mapState,
    layers: mapState.layers.flatMap((layer, index) => {
      const layerId = layer.id ?? `${layer.objectTypeId}:${index}`;
      if (!includedLayerIds.has(layerId)) return [];
      const mode = layers.find((candidate) => candidate.layerId === layerId)?.mode;
      return [{
        ...layer,
        ...(mode === "styling"
          ? { includedObjectIds: [], excludedObjectIds: [] }
          : {})
      }];
    }),
    time: mapState.time
      ? { ...mapState.time, timelineOpen: interfaceConfiguration.timelineOpen }
      : undefined,
    searchAround: undefined
  };
  return {
    schemaVersion: MAP_TEMPLATE_SCHEMA_VERSION,
    mapState: configuredMapState,
    layers: persistedLayers,
    parameters: parameters.map((parameter) => ({ ...parameter })),
    searchArounds: searchArounds.map((searchAround) => ({ ...searchAround })),
    interface: { ...interfaceConfiguration }
  };
}

export function savedMapTemplateState(
  metadata: Record<string, unknown> | undefined
): SavedMapTemplateState | null {
  const candidate = metadata?.mapTemplate;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const record = candidate as Record<string, unknown>;
  if (record.schemaVersion !== MAP_TEMPLATE_SCHEMA_VERSION) return null;
  const mapState = savedMapState({ mapState: record.mapState });
  const interfaceConfiguration = parseInterfaceConfiguration(record.interface);
  if (
    !mapState
    || !interfaceConfiguration
    || !Array.isArray(record.layers)
    || !Array.isArray(record.parameters)
    || !Array.isArray(record.searchArounds)
  ) return null;
  const knownLayers = new Map(
    mapState.layers.map((layer, index) => [
      layer.id ?? `${layer.objectTypeId}:${index}`,
      layer.objectTypeId
    ])
  );
  const layers = record.layers.flatMap((candidateLayer) => {
    if (!candidateLayer || typeof candidateLayer !== "object" || Array.isArray(candidateLayer)) {
      return [];
    }
    const layer = candidateLayer as Record<string, unknown>;
    const layerId = cleanText(layer.layerId);
    const objectTypeId = cleanText(layer.objectTypeId);
    const mode = parseLayerMode(layer.mode);
    return layerId && objectTypeId && mode && knownLayers.get(layerId) === objectTypeId
      ? [{ layerId, objectTypeId, mode }]
      : [];
  });
  if (layers.length !== record.layers.length) return null;
  const parameters = parseParameters(
    record.parameters,
    knownLayers,
    new Map(layers.map((layer) => [layer.layerId, layer.mode]))
  );
  if (!parameters) return null;
  const searchArounds = parseSearchArounds(record.searchArounds, parameters);
  if (!searchArounds) return null;
  return {
    schemaVersion: MAP_TEMPLATE_SCHEMA_VERSION,
    mapState,
    layers,
    parameters,
    searchArounds,
    interface: interfaceConfiguration
  };
}

export function isMapTemplateResource(resource: PlatformProjectResourceRecord): boolean {
  return resource.resourceType === MAP_TEMPLATE_RESOURCE_TYPE && resource.status !== "deleted";
}

function parseInterfaceConfiguration(value: unknown): MapTemplateInterfaceConfiguration | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return typeof record.flyToObjects === "boolean" && typeof record.timelineOpen === "boolean"
    ? { flyToObjects: record.flyToObjects, timelineOpen: record.timelineOpen }
    : null;
}

function parseLayerMode(value: unknown): MapTemplateLayerMode | null {
  return value === "constant" || value === "styling" || value === "excluded"
    ? value
    : null;
}

function parseParameters(
  value: unknown[],
  knownLayers: ReadonlyMap<string, string>,
  layerModes: ReadonlyMap<string, MapTemplateLayerMode>
): MapTemplateParameter[] | null {
  const ids = new Set<string>();
  const parameters = value.flatMap<MapTemplateParameter>((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const id = cleanText(record.id);
    const name = cleanText(record.name);
    if (!id || !name || ids.has(id) || typeof record.required !== "boolean") return [];
    ids.add(id);
    if (record.type === "object") {
      const objectTypeId = cleanText(record.objectTypeId);
      const layerId = cleanText(record.layerId);
      return objectTypeId
        && layerId
        && knownLayers.get(layerId) === objectTypeId
        && layerModes.get(layerId) === "styling"
        ? [{ id, name, type: "object", objectTypeId, layerId, required: record.required }]
        : [];
    }
    const type = parsePrimitiveType(record.type);
    const defaultValue = parsePrimitiveDefault(type, record.defaultValue);
    if (!type || (record.defaultValue !== undefined && defaultValue === undefined)) return [];
    return [{
      id,
      name,
      type,
      required: record.required,
      ...(defaultValue === undefined ? {} : { defaultValue })
    }];
  });
  return parameters.length === value.length ? parameters : null;
}

function parseSearchArounds(
  value: unknown[],
  parameters: MapTemplateParameter[]
): MapTemplateSearchAround[] | null {
  const objectParameterIds = new Set(
    parameters.filter((parameter) => parameter.type === "object").map((parameter) => parameter.id)
  );
  const ids = new Set<string>();
  const searchArounds = value.flatMap<MapTemplateSearchAround>((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const id = cleanText(record.id);
    const parameterId = cleanText(record.parameterId);
    if (
      record.kind === "function"
      && id
      && !ids.has(id)
      && parameterId
      && objectParameterIds.has(parameterId)
    ) {
      const functionId = cleanText(record.functionId);
      const objectInputId = cleanText(record.objectInputId);
      const outputId = cleanText(record.outputId);
      const argumentMappings = parseFunctionArgumentMappings(
        record.argumentMappings,
        parameters
      );
      if (!functionId || !objectInputId || !outputId || !argumentMappings) return [];
      ids.add(id);
      return [{
        id,
        kind: "function",
        parameterId,
        functionId,
        objectInputId,
        outputId,
        argumentMappings
      }];
    }
    const linkTypeId = cleanText(record.linkTypeId);
    const targetObjectTypeId = cleanText(record.targetObjectTypeId);
    const direction = record.direction === "incoming" || record.direction === "outgoing"
      ? record.direction
      : null;
    if (
      !id
      || ids.has(id)
      || !parameterId
      || !objectParameterIds.has(parameterId)
      || !linkTypeId
      || !targetObjectTypeId
      || !direction
    ) return [];
    ids.add(id);
    return [{ id, parameterId, linkTypeId, targetObjectTypeId, direction }];
  });
  return searchArounds.length === value.length ? searchArounds : null;
}

function parseFunctionArgumentMappings(
  value: unknown,
  parameters: readonly MapTemplateParameter[]
): Record<string, MapTemplateFunctionArgumentValue> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const primitiveParameterIds = new Set(parameters.flatMap((parameter) => (
    parameter.type === "object" ? [] : [parameter.id]
  )));
  const mappings: Record<string, MapTemplateFunctionArgumentValue> = {};
  for (const [inputId, candidate] of Object.entries(value)) {
    if (!inputId.trim() || !candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return null;
    }
    const record = candidate as Record<string, unknown>;
    if (record.kind === "parameter") {
      const parameterId = cleanText(record.parameterId);
      if (!parameterId || !primitiveParameterIds.has(parameterId)) return null;
      mappings[inputId] = { kind: "parameter", parameterId };
    } else if (
      record.kind === "constant"
      && (
        typeof record.value === "string"
        || typeof record.value === "number"
        || typeof record.value === "boolean"
      )
      && (typeof record.value !== "number" || Number.isFinite(record.value))
    ) {
      mappings[inputId] = { kind: "constant", value: record.value };
    } else {
      return null;
    }
  }
  return mappings;
}

function parsePrimitiveType(value: unknown): MapTemplatePrimitiveType | null {
  return value === "string"
    || value === "float"
    || value === "double"
    || value === "integer"
    || value === "long"
    || value === "boolean"
    || value === "date"
    || value === "timestamp"
    ? value
    : null;
}

function parsePrimitiveDefault(
  type: MapTemplatePrimitiveType | null,
  value: unknown
): string | number | boolean | undefined {
  if (value === undefined || !type) return undefined;
  if (type === "boolean") return typeof value === "boolean" ? value : undefined;
  if (type === "string" || type === "date" || type === "timestamp") {
    return typeof value === "string" ? value : undefined;
  }
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function cleanText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
