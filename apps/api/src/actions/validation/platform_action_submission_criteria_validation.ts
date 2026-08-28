import {
  actionSubmissionCriteriaConditions,
  actionSubmissionCriteriaRoot,
  type ActionSubmissionConditionDefinition,
  type ActionSubmissionCriteriaNodeDefinition,
  type ActionSubmissionValueDefinition,
  type ActionTypeDefinition
} from "#shared/actions";

export interface ActionSubmissionCriteriaDefinitionIssue {
  severity: "error" | "warning";
  value: string;
  message: string;
}

const MAX_EXPRESSION_DEPTH = 8;
const MAX_EXPRESSION_NODES = 200;

export function validatePlatformActionSubmissionCriteria(
  actionType: ActionTypeDefinition
): ActionSubmissionCriteriaDefinitionIssue[] {
  const criteria = actionType.submissionCriteria;
  if (!criteria) return [];
  const issues: ActionSubmissionCriteriaDefinitionIssue[] = [];
  if (criteria.version !== "expression-v1") {
    issues.push({
      severity: "warning",
      value: actionType.id,
      message: `ActionType ${actionType.id} uses flat submission criteria; republish it on expression-v1 before adding new conditions.`
    });
  }
  const root = actionSubmissionCriteriaRoot(criteria);
  const nodeIds = new Set<string>();
  let nodeCount = 0;
  const visit = (node: ActionSubmissionCriteriaNodeDefinition, depth: number, rootChild: boolean) => {
    nodeCount += 1;
    if (depth > MAX_EXPRESSION_DEPTH) {
      issues.push(error(nodeId(node), `ActionType ${actionType.id} submission criteria exceed the maximum nesting depth of ${MAX_EXPRESSION_DEPTH}.`));
    }
    const id = nodeId(node);
    if (!id.trim()) issues.push(error(id, `ActionType ${actionType.id} submission criteria contain a node without an id.`));
    else if (nodeIds.has(id)) issues.push(error(id, `ActionType ${actionType.id} submission criteria contain duplicate node id ${id}.`));
    nodeIds.add(id);
    if (rootChild && !node.failureMessage.trim()) {
      issues.push(error(id, `ActionType ${actionType.id} root submission criterion ${id} requires a user-facing failure message.`));
    }
    if (node.kind === "condition") {
      issues.push(...validatePlatformActionSubmissionCondition(actionType, node.condition));
      return;
    }
    if (!node.children.length) {
      issues.push(error(node.id, `ActionType ${actionType.id} submission criteria group ${node.id} must contain at least one child.`));
    }
    node.children.forEach((child) => visit(child, depth + 1, false));
  };
  root.children.forEach((node) => visit(node, 1, true));
  if (nodeCount > MAX_EXPRESSION_NODES) {
    issues.push(error(root.id, `ActionType ${actionType.id} submission criteria contain ${nodeCount} nodes, exceeding the ${MAX_EXPRESSION_NODES} node limit.`));
  }
  const conditionIds = actionSubmissionCriteriaConditions(criteria).map((condition) => condition.id);
  if (new Set(conditionIds).size !== conditionIds.length) {
    issues.push(error(actionType.id, `ActionType ${actionType.id} submission criteria condition ids must be unique across the expression tree.`));
  }
  return issues;
}

export function validatePlatformActionSubmissionCondition(
  actionType: ActionTypeDefinition,
  condition: ActionSubmissionConditionDefinition
): ActionSubmissionCriteriaDefinitionIssue[] {
  const issues: ActionSubmissionCriteriaDefinitionIssue[] = [];
  for (const [side, value] of [["left", condition.left], ["right", condition.right]] as const) {
    issues.push(...validateValue(actionType, condition.id, side, value));
  }
  if (condition.left.source === "static") {
    issues.push(error(condition.id, `ActionType ${actionType.id} submission condition ${condition.id} cannot use a static left operand.`));
  }
  if (condition.left.source === "execution_context"
    && condition.operator !== "is"
    && condition.operator !== "is_not") {
    issues.push(error(condition.id, `ActionType ${actionType.id} execution-context condition ${condition.id} supports only is or is_not.`));
  }
  if (condition.operator === "matches" && condition.right.source === "static") {
    try {
      new RegExp(String(condition.right.value));
    } catch {
      issues.push(error(condition.id, `ActionType ${actionType.id} submission condition ${condition.id} contains an invalid regular expression.`));
    }
  }
  if (condition.operator === "is_not"
    && condition.left.source === "current_user"
    && (condition.left.userAttribute === "group_ids" || condition.left.userAttribute === "organization")) {
    issues.push(error(
      condition.id,
      `ActionType ${actionType.id} submission condition ${condition.id} must not grant access through a negative group or organization membership check.`
    ));
  }
  return issues;
}

function validateValue(
  actionType: ActionTypeDefinition,
  conditionId: string,
  side: "left" | "right",
  value: ActionSubmissionValueDefinition
): ActionSubmissionCriteriaDefinitionIssue[] {
  if (value.source === "parameter") {
    if (!value.parameterId || !actionType.parameters.some((parameter) => parameter.id === value.parameterId)) {
      return [error(conditionId, `ActionType ${actionType.id} submission condition ${conditionId} ${side} operand references an unknown parameter.`)];
    }
    return [];
  }
  if (value.source === "current_user") {
    return value.userAttribute?.trim()
      ? []
      : [error(conditionId, `ActionType ${actionType.id} submission condition ${conditionId} ${side} current-user operand requires an attribute.`)];
  }
  if (value.source === "execution_context") {
    return value.executionContextAttribute === "ontology_scenario"
      ? []
      : [error(conditionId, `ActionType ${actionType.id} submission condition ${conditionId} ${side} execution-context operand is invalid.`)];
  }
  return Object.prototype.hasOwnProperty.call(value, "value")
    ? []
    : [error(conditionId, `ActionType ${actionType.id} submission condition ${conditionId} ${side} static operand requires a value.`)];
}

function nodeId(node: ActionSubmissionCriteriaNodeDefinition): string {
  return node.kind === "condition" ? node.condition.id : node.id;
}

function error(value: string, message: string): ActionSubmissionCriteriaDefinitionIssue {
  return { severity: "error", value, message };
}
