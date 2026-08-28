import type { Dispatch, SetStateAction } from "react";
import type { ActionType, Selection } from "../../../shared/types";
import { runWorkshopWidget } from "../clients/workshopClient";
import type { WorkshopResourceBinding } from "../model";
import { actionFormInputValues } from "../model/actionRuntime";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopActionObjectContext,
  WorkshopActionFormValues,
  WorkshopActionSubmitStatus,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObject
} from "../workshopTypes";

type ReconcileGeneratedObjectVariables = (
  widgets: PlacedWidget[],
  variables: ObjectSetVariable[]
) => {
  changed: boolean;
  variables: ObjectSetVariable[];
  widgets: PlacedWidget[];
};

type ScopeCheck = (scope: { projectId: string; resourceId?: string | null; draftId?: string | null }) => boolean;

export function useWorkshopActionFormController({
  activeDraftBinding,
  activeDraftId,
  activeProjectId,
  activeWorkshopBinding,
  isCurrentWorkshopScope,
  objectVariables,
  onActionSuccess,
  onSelect,
  placedWidgets,
  reconcileGeneratedObjectVariables,
  setActionFormValues,
  setActionSubmitStatus,
  setActiveVariableId,
  setObjectVariables,
  setOutputObjectSets,
  setPlacedWidgets
}: {
  activeDraftBinding: WorkshopResourceBinding | null;
  activeDraftId: string;
  activeProjectId: string;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  isCurrentWorkshopScope: ScopeCheck;
  objectVariables: ObjectSetVariable[];
  onActionSuccess: (widget: PlacedWidget) => void;
  onSelect: (selection: Selection) => void;
  placedWidgets: PlacedWidget[];
  reconcileGeneratedObjectVariables: ReconcileGeneratedObjectVariables;
  setActionFormValues: Dispatch<SetStateAction<WorkshopActionFormValues>>;
  setActionSubmitStatus: Dispatch<SetStateAction<Record<string, WorkshopActionSubmitStatus>>>;
  setActiveVariableId: Dispatch<SetStateAction<string | null>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setOutputObjectSets: Dispatch<SetStateAction<WorkshopOutputObjectSets>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
}) {
  function updateActionFormValue(widgetId: string, parameterId: string, value: string) {
    setActionFormValues((current) => ({
      ...current,
      [widgetId]: {
        ...(current[widgetId] ?? {}),
        [parameterId]: value
      }
    }));
    setActionSubmitStatus((current) => {
      if (!current[widgetId] || current[widgetId] === "submitting") return current;
      return { ...current, [widgetId]: "idle" };
    });
  }

  function actionFormOutputVariable(widget: PlacedWidget): ObjectSetVariable | null {
    let outputVariable = widget.outputVariableId
      ? objectVariables.find((variable) => variable.id === widget.outputVariableId) ?? null
      : null;
    if (outputVariable) return outputVariable;
    const reconciled = reconcileGeneratedObjectVariables(placedWidgets, objectVariables);
    if (reconciled.changed) {
      setPlacedWidgets(reconciled.widgets);
      setObjectVariables(reconciled.variables);
    }
    const reconciledWidget = reconciled.widgets.find((candidate) => candidate.id === widget.id);
    outputVariable = reconciledWidget?.outputVariableId
      ? reconciled.variables.find((variable) => variable.id === reconciledWidget.outputVariableId) ?? null
      : null;
    return outputVariable;
  }

  async function submitActionForm(
    widget: PlacedWidget,
    action: ActionType,
    submittedValues: Record<string, string>,
    currentObject?: WorkshopActionObjectContext
  ) {
    const requestScope = {
      projectId: activeProjectId,
      resourceId: activeWorkshopBinding?.resourceId ?? activeDraftBinding?.resourceId ?? null,
      draftId: activeDraftId ?? null
    };
    const values = actionFormInputValues(widget, action, submittedValues);
    const missingRequired = (action.parameters ?? []).some((parameter) =>
      parameter.required
      && !parameter.defaultValue
      && !String(values[parameter.id] ?? "").trim()
    );
    if (missingRequired) {
      setActionSubmitStatus((current) => ({ ...current, [widget.id]: "error" }));
      return;
    }
    const outputVariable = widget.kind === "map" ? null : actionFormOutputVariable(widget);
    if (!outputVariable && widget.kind !== "map") {
      setActionSubmitStatus((current) => ({ ...current, [widget.id]: "error" }));
      return;
    }
    setActionSubmitStatus((current) => ({ ...current, [widget.id]: "submitting" }));
    try {
      const runBinding = activeWorkshopBinding ?? activeDraftBinding;
      if (!runBinding) throw new Error("Workshop action runs require a project resource binding.");
      const runResponse = await runWorkshopWidget({
        binding: runBinding,
        draftId: activeDraftId ?? "default",
        widgetId: widget.id,
        actionId: action.id,
        input: values,
        ...(currentObject ? { currentObject } : {})
      });
      if (!isCurrentWorkshopScope(requestScope)) return;
      const runtimeObject: WorkshopRuntimeObject = runResponse.runtimeObject;
      const logicRun = runResponse.logicRun;
      const proposal = runResponse.proposal;
      if (outputVariable) {
        setOutputObjectSets((current) => ({
          ...current,
          [outputVariable.id]: [runtimeObject]
        }));
        setActiveVariableId(outputVariable.id);
      }
      setActionSubmitStatus((current) => ({ ...current, [widget.id]: "submitted" }));
      onActionSuccess(widget);
      if (outputVariable) {
        onSelect({
          type: "workshopObjectSetVariable",
          id: outputVariable.id,
          payload: {
            variable: outputVariable,
            action,
            runtimeObject,
            logicRun,
            proposal
          }
        });
      }
    } catch {
      if (isCurrentWorkshopScope(requestScope)) {
        setActionSubmitStatus((current) => ({ ...current, [widget.id]: "error" }));
      }
    }
  }

  return {
    submitActionForm,
    updateActionFormValue
  };
}
