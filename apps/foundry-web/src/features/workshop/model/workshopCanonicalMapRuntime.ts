import { normalizeWorkshopMapObjectLayers, type WorkshopDraftPayload, type WorkshopVariable, type WorkshopWidgetInstance } from "#shared/workshop";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";
import { workshopMapLayerColor } from "./mapRuntime";

export interface WorkshopTemporalRuntimeUpdate {
  __workshopTemporalTimestamp: true;
  timestamp: number;
}

// Keep an unbound/new Map projection referentially stable.  The preview is
// rendered alongside several runtime hooks whose effects depend on layer
// identity; returning a fresh empty array here would make an empty map look
// changed on every render.
const EMPTY_WORKSHOP_LOCAL_MAP_LAYERS: WorkshopLocalMapLayerRuntime[] = [];

export function canonicalWorkshopMapLayers(
  module: WorkshopDraftPayload,
  widget: WorkshopWidgetInstance,
  primaryRecords: readonly WorkshopRuntimeObject[],
  runtimeObjects: Readonly<Record<string, WorkshopRuntimeObject[]>>,
  runtimeValues: Readonly<Record<string, unknown>>
): WorkshopLocalMapLayerRuntime[] {
  const inputVariableId = widget.inputs.objects?.variableId ?? "objects";
  const configuredLayers = normalizeWorkshopMapObjectLayers(widget.configuration.mapObjectLayers);
  const layerConfigurations = configuredLayers ?? [{
    id: `${widget.id}:objects`,
    name: widget.name,
    inputObjectSetVariableId: inputVariableId,
    ...(widget.outputs.selected_objects?.variableId
      ? { selectedObjectsVariableId: widget.outputs.selected_objects.variableId }
      : {}),
    displays: [
      { id: "point", kind: "point" as const },
      { id: "track-line", kind: "track-line" as const },
      { id: "track-breadcrumb", kind: "track-breadcrumb" as const }
    ]
  }];
  const layers = layerConfigurations.flatMap<WorkshopLocalMapLayerRuntime>((configuration) => {
    const sourceRecords = runtimeObjects[configuration.inputObjectSetVariableId]
      ?? (configuration.inputObjectSetVariableId === inputVariableId ? [...primaryRecords] : []);
    const recordsByObjectType = new Map<string, WorkshopRuntimeObject[]>();
    for (const record of sourceRecords) {
      const current = recordsByObjectType.get(record.objectTypeId) ?? [];
      current.push(record);
      recordsByObjectType.set(record.objectTypeId, current);
    }
    const declaredVariable = module.variables.find(
      (variable) => variable.id === configuration.inputObjectSetVariableId
    );
    for (const objectTypeId of declaredVariable?.type.kind === "object_set"
      ? declaredVariable.type.objectTypeIds
      : []) {
      if (!recordsByObjectType.has(objectTypeId)) recordsByObjectType.set(objectTypeId, []);
    }
    const selectedRecords = configuration.selectedObjectsVariableId
      ? runtimeObjects[configuration.selectedObjectsVariableId] ?? []
      : [];
    const visibleByBinding = configuration.visibilityBinding
      ? runtimeValues[configuration.visibilityBinding]
      : undefined;
    const displays = configuration.displays?.length
      ? configuration.displays
      : [{ id: `${configuration.id}:point`, kind: "point" as const }];
    return [...recordsByObjectType.entries()].map(([objectTypeId, records], index) => ({
      id: recordsByObjectType.size > 1 ? `${configuration.id}:${objectTypeId}` : configuration.id,
      name: recordsByObjectType.size > 1
        ? `${configuration.name?.trim() || widget.name} · ${objectTypeId}`
        : configuration.name?.trim() || widget.name,
      objectTypeId,
      inputObjectSetVariableId: configuration.inputObjectSetVariableId,
      ...(configuration.selectedObjectsVariableId
        ? { selectedObjectsVariableId: configuration.selectedObjectsVariableId }
        : {}),
      ...(configuration.visibleObjectsVariableId
        ? { visibleObjectsVariableId: configuration.visibleObjectsVariableId }
        : {}),
      visible: configuration.visible !== false && visibleByBinding !== false,
      locked: configuration.locked === true,
      legendVisible: configuration.legendVisible !== false,
      opacity: configuration.opacity ?? 1,
      ...(configuration.opacityStyle ? { opacityStyle: configuration.opacityStyle } : {}),
      colorStyle: configuration.colorStyle ?? { mode: "fixed" },
      ...(configuration.tooltip ? { tooltip: configuration.tooltip } : {}),
      tooltipPropertyIds: configuration.tooltipPropertyIds ?? [],
      color: displays[0]?.color ?? workshopMapLayerColor(`${configuration.id}:${index}`),
      records,
      selectedObjectIds: new Set(selectedRecords
        .filter((record) => record.objectTypeId === objectTypeId)
        .map((record) => record.id)),
      displays,
      tileMembership: "unavailable"
    }));
  });
  return layers.length ? layers : EMPTY_WORKSHOP_LOCAL_MAP_LAYERS;
}

export function workshopTemporalValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function workshopTemporalArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((candidate) => {
    const timestamp = workshopTemporalValue(candidate);
    return timestamp === null ? [] : [timestamp];
  }))].sort((left, right) => left - right);
}

export function workshopTemporalOutputValue(
  variable: WorkshopVariable,
  timestamp: number
): string {
  const iso = new Date(timestamp).toISOString();
  return variable.type.kind === "date" ? iso.slice(0, 10) : iso;
}

export function workshopTemporalRuntimeUpdate(
  timestamp: number
): WorkshopTemporalRuntimeUpdate {
  return { __workshopTemporalTimestamp: true, timestamp };
}

export function isWorkshopTemporalRuntimeUpdate(
  value: unknown
): value is WorkshopTemporalRuntimeUpdate {
  return typeof value === "object"
    && value !== null
    && (value as { __workshopTemporalTimestamp?: unknown }).__workshopTemporalTimestamp === true
    && Number.isFinite((value as { timestamp?: unknown }).timestamp);
}
