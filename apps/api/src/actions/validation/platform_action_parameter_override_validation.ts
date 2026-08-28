import {
  actionParameterOverrideConditions,
  actionParameterOverrideRoot,
  type ActionParameterConstraintsDefinition,
  type ActionSubmissionCriteriaNodeDefinition,
  type ActionTypeDefinition
} from "#shared/actions";
import type {
  PlatformActionRegistryValidationField,
  PlatformActionRegistryValidationIssue
} from "./platform_action_registry_validation.js";
import { validatePlatformActionSubmissionCondition } from "./platform_action_submission_criteria_validation.js";

const MAX_OVERRIDE_EXPRESSION_DEPTH = 8;
const MAX_OVERRIDE_EXPRESSION_NODES = 200;

export function validatePlatformActionParameterOverride(
  actionType: ActionTypeDefinition,
  parameter: ActionTypeDefinition["parameters"][number],
  override: NonNullable<ActionTypeDefinition["parameters"][number]["overrides"]>[number],
  parametersById: ReadonlyMap<string, ActionTypeDefinition["parameters"][number]>,
  parameterIndexes: ReadonlyMap<string, number>
): PlatformActionRegistryValidationIssue[] {
  const issues: PlatformActionRegistryValidationIssue[] = [];
  issues.push(...validatePlatformActionParameterConstraints(
    actionType,
    parameter,
    override.constraints,
    override.id
  ));
  if (override.version !== "expression-v1") {
    issues.push(overrideIssue(
      "error",
      override.id,
      `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} must use expression-v1.`,
      actionType.id
    ));
  }
  const root = actionParameterOverrideRoot(override);
  const nodeIds = new Set<string>();
  let nodeCount = 0;
  const visit = (node: ActionSubmissionCriteriaNodeDefinition, depth: number) => {
    nodeCount += 1;
    const nodeId = node.kind === "condition" ? node.condition.id : node.id;
    if (!nodeId.trim()) {
      issues.push(overrideIssue("error", override.id, `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} contains a node without an id.`, actionType.id));
    } else if (nodeIds.has(nodeId)) {
      issues.push(overrideIssue("error", nodeId, `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} contains duplicate node id ${nodeId}.`, actionType.id));
    }
    nodeIds.add(nodeId);
    if (depth > MAX_OVERRIDE_EXPRESSION_DEPTH) {
      issues.push(overrideIssue("error", nodeId, `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} exceeds the maximum nesting depth of ${MAX_OVERRIDE_EXPRESSION_DEPTH}.`, actionType.id));
    }
    if (node.kind === "group") {
      if (!node.children.length) {
        issues.push(overrideIssue("error", node.id, `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} group ${node.id} must contain at least one condition.`, actionType.id));
      }
      node.children.forEach((child) => visit(child, depth + 1));
      return;
    }
    for (const conditionIssue of validatePlatformActionSubmissionCondition(actionType, node.condition)) {
      issues.push(overrideIssue(conditionIssue.severity, conditionIssue.value, conditionIssue.message, actionType.id));
    }
    for (const value of [node.condition.left, node.condition.right]) {
      if (value.source !== "parameter") continue;
      const referencedParameter = value.parameterId ? parametersById.get(value.parameterId) : undefined;
      if (!referencedParameter) {
        issues.push(overrideIssue(
          "error",
          value.parameterId ?? override.id,
          `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} references an unknown condition parameter.`,
          actionType.id
        ));
      } else if (parameterIndexes.get(referencedParameter.id)! >= parameterIndexes.get(parameter.id)!) {
        issues.push(overrideIssue(
          "error",
          referencedParameter.id,
          `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} may reference only parameters above it in the form order.`,
          actionType.id
        ));
      }
    }
  };
  visit(root, 0);
  if (nodeCount > MAX_OVERRIDE_EXPRESSION_NODES) {
    issues.push(overrideIssue(
      "error",
      override.id,
      `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} contains ${nodeCount} nodes, exceeding the ${MAX_OVERRIDE_EXPRESSION_NODES} node limit.`,
      actionType.id
    ));
  }
  const conditionIds = actionParameterOverrideConditions(override).map((condition) => condition.id);
  if (new Set(conditionIds).size !== conditionIds.length) {
    issues.push(overrideIssue("error", override.id, `ActionType ${actionType.id} parameter ${parameter.id} override ${override.id} condition ids must be unique.`, actionType.id));
  }
  return issues;
}

export function validatePlatformActionParameterConstraints(
  actionType: ActionTypeDefinition,
  parameter: ActionTypeDefinition["parameters"][number],
  constraints: ActionParameterConstraintsDefinition | undefined,
  overrideId?: string
): PlatformActionRegistryValidationIssue[] {
  if (!constraints) return [];
  const issues: PlatformActionRegistryValidationIssue[] = [];
  const owner = overrideId ? ` override ${overrideId}` : "";
  const prefix = `ActionType ${actionType.id} parameter ${parameter.id}${owner}`;
  for (const [name, value] of Object.entries(constraints)) {
    if (name === "pattern" || name === "allowedValues") continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} constraint ${name} must be a finite number.`, actionType.id));
    }
  }
  for (const name of ["minLength", "maxLength", "minItems", "maxItems"] as const) {
    const value = constraints[name];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} constraint ${name} must be a non-negative integer.`, actionType.id));
    }
  }
  for (const [minimum, maximum] of [["min", "max"], ["minLength", "maxLength"], ["minItems", "maxItems"]] as const) {
    const min = constraints[minimum];
    const max = constraints[maximum];
    if (min !== undefined && max !== undefined && min > max) {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} constraint ${minimum} cannot exceed ${maximum}.`, actionType.id));
    }
  }
  if ((constraints.min !== undefined || constraints.max !== undefined) && parameter.type !== "number") {
    issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} numeric range constraints require a number parameter.`, actionType.id));
  }
  if ((constraints.minLength !== undefined || constraints.maxLength !== undefined || constraints.pattern !== undefined)
    && parameter.type !== "string" && parameter.type !== "enum") {
    issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} text constraints require a string or enum parameter.`, actionType.id));
  }
  const supportsItemConstraints = parameter.type === "array"
    || parameter.type === "object_ref"
    || parameter.type === "interface_ref"
    || parameter.inputMode === "multiple_choice"
    || parameter.allowMultiple === true;
  if ((constraints.minItems !== undefined || constraints.maxItems !== undefined) && !supportsItemConstraints) {
    issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} item-count constraints require a list-capable parameter.`, actionType.id));
  }
  if (constraints.pattern !== undefined) {
    try {
      new RegExp(constraints.pattern);
    } catch {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} pattern constraint is not a valid regular expression.`, actionType.id));
    }
  }
  if (constraints.allowedValues) {
    if (parameter.type !== "string" && parameter.type !== "enum") {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} allowed values require a string or enum parameter.`, actionType.id));
    }
    const normalized = constraints.allowedValues.map((value) => value.trim()).filter(Boolean);
    if (!normalized.length || new Set(normalized).size !== normalized.length) {
      issues.push(overrideIssue("error", overrideId ?? parameter.id, `${prefix} allowed values must be non-empty and unique.`, actionType.id));
    }
  }
  return issues;
}

function overrideIssue(
  severity: PlatformActionRegistryValidationIssue["severity"],
  value: string,
  message: string,
  actionTypeId: string
): PlatformActionRegistryValidationIssue {
  const field: PlatformActionRegistryValidationField = "parameters";
  return { severity, field, value, actionTypeId, message };
}
