import type {
  ActionParameterOverrideDefinition,
  ActionSubmissionConditionDefinition,
  ActionSubmissionCriteriaDefinition,
  ActionSubmissionCriteriaNodeDefinition,
  ActionSubmissionGroupDefinition
} from "#shared/actions";
import { actionParameterOverrideRoot, actionSubmissionCriteriaRoot } from "#shared/actions";
import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";

export interface ActionSubmissionCriteriaEvaluation {
  ok: boolean;
  failedConditionIds: string[];
  message?: string;
}

export function evaluateActionSubmissionCriteria(input: {
  criteria?: ActionSubmissionCriteriaDefinition;
  parameters?: Record<string, unknown>;
  principal?: PlatformObjectSetPrincipal;
  organizationId?: string;
  executionContext?: { ontologyScenario: boolean };
}): ActionSubmissionCriteriaEvaluation {
  const criteria = input.criteria;
  if (!criteria) return { ok: true, failedConditionIds: [] };
  if (criteria.version !== "expression-v1" && !criteria.conditions.length) {
    return { ok: true, failedConditionIds: [] };
  }
  const result = evaluateGroup(actionSubmissionCriteriaRoot(criteria), input, true);
  return {
    ok: result.passed,
    failedConditionIds: result.passed ? [] : [...new Set(result.failedConditionIds)],
    ...(result.passed ? {} : {
      message: [...new Set(result.failureMessages.filter(Boolean))].join(" ")
        || criteria.failureMessage
        || "Action submission criteria were not met."
    })
  };
}

export function evaluateActionSubmissionCondition(
  condition: ActionSubmissionConditionDefinition,
  context: {
    parameters?: Record<string, unknown>;
    principal?: PlatformObjectSetPrincipal;
    organizationId?: string;
    executionContext?: { ontologyScenario: boolean };
  }
): boolean {
  const left = resolveValue(condition.left, context);
  const right = resolveValue(condition.right, context);
  if (left === undefined || right === undefined) return false;
  switch (condition.operator) {
    case "is":
      return equalValue(left, right);
    case "is_not":
      return !equalValue(left, right);
    case "includes":
      return arrayValue(left).some((value) => equalValue(value, right));
    case "includes_any":
      return arrayValue(left).some((leftValue) => arrayValue(right).some((rightValue) => equalValue(leftValue, rightValue)));
    case "less_than":
      return comparableNumber(left) < comparableNumber(right);
    case "less_than_or_equal":
      return comparableNumber(left) <= comparableNumber(right);
    case "greater_than":
      return comparableNumber(left) > comparableNumber(right);
    case "greater_than_or_equal":
      return comparableNumber(left) >= comparableNumber(right);
    case "matches":
      return safePattern(right)?.test(String(left)) ?? false;
  }
}

export function evaluateActionParameterOverride(
  override: ActionParameterOverrideDefinition,
  context: Parameters<typeof evaluateActionSubmissionCondition>[1]
): boolean {
  return evaluateGroup(actionParameterOverrideRoot(override), context, false).passed;
}

function resolveValue(
  definition: ActionSubmissionConditionDefinition["left"],
  context: {
    parameters?: Record<string, unknown>;
    principal?: PlatformObjectSetPrincipal;
    organizationId?: string;
    executionContext?: { ontologyScenario: boolean };
  }
): unknown {
  if (definition.source === "static") return definition.value;
  if (definition.source === "execution_context") {
    return definition.executionContextAttribute === "ontology_scenario"
      ? context.executionContext?.ontologyScenario
      : undefined;
  }
  if (definition.source === "current_user") {
    if (definition.userAttribute === "group_ids") return context.principal?.groups;
    if (definition.userAttribute === "organization") return context.organizationId;
    if (!definition.userAttribute || definition.userAttribute === "id") return context.principal?.id;
    return undefined;
  }
  const parameter = definition.parameterId ? context.parameters?.[definition.parameterId] : undefined;
  if (!definition.propertyId) return parameter;
  if (!isRecord(parameter)) return undefined;
  const properties = isRecord(parameter.properties) ? parameter.properties : parameter;
  return properties[definition.propertyId];
}

interface NodeEvaluation {
  passed: boolean;
  failedConditionIds: string[];
  failureMessages: string[];
  leafConditionIds: string[];
}

function evaluateGroup(
  group: ActionSubmissionGroupDefinition,
  context: Parameters<typeof evaluateActionSubmissionCondition>[1],
  root: boolean
): NodeEvaluation {
  if (!group.children.length) {
    return {
      passed: root,
      failedConditionIds: [],
      failureMessages: root ? [] : [group.failureMessage],
      leafConditionIds: []
    };
  }
  const children = group.children.map((node) => evaluateNode(node, context));
  const passed = group.operator === "all"
    ? children.every((child) => child.passed)
    : group.operator === "any"
      ? children.some((child) => child.passed)
      : children.every((child) => !child.passed);
  if (passed) {
    return {
      passed: true,
      failedConditionIds: [],
      failureMessages: [group.failureMessage],
      leafConditionIds: children.flatMap((child) => child.leafConditionIds)
    };
  }
  const responsible = group.operator === "none"
    ? children.filter((child) => child.passed)
    : children.filter((child) => !child.passed);
  const childMessages = responsible.flatMap((child) => child.failureMessages).filter(Boolean);
  return {
    passed: false,
    failedConditionIds: responsible.flatMap((child) => (
      child.failedConditionIds.length ? child.failedConditionIds : child.leafConditionIds
    )),
    failureMessages: root
      ? childMessages.length ? childMessages : [group.failureMessage]
      : [group.failureMessage || childMessages.join(" ")],
    leafConditionIds: children.flatMap((child) => child.leafConditionIds)
  };
}

function evaluateNode(
  node: ActionSubmissionCriteriaNodeDefinition,
  context: Parameters<typeof evaluateActionSubmissionCondition>[1]
): NodeEvaluation {
  if (node.kind === "group") return evaluateGroup(node, context, false);
  const passed = evaluateActionSubmissionCondition(node.condition, context);
  return {
    passed,
    failedConditionIds: passed ? [] : [node.condition.id],
    failureMessages: [node.failureMessage],
    leafConditionIds: [node.condition.id]
  };
}

function equalValue(left: unknown, right: unknown): boolean {
  if (typeof left === "number" && typeof right === "number") return left === right;
  if (typeof left === "boolean" && typeof right === "boolean") return left === right;
  return String(left) === String(right);
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function comparableNumber(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : Number.NaN;
}

function safePattern(value: unknown): RegExp | undefined {
  try {
    return new RegExp(String(value));
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
