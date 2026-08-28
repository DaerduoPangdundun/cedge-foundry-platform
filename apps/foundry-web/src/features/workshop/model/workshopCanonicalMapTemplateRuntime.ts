import type { WorkshopVariable, WorkshopWidgetInstance } from "#shared/workshop";
import type { WorkshopRuntimeObjectSets } from "../workshopTypes";
import type {
  MapTemplateParameter,
  SavedMapTemplateState
} from "../../map/model/templates/mapTemplate";
import {
  mapTemplateParameterValueFromText,
  type MapTemplateParameterValue,
  type MapTemplateParameterValues
} from "../../map/model/templates/mapTemplateInstantiation";
import { mapObjectRid } from "../../map/model/templates/mapSearchAroundFunction";

export function workshopMapTemplateParameterAcceptsVariable(
  parameter: MapTemplateParameter,
  variable: WorkshopVariable
): boolean {
  if (parameter.type === "object") {
    return variable.type.kind === "object_set"
      && variable.type.objectTypeIds.includes(parameter.objectTypeId);
  }
  if (["float", "double", "integer", "long"].includes(parameter.type)) {
    return variable.type.kind === "numeric";
  }
  return variable.type.kind === parameter.type;
}

export function canonicalWorkshopMapTemplateParameterValues({
  runtimeObjectSets,
  runtimeValues,
  template,
  variables,
  widget
}: {
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Readonly<Record<string, unknown>>;
  template: SavedMapTemplateState;
  variables: readonly WorkshopVariable[];
  widget: WorkshopWidgetInstance;
}): MapTemplateParameterValues {
  const bindings = recordOfStrings(widget.configuration.mapTemplateParameterBindings);
  const variablesById = new Map(variables.map((variable) => [variable.id, variable]));
  const values: MapTemplateParameterValues = {};
  for (const parameter of template.parameters) {
    const variableId = bindings[parameter.id];
    const variable = variableId ? variablesById.get(variableId) : undefined;
    if (!variable || !workshopMapTemplateParameterAcceptsVariable(parameter, variable)) continue;
    if (parameter.type === "object") {
      const savedObjectSetId = variable.definition.kind === "ontology_object_set"
        ? variable.definition.savedObjectSetId?.trim()
        : undefined;
      values[parameter.id] = savedObjectSetId
        ? { kind: "object-set-rid", objectSetRid: savedObjectSetId }
        : {
            kind: "object-rids",
            objectRids: [...new Set((runtimeObjectSets[variable.id]?.records ?? [])
              .filter((record) => record.objectTypeId === parameter.objectTypeId)
              .map((record) => mapObjectRid(record.objectTypeId, record.id)))]
          };
      continue;
    }
    const value = mapPrimitiveParameterValue(parameter, runtimeValues[variable.id]);
    if (value !== undefined) values[parameter.id] = value;
  }
  return values;
}

export function canonicalWorkshopMapTemplateRefreshKey(
  widget: WorkshopWidgetInstance,
  runtimeObjectSets: WorkshopRuntimeObjectSets,
  runtimeValues: Readonly<Record<string, unknown>>
): string {
  const variableId = cleanText(widget.configuration.mapTemplateRefreshVariableId);
  if (!variableId) return "";
  const objectSet = runtimeObjectSets[variableId];
  if (objectSet) {
    return JSON.stringify({
      membershipVersion: objectSet.source.kind === "saved_object_set"
        ? objectSet.source.membershipVersion
        : undefined,
      records: objectSet.records.map((record) => `${record.objectTypeId}:${record.id}`).sort()
    });
  }
  return stableValue(runtimeValues[variableId]);
}

export function canonicalWorkshopMapOverrideResourceId(
  widget: WorkshopWidgetInstance,
  runtimeValues: Readonly<Record<string, unknown>>
): string {
  const variableId = cleanText(widget.configuration.mapOverrideResourceVariableId);
  return variableId ? cleanText(runtimeValues[variableId]) ?? "" : "";
}

function mapPrimitiveParameterValue(
  parameter: Exclude<MapTemplateParameter, { type: "object" }>,
  value: unknown
): MapTemplateParameterValue | undefined {
  if (typeof value === "string") return mapTemplateParameterValueFromText(parameter, value);
  if (parameter.type === "boolean") return typeof value === "boolean" ? value : undefined;
  if (["float", "double", "integer", "long"].includes(parameter.type)) {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    if (["integer", "long"].includes(parameter.type) && !Number.isInteger(value)) return undefined;
    return value;
  }
  return undefined;
}

function recordOfStrings(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, candidate]) => {
    const parsed = cleanText(candidate);
    return key.trim() && parsed ? [[key, parsed]] : [];
  }));
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stableValue(value: unknown): string {
  if (value === undefined) return "";
  try {
    return JSON.stringify(value, (_key, candidate) => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
      return Object.fromEntries(Object.entries(candidate).sort(([left], [right]) => left.localeCompare(right)));
    });
  } catch {
    return String(value);
  }
}
