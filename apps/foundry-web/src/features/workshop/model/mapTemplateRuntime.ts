import type { MapTemplateParameterValues } from "../../map/model/templates/mapTemplateInstantiation";
import type { ActionType } from "../../../shared/types";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopOutputObjectSets
} from "../workshopTypes";

const OBJECT_VARIABLE_PREFIX = "object-variable:";
const OBJECT_PROPERTY_PREFIX = "object-property:";
const TEXT_WIDGET_PREFIX = "text-widget:";

export function workshopObjectVariableBinding(variableId: string): string {
  return `${OBJECT_VARIABLE_PREFIX}${variableId}`;
}

export function workshopTextWidgetBinding(widgetId: string): string {
  return `${TEXT_WIDGET_PREFIX}${widgetId}`;
}

export function workshopTextWidgetIdFromBinding(binding: string | undefined): string | undefined {
  if (!binding?.startsWith(TEXT_WIDGET_PREFIX)) return undefined;
  return binding.slice(TEXT_WIDGET_PREFIX.length) || undefined;
}

export function workshopObjectPropertyBinding(variableId: string, propertyId: string): string {
  return `${OBJECT_PROPERTY_PREFIX}${encodeURIComponent(variableId)}:${encodeURIComponent(propertyId)}`;
}

export function workshopMapProjectActions(
  actions: readonly ActionType[],
  projectId: string | undefined
): ActionType[] {
  if (!projectId) return [];
  return actions.filter((action) => (
    (action.projectId ?? action.projectBinding?.projectId) === projectId
  ));
}

export function workshopMapOverrideResourceId(
  widget: PlacedWidget,
  outputObjectSets: WorkshopOutputObjectSets,
  placedWidgets: readonly PlacedWidget[]
): string {
  return workshopScalarBindingValue(
    widget.mapOverrideResourceBinding,
    outputObjectSets,
    placedWidgets
  );
}

export function workshopMapActionParameterDefaults(
  widget: PlacedWidget,
  outputObjectSets: WorkshopOutputObjectSets,
  placedWidgets: readonly PlacedWidget[]
): Record<string, Record<string, string>> {
  return Object.fromEntries(
    Object.entries(widget.mapActionParameterBindings ?? {}).flatMap(
      ([actionId, parameterBindings]) => {
        const values = Object.fromEntries(
          Object.entries(parameterBindings).flatMap(([parameterId, binding]) => {
            const value = workshopScalarBindingValue(
              binding,
              outputObjectSets,
              placedWidgets
            );
            return value ? [[parameterId, value] as const] : [];
          })
        );
        return Object.keys(values).length ? [[actionId, values] as const] : [];
      }
    )
  );
}

export function workshopMapTemplateParameterValues({
  objectVariables,
  outputObjectSets,
  placedWidgets,
  widget
}: {
  objectVariables: readonly ObjectSetVariable[];
  outputObjectSets: WorkshopOutputObjectSets;
  placedWidgets: readonly PlacedWidget[];
  widget: PlacedWidget;
}): MapTemplateParameterValues {
  const values: MapTemplateParameterValues = {};
  for (const [parameterId, binding] of Object.entries(
    widget.mapTemplateParameterBindings ?? {}
  )) {
    if (binding.startsWith(OBJECT_VARIABLE_PREFIX)) {
      const variableId = binding.slice(OBJECT_VARIABLE_PREFIX.length);
      const variable = objectVariables.find((candidate) => candidate.id === variableId);
      if (!variable) continue;
      if (variable.savedObjectSetId && variable.source !== "action_output") {
        values[parameterId] = {
          kind: "object-set-rid",
          objectSetRid: variable.savedObjectSetId
        };
      } else {
        values[parameterId] = {
          kind: "object-rids",
          objectRids: [...new Set(
            (outputObjectSets[variableId] ?? [])
              .filter((record) => record.objectTypeId === variable.objectTypeId)
              .map((record) => record.id)
          )]
        };
      }
      continue;
    }
    if (binding.startsWith(TEXT_WIDGET_PREFIX)) {
      const textWidget = placedWidgets.find(
        (candidate) => candidate.id === binding.slice(TEXT_WIDGET_PREFIX.length)
      );
      const value = textWidget?.kind === "textInput"
        ? textWidget.textInputValue?.trim()
        : undefined;
      if (value) values[parameterId] = value;
    }
  }
  return values;
}

export function workshopMapTemplateRefreshKey(
  widget: PlacedWidget,
  objectVariables: readonly ObjectSetVariable[],
  outputObjectSets: WorkshopOutputObjectSets,
  placedWidgets: readonly PlacedWidget[]
): string {
  const binding = widget.mapTemplateRefreshBinding;
  if (!binding) return "";
  if (binding.startsWith(OBJECT_VARIABLE_PREFIX)) {
    const variableId = binding.slice(OBJECT_VARIABLE_PREFIX.length);
    const variable = objectVariables.find((candidate) => candidate.id === variableId);
    return [
      variable?.membershipVersion ?? "",
      ...(outputObjectSets[variableId] ?? []).map((record) => (
        `${record.objectTypeId}:${record.id}`
      ))
    ].join("|");
  }
  if (binding.startsWith(TEXT_WIDGET_PREFIX)) {
    return placedWidgets.find(
      (candidate) => candidate.id === binding.slice(TEXT_WIDGET_PREFIX.length)
    )?.textInputValue ?? "";
  }
  return "";
}

export function workshopScalarBindingValue(
  binding: string | undefined,
  outputObjectSets: WorkshopOutputObjectSets,
  placedWidgets: readonly PlacedWidget[]
): string {
  if (!binding) return "";
  if (binding.startsWith(TEXT_WIDGET_PREFIX)) {
    return placedWidgets.find(
      (candidate) => candidate.id === binding.slice(TEXT_WIDGET_PREFIX.length)
    )?.textInputValue?.trim() ?? "";
  }
  if (!binding.startsWith(OBJECT_PROPERTY_PREFIX)) return "";
  const [encodedVariableId, encodedPropertyId] = binding
    .slice(OBJECT_PROPERTY_PREFIX.length)
    .split(":");
  if (!encodedVariableId || !encodedPropertyId) return "";
  try {
    const record = outputObjectSets[decodeURIComponent(encodedVariableId)]?.[0];
    return record?.properties[decodeURIComponent(encodedPropertyId)]?.trim() ?? "";
  } catch {
    return "";
  }
}
