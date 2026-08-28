import type { PlatformObjectRecord } from "#shared/objects";
import type {
  PlacedWidget,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObject
} from "../workshopTypes";

export function workshopRuntimeObjectFromPlatformRecord(
  record: PlatformObjectRecord
): WorkshopRuntimeObject {
  return {
    id: record.objectId,
    objectTypeId: record.objectTypeId,
    title: record.displayName?.trim() || record.objectId,
    properties: Object.fromEntries(
      Object.entries(record.properties).map(([key, value]) => [key, workshopPropertyString(value)])
    ),
    ...(record.timeSeries ? { timeSeries: record.timeSeries } : {}),
    createdAt: record.updatedAt ?? ""
  };
}

export function workshopPlatformRecordFromRuntimeObject(
  record: WorkshopRuntimeObject
): PlatformObjectRecord {
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.id,
    displayName: record.title,
    properties: record.properties,
    ...(record.timeSeries ? { timeSeries: record.timeSeries } : {}),
    ...(record.links ? { links: record.links } : {}),
    ...(record.createdAt ? { updatedAt: record.createdAt } : {})
  };
}

export function workshopObjectSelectionOutputs({
  current,
  objectId,
  sourceObjects,
  widget
}: {
  current: WorkshopOutputObjectSets;
  objectId: string;
  sourceObjects: WorkshopRuntimeObject[];
  widget: PlacedWidget;
}): WorkshopOutputObjectSets {
  const activeVariableId = widget.activeVariableId;
  if (!activeVariableId) return current;
  const selected = sourceObjects.find((record) => record.id === objectId);
  const nextSelection = selected ? [selected] : [];
  const previous = current[activeVariableId] ?? [];
  if (previous.length === nextSelection.length && previous[0]?.id === nextSelection[0]?.id) return current;
  return {
    ...current,
    [activeVariableId]: nextSelection
  };
}

export function workshopMapObjectSetOutputs({
  current,
  objectVariables,
  output,
  records,
  variableId,
  widget
}: {
  current: WorkshopOutputObjectSets;
  objectVariables: Array<{ id: string; objectTypeId: string }>;
  output: "selected" | "visible";
  records: PlatformObjectRecord[];
  variableId?: string;
  widget: PlacedWidget;
}): WorkshopOutputObjectSets {
  return setTypedEmbeddedObjectSetOutput(
    current,
    variableId ?? (
      output === "selected"
        ? widget.mapSelectedObjectsVariableId
        : widget.mapVisibleObjectsVariableId
    ),
    records,
    objectVariables
  );
}

export function workshopVertexObjectSetOutputs({
  current,
  objectVariables,
  output,
  records,
  widget
}: {
  current: WorkshopOutputObjectSets;
  objectVariables: Array<{ id: string; objectTypeId: string }>;
  output: "selected" | "visible";
  records: PlatformObjectRecord[];
  widget: PlacedWidget;
}): WorkshopOutputObjectSets {
  return setTypedEmbeddedObjectSetOutput(
    current,
    output === "selected"
      ? widget.vertexSelectedObjectsVariableId
      : widget.vertexVisibleObjectsVariableId,
    records,
    objectVariables
  );
}

function setTypedEmbeddedObjectSetOutput(
  current: WorkshopOutputObjectSets,
  variableId: string | undefined,
  records: PlatformObjectRecord[],
  objectVariables: Array<{ id: string; objectTypeId: string }>
): WorkshopOutputObjectSets {
  if (!variableId) return current;
  const variable = objectVariables.find((candidate) => candidate.id === variableId);
  if (!variable) return current;
  const nextRecords = records
    .filter((record) => record.objectTypeId === variable.objectTypeId)
    .map(workshopRuntimeObjectFromPlatformRecord);
  nextRecords.sort((left, right) => left.id.localeCompare(right.id));
  const previous = current[variableId] ?? [];
  if (
    previous.length === nextRecords.length
    && previous.every((record, index) => (
      record.id === nextRecords[index]?.id
      && record.objectTypeId === nextRecords[index]?.objectTypeId
    ))
  ) return current;
  return { ...current, [variableId]: nextRecords };
}

function workshopPropertyString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
