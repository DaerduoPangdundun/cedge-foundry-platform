import type { ActionType } from "../../shared/types";
import type { ObjectSetVariable, PlacedWidget } from "./workshopTypes";

export type WorkshopAppScope = {
  actions: ActionType[];
  actionObjectTypeIds: string[];
  objectTypeIds: string[];
  objectTypeIdSet: Set<string>;
  objectVariables: ObjectSetVariable[];
};

export function isWorkshopActionOutputVariable(
  variable: ObjectSetVariable,
): boolean {
  return variable.source === "action_output";
}

export function isWorkshopActiveObjectVariable(
  variable: ObjectSetVariable,
): boolean {
  return variable.source === "active_object";
}

export function isWorkshopWidgetOutputVariable(
  variable: ObjectSetVariable,
): boolean {
  return variable.source === "widget_output";
}

export function isWorkshopValidatedDraftVariable(
  variable: ObjectSetVariable,
): boolean {
  return variable.source === "validated_draft";
}

export function isWorkshopGeneratedObjectVariable(
  variable: ObjectSetVariable,
): boolean {
  return (
    isWorkshopActionOutputVariable(variable) ||
    isWorkshopActiveObjectVariable(variable) ||
    isWorkshopWidgetOutputVariable(variable)
  );
}

export function isWorkshopSavedObjectSetVariable(
  variable: ObjectSetVariable,
): boolean {
  return (
    !isWorkshopGeneratedObjectVariable(variable) &&
    !isWorkshopValidatedDraftVariable(variable)
  );
}

export function uniqueWorkshopObjectTypeIds(
  values: Array<string | undefined | null>,
): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const normalized = value?.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }
  return unique;
}

export function workshopActionPrimaryObjectTypeId(
  action: ActionType | null | undefined,
): string | null {
  return (
    uniqueWorkshopObjectTypeIds([
      action?.ontology?.primaryObjectType,
      ...(action?.objectTypes ?? []),
      ...(action?.requiredContext ?? []),
    ])[0] ?? null
  );
}

export function buildWorkshopAppScope({
  actionsById,
  objectVariables,
  placedWidgets,
}: {
  actionsById: Map<string, ActionType>;
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
}): WorkshopAppScope {
  const variableById = new Map(
    objectVariables.map((variable) => [variable.id, variable]),
  );
  const widgetIds = new Set<string>();
  const actionIds = new Set<string>();
  const actions: ActionType[] = [];
  for (const widget of placedWidgets) {
    widgetIds.add(widget.id);
    if (!widget.actionId || actionIds.has(widget.actionId)) continue;
    const action = actionsById.get(widget.actionId);
    if (!action) continue;
    actionIds.add(widget.actionId);
    actions.push(action);
  }
  const actionObjectTypeIds = uniqueWorkshopObjectTypeIds(
    actions.map((action) => workshopActionPrimaryObjectTypeId(action)),
  );
  const outputVariableIds = new Set(
    placedWidgets
      .map((widget) => widget.outputVariableId)
      .filter((variableId): variableId is string => Boolean(variableId)),
  );
  const activeVariableIds = new Set(
    placedWidgets
      .map((widget) => widget.activeVariableId)
      .filter((variableId): variableId is string => Boolean(variableId)),
  );
  const placedWidgetVariableObjectTypeIds = uniqueWorkshopObjectTypeIds(
    placedWidgets.flatMap((widget) => {
      const ids: Array<string | undefined> = [];
      if (widget.kind !== "actionForm" && widget.variableId) {
        ids.push(variableById.get(widget.variableId)?.objectTypeId);
      }
      if (widget.activeVariableId) {
        ids.push(variableById.get(widget.activeVariableId)?.objectTypeId);
      }
      if (widget.outputVariableId) {
        ids.push(variableById.get(widget.outputVariableId)?.objectTypeId);
      }
      for (const binding of Object.values(
        widget.mapTemplateParameterBindings ?? {},
      )) {
        if (binding.startsWith("object-variable:")) {
          ids.push(
            variableById.get(binding.slice("object-variable:".length))
              ?.objectTypeId,
          );
        }
      }
      return ids;
    }),
  );
  const objectTypeIds = uniqueWorkshopObjectTypeIds([
    ...actionObjectTypeIds,
    ...placedWidgetVariableObjectTypeIds,
  ]);
  const objectTypeIdSet = new Set(objectTypeIds);
  const scopedVariables = objectTypeIds.length
    ? objectVariables.filter((variable) => {
        if (!objectTypeIdSet.has(variable.objectTypeId)) return false;
        if (isWorkshopSavedObjectSetVariable(variable)) return true;
        if (isWorkshopActionOutputVariable(variable)) {
          return (
            outputVariableIds.has(variable.id) ||
            Boolean(
              variable.producerWidgetId &&
              widgetIds.has(variable.producerWidgetId),
            )
          );
        }
        if (isWorkshopWidgetOutputVariable(variable)) {
          return (
            outputVariableIds.has(variable.id) ||
            Boolean(
              variable.producerWidgetId &&
              widgetIds.has(variable.producerWidgetId),
            )
          );
        }
        return (
          activeVariableIds.has(variable.id) ||
          Boolean(
            variable.producerWidgetId &&
            widgetIds.has(variable.producerWidgetId),
          )
        );
      })
    : objectVariables.filter(
        (variable) =>
          isWorkshopGeneratedObjectVariable(variable) &&
          (outputVariableIds.has(variable.id) ||
            activeVariableIds.has(variable.id) ||
            Boolean(
              variable.producerWidgetId &&
              widgetIds.has(variable.producerWidgetId),
            )),
      );

  return {
    actions,
    actionObjectTypeIds,
    objectTypeIds,
    objectTypeIdSet,
    objectVariables: scopedVariables,
  };
}
