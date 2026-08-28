// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { useMemo } from "react";
import type { ActionType, ObjectType } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";
import { safeVariableIdSegment } from "../model/runtimeOutputs";
import {
  reconcileWorkshopObjectSelectionVariables
} from "../model/objectSelectionVariables";
import {
  isWorkshopActionOutputVariable,
  workshopActionPrimaryObjectTypeId
} from "../workshopScope";
import { widgetPalette } from "../workshopConfig";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WidgetKind
} from "../workshopTypes";

type WorkshopI18n = ReturnType<typeof useI18n>;

interface GeneratedVariableControllerOptions {
  actions: ActionType[];
  i18n: WorkshopI18n;
  isDocumentChunkObjectType: (objectType: ObjectType) => boolean;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  selectedWidgetInstance: PlacedWidget | null;
}

export function useWorkshopGeneratedVariableController({
  actions,
  i18n,
  isDocumentChunkObjectType,
  objectTypes,
  objectVariables,
  placedWidgets,
  selectedWidgetInstance
}: GeneratedVariableControllerOptions) {
  const actionById = useMemo(
    () => new Map(actions.map((action) => [action.id, action])),
    [actions]
  );

  function actionOutputVariableName(index: number, producerKind: WidgetKind): string {
    return i18n.t(
      producerKind === "buttonGroup"
        ? "workshop.buttonGroup.outputVariableName"
        : "workshop.actionForm.outputVariableName",
      { count: i18n.number(index) }
    );
  }

  function objectSelectionActiveObjectVariableName(index: number): string {
    return i18n.t("workshop.inspector.objectListActiveObject", { count: i18n.number(index) });
  }

  function nextObjectSetVariableName(): string {
    if (!selectedWidgetInstance) {
      return i18n.t("workshop.objectSetDefinition.defaultName", {
        count: i18n.number(objectVariables.length + 1)
      });
    }
    const widgetDefinition = widgetPalette.find((widget) => widget.id === selectedWidgetInstance.kind);
    const widgetIndex = placedWidgets.slice(0, placedWidgets.indexOf(selectedWidgetInstance) + 1)
      .filter((widget) => widget.kind === selectedWidgetInstance.kind)
      .length;
    return i18n.t("workshop.objectSetDefinition.widgetObjectSetName", {
      widget: widgetDefinition ? i18n.t(widgetDefinition.labelKey) : selectedWidgetInstance.kind,
      count: i18n.number(widgetIndex || 1)
    });
  }

  function createActionOutputVariable(
    producerWidgetId: string,
    actionOutputIndex: number,
    objectTypeId: string,
    producerKind: WidgetKind = "actionForm"
  ): ObjectSetVariable {
    return {
      id: `var-output-${safeVariableIdSegment(producerWidgetId)}`,
      objectTypeId,
      name: actionOutputVariableName(actionOutputIndex, producerKind),
      source: "action_output",
      producerWidgetId,
      defaultValue: "empty_object_set"
    };
  }

  function isActionOutputWidget(kind: WidgetKind): boolean {
    return kind === "actionForm" || kind === "buttonGroup";
  }

  function preferredDocumentChunkObjectType(): ObjectType | null {
    const candidates = [
      ...objectTypes.filter(isDocumentChunkObjectType),
      ...objectTypes.filter((objectType) =>
        objectType.properties.some((property) => property.id.toLocaleLowerCase() === "embedding")
      )
    ];
    return candidates.find((objectType, index) =>
      candidates.findIndex((candidate) => candidate.id === objectType.id) === index
    ) ?? null;
  }

  function reconcileActionOutputVariables(
    widgets: PlacedWidget[],
    variables: ObjectSetVariable[]
  ): { widgets: PlacedWidget[]; variables: ObjectSetVariable[]; changed: boolean } {
    let changed = false;
    const variableById = new Map(variables.map((variable) => [variable.id, variable]));
    const actionOutputs: ObjectSetVariable[] = [];
    const nextWidgets = widgets.map((widget) => {
      if (!isActionOutputWidget(widget.kind)) return widget;
      const inputVariable = widget.variableId ? variableById.get(widget.variableId) : undefined;
      const actionOutputIndex = widgets.slice(0, widgets.indexOf(widget) + 1)
        .filter((candidate) => isActionOutputWidget(candidate.kind))
        .length;
      const action = widget.actionId ? actionById.get(widget.actionId) ?? null : null;
      const outputObjectTypeId = workshopActionPrimaryObjectTypeId(action) ?? inputVariable?.objectTypeId;
      if (!outputObjectTypeId) return widget;
      const existingOutput = widget.outputVariableId ? variableById.get(widget.outputVariableId) : undefined;
      const outputVariable = existingOutput && isWorkshopActionOutputVariable(existingOutput)
        ? {
            ...existingOutput,
            name: actionOutputVariableName(actionOutputIndex, widget.kind),
            objectTypeId: outputObjectTypeId,
            producerWidgetId: existingOutput.producerWidgetId ?? widget.id,
            defaultValue: existingOutput.defaultValue ?? "empty_object_set"
          }
        : createActionOutputVariable(widget.id, actionOutputIndex, outputObjectTypeId, widget.kind);
      actionOutputs.push(outputVariable);
      if (widget.outputVariableId !== outputVariable.id) {
        changed = true;
        return { ...widget, outputVariableId: outputVariable.id };
      }
      return widget;
    });
    const nextVariables = [
      ...variables.filter((variable) => !isWorkshopActionOutputVariable(variable)),
      ...actionOutputs.filter((variable, index) =>
        actionOutputs.findIndex((candidate) => candidate.id === variable.id) === index
      )
    ];
    if (nextVariables.length !== variables.length) changed = true;
    if (!changed) {
      for (const variable of nextVariables) {
        const previous = variableById.get(variable.id);
        if (!previous
          || previous.objectTypeId !== variable.objectTypeId
          || previous.name !== variable.name
          || previous.producerWidgetId !== variable.producerWidgetId
          || previous.defaultValue !== variable.defaultValue
          || previous.source !== variable.source) {
          changed = true;
          break;
        }
      }
    }
    return { widgets: nextWidgets, variables: nextVariables, changed };
  }

  function reconcileGeneratedObjectVariables(
    widgets: PlacedWidget[],
    variables: ObjectSetVariable[]
  ): { widgets: PlacedWidget[]; variables: ObjectSetVariable[]; changed: boolean } {
    const activeObjects = reconcileWorkshopObjectSelectionVariables({
      activeVariableName: objectSelectionActiveObjectVariableName,
      variables,
      widgets
    });
    const actionOutputs = reconcileActionOutputVariables(activeObjects.widgets, activeObjects.variables);
    return {
      widgets: actionOutputs.widgets,
      variables: actionOutputs.variables,
      changed: activeObjects.changed || actionOutputs.changed
    };
  }

  return {
    createActionOutputVariable,
    isActionOutputWidget,
    nextObjectSetVariableName,
    objectSelectionActiveObjectVariableName,
    preferredDocumentChunkObjectType,
    reconcileGeneratedObjectVariables
  };
}
