import type {
  WorkshopObjectSetVariable,
  WorkshopPlacedWidget,
  WorkshopWidgetKind
} from "#shared/workshop";
import { safeVariableIdSegment } from "./runtimeOutputs";
import { isWorkshopActiveObjectVariable } from "../workshopScope";

export function isWorkshopObjectSelectionWidget(kind: WorkshopWidgetKind): boolean {
  return kind === "objectTable" || kind === "objectList" || kind === "map";
}

export function createWorkshopObjectSelectionActiveVariable({
  name,
  objectTypeId,
  producerWidgetId,
  variableId
}: {
  name: string;
  objectTypeId: string;
  producerWidgetId: string;
  variableId?: string;
}): WorkshopObjectSetVariable {
  return {
    id: variableId ?? `var-active-${safeVariableIdSegment(producerWidgetId)}`,
    objectTypeId,
    name,
    source: "active_object",
    producerWidgetId,
    defaultValue: "empty_object_set"
  };
}

export function reconcileWorkshopObjectSelectionVariables({
  activeVariableName,
  variables,
  widgets
}: {
  activeVariableName: (index: number) => string;
  variables: WorkshopObjectSetVariable[];
  widgets: WorkshopPlacedWidget[];
}): {
  widgets: WorkshopPlacedWidget[];
  variables: WorkshopObjectSetVariable[];
  changed: boolean;
} {
  let changed = false;
  const variableById = new Map(variables.map((variable) => [variable.id, variable]));
  const consumedVariableIds = new Set(widgets.map((widget) => widget.variableId).filter((value): value is string => Boolean(value)));
  const consumedActiveObjects = variables.filter((variable) =>
    isWorkshopActiveObjectVariable(variable) && consumedVariableIds.has(variable.id)
  );
  const activeObjects: WorkshopObjectSetVariable[] = [];
  const nextWidgets = widgets.map((widget, widgetIndex) => {
    if (!isWorkshopObjectSelectionWidget(widget.kind)) return widget;
    const inputVariable = widget.variableId ? variableById.get(widget.variableId) : undefined;
    if (!inputVariable?.objectTypeId) {
      if (widget.activeVariableId) {
        changed = true;
        return { ...widget, activeVariableId: undefined };
      }
      return widget;
    }
    const selectionIndex = widgets.slice(0, widgetIndex + 1)
      .filter((candidate) => isWorkshopObjectSelectionWidget(candidate.kind)).length;
    const existingActive = widget.activeVariableId
      ? variableById.get(widget.activeVariableId)
        ?? activeObjects.find((candidate) => candidate.id === widget.activeVariableId)
      : undefined;
    const activeVariable = existingActive && isWorkshopActiveObjectVariable(existingActive)
      ? {
          ...existingActive,
          name: activeVariableName(selectionIndex),
          objectTypeId: inputVariable.objectTypeId,
          producerWidgetId: existingActive.producerWidgetId ?? widget.id,
          defaultValue: existingActive.defaultValue ?? "empty_object_set"
        }
      : createWorkshopObjectSelectionActiveVariable({
          name: activeVariableName(selectionIndex),
          objectTypeId: inputVariable.objectTypeId,
          producerWidgetId: widget.id,
          variableId: widget.activeVariableId
        });
    activeObjects.push(activeVariable);
    if (widget.activeVariableId !== activeVariable.id) {
      changed = true;
      return { ...widget, activeVariableId: activeVariable.id };
    }
    return widget;
  });
  const nextVariables = [
    ...variables.filter((variable) => !isWorkshopActiveObjectVariable(variable)),
    ...[...consumedActiveObjects, ...activeObjects].filter((variable, index, candidates) =>
      candidates.findIndex((candidate) => candidate.id === variable.id) === index
    )
  ];
  if (nextVariables.length !== variables.length) changed = true;
  if (!changed) {
    for (const variable of nextVariables) {
      const previous = variableById.get(variable.id);
      if (!previous) {
        changed = true;
        break;
      }
      if (
        previous.objectTypeId !== variable.objectTypeId
        || previous.name !== variable.name
        || previous.producerWidgetId !== variable.producerWidgetId
        || previous.defaultValue !== variable.defaultValue
        || previous.source !== variable.source
      ) {
        changed = true;
        break;
      }
    }
  }
  return { widgets: nextWidgets, variables: nextVariables, changed };
}
