import type { LogicFunctionRunResponse } from "#shared/logic";
import type { ActionParameter, ActionType } from "../../../shared/types";
import type {
  PlacedWidget,
  WorkshopActionObjectContext,
  WorkshopRuntimeObject
} from "../workshopTypes";
import { addRuntimeProperty, flattenRuntimeOutputs } from "./runtimeOutputs";

export function actionFormInputValues(
  widget: PlacedWidget,
  action: ActionType,
  submittedValues: Record<string, string>
): Record<string, string> {
  const values: Record<string, string> = {};
  (action.parameters ?? []).forEach((parameter) => {
    values[parameter.id] = actionFormParameterValue(parameter, submittedValues, widget.parameterDefaults);
  });
  Object.entries(submittedValues).forEach(([parameterId, value]) => {
    if (values[parameterId] === undefined) values[parameterId] = value;
  });
  return values;
}

export function actionFormVisibleParameters(action: ActionType): ActionParameter[] {
  const byId = new Map((action.parameters ?? []).map((parameter) => [parameter.id, parameter]));
  const configuredOrder = action.form?.contentOrder ?? action.formContentOrder ?? [];
  const ordered = [
    ...configuredOrder.map((id) => byId.get(id)).filter((parameter): parameter is ActionParameter => Boolean(parameter)),
    ...(action.parameters ?? []).filter((parameter) => !configuredOrder.includes(parameter.id))
  ];
  return ordered.filter((parameter) => parameter.visibility !== "hidden");
}

export function actionFormHasMissingRequiredValues(
  action: ActionType,
  values: Record<string, string>
): boolean {
  return (action.parameters ?? []).some((parameter) =>
    parameter.required
    && !parameter.defaultValue
    && !String(values[parameter.id] ?? "").trim()
  );
}

export function workshopActionCurrentObject(
  widget: PlacedWidget,
  placedWidgets: PlacedWidget[],
  activeObjectSelections: Record<string, string>,
  runtimeObjects: WorkshopRuntimeObject[]
): WorkshopActionObjectContext | undefined {
  const selectedObjectId = activeObjectSelections[widget.id]
    ?? placedWidgets
      .filter((candidate) => candidate.variableId && candidate.variableId === widget.variableId)
      .map((candidate) => activeObjectSelections[candidate.id])
      .find((objectId): objectId is string => Boolean(objectId));
  const current = runtimeObjects.find((candidate) => candidate.id === selectedObjectId)
    ?? runtimeObjects[0];
  return current
    ? { objectId: current.id, objectTypeId: current.objectTypeId }
    : undefined;
}

export function actionFormParameterValue(
  parameter: ActionParameter,
  submittedValues: Record<string, string>,
  localDefaults?: Record<string, string>
): string {
  const globalDefault = parameter.defaultValue?.kind === "static"
    ? String(parameter.defaultValue.value ?? "")
    : "";
  return submittedValues[parameter.id] ?? localDefaults?.[parameter.id] ?? globalDefault;
}

export function actionFormRuntimeProperties(
  action: ActionType,
  values: Record<string, string>,
  run?: LogicFunctionRunResponse["run"]
): Record<string, string> {
  const properties: Record<string, string> = {};
  const parameterIds = new Set<string>();
  (action.parameters ?? []).forEach((parameter) => {
    parameterIds.add(parameter.id);
    addRuntimeProperty(properties, parameter.label ?? parameter.id, values[parameter.id] ?? "");
  });
  Object.entries(values).forEach(([parameterId, value]) => {
    if (!parameterIds.has(parameterId)) addRuntimeProperty(properties, parameterId, value);
  });
  if (run?.outputs) flattenRuntimeOutputs(run.outputs, properties);
  if (run?.runId) addRuntimeProperty(properties, "Run ID", run.runId);
  if (run?.status) addRuntimeProperty(properties, "Run status", run.status);
  return properties;
}
