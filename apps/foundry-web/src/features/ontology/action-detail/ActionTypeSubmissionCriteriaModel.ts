import {
  actionSubmissionCriteriaConditions,
  actionSubmissionCriteriaRoot,
  type ActionSubmissionCriteriaDefinition,
  type ActionSubmissionCriteriaNodeDefinition,
  type ActionSubmissionGroupDefinition
} from "#shared/actions";
import type { ActionType, ObjectType } from "../../../shared/types";

export interface ActionSubmissionPropertyOption {
  id: string;
  label: string;
  objectTypeId: string;
  type: string;
}

export function actionSubmissionExpression(actionType: ActionType): ActionSubmissionGroupDefinition {
  const criteria = actionType.submissionCriteria;
  if (!criteria) return emptyActionSubmissionExpression();
  return structuredClone(actionSubmissionCriteriaRoot(criteria));
}

export function emptyActionSubmissionExpression(): ActionSubmissionGroupDefinition {
  return {
    id: "root",
    kind: "group",
    operator: "all",
    children: [],
    failureMessage: ""
  };
}

export function actionSubmissionExpressionDefinition(
  root: ActionSubmissionGroupDefinition,
  previous?: ActionSubmissionCriteriaDefinition
): ActionSubmissionCriteriaDefinition {
  const definition: ActionSubmissionCriteriaDefinition = {
    version: "expression-v1",
    root,
    logic: root.operator === "any" ? "any" : "all",
    conditions: actionSubmissionCriteriaConditions({
      version: "expression-v1",
      root,
      logic: "all",
      conditions: [],
      failureMessage: root.failureMessage
    }),
    failureMessage: root.failureMessage,
    ...(previous?.scope ? { scope: previous.scope } : {}),
    ...(previous?.submitterMode ? { submitterMode: previous.submitterMode } : {}),
    ...(previous?.submittingActions ? { submittingActions: previous.submittingActions } : {})
  };
  return definition;
}

export function actionSubmissionNodeCount(root: ActionSubmissionGroupDefinition): number {
  return root.children.reduce((count, node) => (
    count + 1 + (node.kind === "group" ? actionSubmissionNodeCount(node) : 0)
  ), 0);
}

export function updateActionSubmissionNode(
  root: ActionSubmissionGroupDefinition,
  nodeId: string,
  update: (node: ActionSubmissionCriteriaNodeDefinition) => ActionSubmissionCriteriaNodeDefinition
): ActionSubmissionGroupDefinition {
  return {
    ...root,
    children: root.children.map((node) => {
      if (submissionNodeId(node) === nodeId) return update(node);
      return node.kind === "group" ? updateActionSubmissionNode(node, nodeId, update) : node;
    })
  };
}

export function appendActionSubmissionNode(
  root: ActionSubmissionGroupDefinition,
  groupId: string,
  node: ActionSubmissionCriteriaNodeDefinition
): ActionSubmissionGroupDefinition {
  if (root.id === groupId) return { ...root, children: [...root.children, node] };
  return updateActionSubmissionNode(root, groupId, (candidate) => candidate.kind === "group"
    ? { ...candidate, children: [...candidate.children, node] }
    : candidate);
}

export function removeActionSubmissionNode(
  root: ActionSubmissionGroupDefinition,
  nodeId: string
): ActionSubmissionGroupDefinition {
  return {
    ...root,
    children: root.children
      .filter((node) => submissionNodeId(node) !== nodeId)
      .map((node) => node.kind === "group" ? removeActionSubmissionNode(node, nodeId) : node)
  };
}

export function uniqueActionSubmissionNodeId(
  root: ActionSubmissionGroupDefinition,
  prefix: "condition" | "group"
): string {
  const ids = new Set<string>([root.id]);
  const visit = (node: ActionSubmissionCriteriaNodeDefinition) => {
    ids.add(submissionNodeId(node));
    if (node.kind === "group") node.children.forEach(visit);
  };
  root.children.forEach(visit);
  let index = 1;
  while (ids.has(`${prefix}_${index}`)) index += 1;
  return `${prefix}_${index}`;
}

function submissionNodeId(node: ActionSubmissionCriteriaNodeDefinition): string {
  return node.kind === "group" ? node.id : node.condition.id;
}

export function actionSubmissionPropertyOptions(
  actionType: ActionType,
  objectTypes: readonly ObjectType[],
  parameterId: string
): ActionSubmissionPropertyOption[] {
  const parameter = actionType.parameters?.find((candidate) => candidate.id === parameterId);
  if (!parameter) return [];
  const objectTypeIds = actionParameterObjectTypeIds(parameter);
  return objectTypes
    .filter((objectType) => objectTypeIds.includes(objectType.id))
    .flatMap((objectType) => objectType.properties.map((property) => ({
      id: property.id,
      label: localizedLabel(property.label, property.id),
      objectTypeId: objectType.id,
      type: property.type
    })))
    .sort((left, right) =>
      `${left.objectTypeId}\u0000${left.label}`.localeCompare(`${right.objectTypeId}\u0000${right.label}`)
    );
}

export function actionSubmissionStaticValue(
  rawValue: string,
  property: ActionSubmissionPropertyOption | undefined
): unknown {
  const normalized = rawValue.trim();
  if (property?.type === "number") {
    const value = Number(normalized);
    return Number.isFinite(value) ? value : rawValue;
  }
  if (property?.type === "boolean") {
    if (normalized.toLowerCase() === "true") return true;
    if (normalized.toLowerCase() === "false") return false;
  }
  return rawValue;
}

function actionParameterObjectTypeIds(parameter: NonNullable<ActionType["parameters"]>[number]): string[] {
  return [...new Set([
    ...(parameter.objectType ? [parameter.objectType] : []),
    ...(parameter.allowedObjectTypeIds ?? [])
  ])];
}

function localizedLabel(label: ObjectType["properties"][number]["label"], fallback: string): string {
  return typeof label === "string" ? label : label?.default ?? fallback;
}
