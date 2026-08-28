import type {
  ActionFormSectionDefinition,
  ActionSubmissionConditionDefinition
} from "#shared/actions";
import type { ActionParameter, ActionType } from "./types";

export interface ResolvedActionFormSection {
  definition?: ActionFormSectionDefinition;
  id: string;
  title?: string;
  description?: string;
  columns: 1 | 2;
  parameters: ActionParameter[];
  secondColumnParameterIds: string[];
  collapsible: boolean;
  initiallyCollapsed: boolean;
}

export function resolvedActionFormSections(
  action: ActionType,
  values: Record<string, unknown>
): ResolvedActionFormSection[] {
  const ordered = orderedVisibleParameters(action);
  const byId = new Map(ordered.map((parameter) => [parameter.id, parameter]));
  const configured = action.form?.sections ?? [];
  if (!configured.length) {
    return [{
      id: "__default",
      columns: 1,
      parameters: ordered,
      secondColumnParameterIds: [],
      collapsible: false,
      initiallyCollapsed: false
    }];
  }

  const assigned = new Set(configured.flatMap((section) => section.parameterIds));
  const resolved = configured.flatMap((section): ResolvedActionFormSection[] => {
    const presentation = actionFormSectionPresentation(section, values);
    if (presentation.visibility === "hidden") return [];
    return [{
      definition: section,
      id: section.id,
      title: section.title,
      description: section.description,
      columns: section.columns,
      parameters: section.parameterIds
        .map((parameterId) => byId.get(parameterId))
        .filter((parameter): parameter is ActionParameter => Boolean(parameter)),
      secondColumnParameterIds: section.columns === 2 ? section.secondColumnParameterIds ?? [] : [],
      collapsible: section.collapsible === true,
      initiallyCollapsed: presentation.collapsed
    }];
  });
  const unassigned = ordered.filter((parameter) => !assigned.has(parameter.id));
  if (unassigned.length) {
    resolved.push({
      id: "__unassigned",
      columns: 1,
      parameters: unassigned,
      secondColumnParameterIds: [],
      collapsible: false,
      initiallyCollapsed: false
    });
  }
  return resolved;
}

export function actionFormSectionPresentation(
  section: ActionFormSectionDefinition,
  values: Record<string, unknown>
): { visibility: "visible" | "hidden"; collapsed: boolean } {
  let visibility = section.visibility ?? "visible";
  let collapsed = section.initiallyCollapsed === true;
  for (const override of section.overrides ?? []) {
    if (!evaluateCondition(override.condition, values)) continue;
    if (override.visibility) visibility = override.visibility;
    if (typeof override.collapsed === "boolean") collapsed = override.collapsed;
  }
  return { visibility, collapsed };
}

function orderedVisibleParameters(action: ActionType): ActionParameter[] {
  const parameters = action.parameters ?? [];
  const byId = new Map(parameters.map((parameter) => [parameter.id, parameter]));
  const configuredOrder = action.form?.contentOrder ?? action.formContentOrder ?? [];
  return [
    ...configuredOrder
      .map((id) => byId.get(id))
      .filter((parameter): parameter is ActionParameter => Boolean(parameter)),
    ...parameters.filter((parameter) => !configuredOrder.includes(parameter.id))
  ].filter((parameter) => parameter.visibility !== "hidden");
}

function evaluateCondition(
  condition: ActionSubmissionConditionDefinition,
  values: Record<string, unknown>
): boolean {
  const left = resolveValue(condition.left, values);
  const right = resolveValue(condition.right, values);
  if (left === undefined || right === undefined) return false;
  switch (condition.operator) {
    case "is":
      return equalValue(left, right);
    case "is_not":
      return !equalValue(left, right);
    case "includes":
      return arrayValue(left).some((value) => equalValue(value, right));
    case "includes_any":
      return arrayValue(left).some((leftValue) =>
        arrayValue(right).some((rightValue) => equalValue(leftValue, rightValue))
      );
    case "less_than":
      return comparableNumber(left) < comparableNumber(right);
    case "less_than_or_equal":
      return comparableNumber(left) <= comparableNumber(right);
    case "greater_than":
      return comparableNumber(left) > comparableNumber(right);
    case "greater_than_or_equal":
      return comparableNumber(left) >= comparableNumber(right);
    case "matches":
      try {
        return new RegExp(String(right)).test(String(left));
      } catch {
        return false;
      }
  }
}

function resolveValue(
  definition: ActionSubmissionConditionDefinition["left"],
  values: Record<string, unknown>
): unknown {
  if (definition.source === "static") return definition.value;
  if (definition.source !== "parameter" || !definition.parameterId) return undefined;
  const parameter = values[definition.parameterId];
  if (!definition.propertyId || !isRecord(parameter)) return parameter;
  const properties = isRecord(parameter.properties) ? parameter.properties : parameter;
  return properties[definition.propertyId];
}

function equalValue(left: unknown, right: unknown): boolean {
  return typeof left === "number" && typeof right === "number"
    ? left === right
    : String(left) === String(right);
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function comparableNumber(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : Number.NaN;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
