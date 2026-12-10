import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import type { WorkflowDraftDefinition, WorkflowDefinitionProblem } from "#shared/workflow-orchestration";
import { workflowObject, workflowText } from "./WorkflowEditorModel";
export const workflowEditorLabel = (i18n: I18nApi, key: string) => {
  const name = `workflowLineage.editor.${key}`;
  const value = i18n.t(name as never);
  return value === name ? i18n.t("workflowLineage.editor.invalid" as never) : value;
};

/** Describe draft rules without resolving inputs or presenting an execution result. */
export function workflowConditionSummary(draft: WorkflowDraftDefinition, raw: unknown, i18n: I18nApi): string | null {
  const node = workflowObject(raw), left = workflowObject(node.left);
  if (node.kind !== "condition" || !["eq", "neq", "gt", "gte", "lt", "lte"].includes(workflowText(node.operator))) return null;
  if (["gt", "gte", "lt", "lte"].includes(String(node.operator)) && (typeof node.right !== "number" || left.source === "literal" && typeof left.value !== "number")) return null;
  const scalar = (value: unknown): string | null => value === null ? workflowEditorLabel(i18n, "null")
    : typeof value === "string" ? JSON.stringify(value)
    : typeof value === "boolean" ? i18n.t(`workflowLineage.run.${value ? "inputTrue" : "inputFalse"}` as never)
    : typeof value === "number" && Number.isFinite(value) ? String(value) : null;
  let source: string | null = null;
  if (left.source === "literal") source = scalar(left.value);
  else if ((left.source === "input" || left.source === "step") && Array.isArray(left.path) && left.path.every(part => typeof part === "string" && part.length > 0)) {
    const path = left.path.join(".");
    if (left.source === "input") source = path || workflowEditorLabel(i18n, "workflowInput");
    else {
      const step = draft.nodes.map(workflowObject).find(row => row.id === left.nodeId && (row.kind === "agent" || row.kind === "logic" || row.kind === "operation"));
      if (step && workflowText(step.label).trim()) source = `${workflowText(step.label)}${path ? ` · ${path}` : ""}`;
    }
  }
  const right = scalar(node.right);
  return source !== null && right !== null ? `${source} ${workflowEditorLabel(i18n, String(node.operator))} ${right}` : null;
}
export function workflowEditorError(i18n: I18nApi, error: unknown): string {
  const code = error instanceof ApiError && error.body && typeof error.body === "object" ? (error.body as { error?: string }).error : "";
  const key = error instanceof ApiError ? error.status === 409 ? code === "revision_conflict" ? "conflict" : "dependencyUnavailable" : error.status === 403 ? "forbidden" : error.status === 404 ? "notFound" : error.status === 400 ? "invalid" : "failed" : "failed";
  return workflowEditorLabel(i18n, key);
}
export function workflowRevisionConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && workflowObject(error.body).error === "revision_conflict";
}

const problemGroups: Record<string, string> = {
  operation_projection_action_mismatch: "operation",
  operation_required: "operation", pinned_operation_required: "operation", operation_owner_required: "operation", invalid_operation_owner: "operation",
  operation_target_required: "operation", invalid_operation_target: "operation", invalid_request_pins: "operation", operation_output_required: "operation",
  invalid_operation_output: "operation", invalid_output_window: "operation", invalid_output_limit: "operation", invalid_output_kinds: "operation", invalid_output_filter: "operation",
  resource_required: "resource", pinned_version_required: "version", label_required: "name", title_required: "title",
  invalid_retry: "retry", reviewers_required: "reviewers", requester_review_forbidden: "approvalMode", requester_review_admin_required: "adminReviewerRequired",
  numeric_comparison_required: "numericComparison",
  agent_text_input_required: "agentText",
  invalid_approval_instructions: "approvalInstructions",
  invalid_literal: "literal",
  invalid_entry: "entry", entry_missing: "entry", missing_outcome: "connection", edge_endpoint_missing: "connection", invalid_edge_outcome: "connection", duplicate_outcome: "connection",
  unreachable_node: "unreachable", cycle_not_supported: "cycle", invalid_end_outcome: "result",
  invalid_binding: "binding", invalid_binding_path: "binding", invalid_binding_step: "binding", invalid_binding_source: "binding", invalid_inputs: "binding", invalid_input_name: "binding", invalid_operator: "binding", step_output_not_guaranteed: "binding", step_has_no_output: "binding",
  unsupported_node_kind: "unsupported", unsupported_field: "unsupported", invalid_node: "unsupported", duplicate_node: "unsupported", unsupported_schema: "unsupported", invalid_node_count: "nodes"
};
export const workflowProblemLabel = (i18n: I18nApi, code: string) => workflowEditorLabel(i18n, problemGroups[code] ? `problem.${problemGroups[code]}` : "invalid");

/** Prefer a specific type explanation over a second generic value error on the same field. */
export function workflowDisplayProblems(problems: readonly WorkflowDefinitionProblem[]): WorkflowDefinitionProblem[] {
  const typedPaths = new Set(problems.filter(problem => ["numeric_comparison_required", "agent_text_input_required"].includes(problem.code)).map(problem => problem.path));
  const seen = new Set<string>();
  return problems.filter(problem => {
    if (problem.code === "invalid_literal" && typedPaths.has(problem.path)) return false;
    const key = JSON.stringify([problem.path, problem.code]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

/** Resolve saved validation paths against their saved graph, never against shifted live indexes. */
export function workflowProblemNodeId(path: string, definition: WorkflowDraftDefinition): string | null {
  const indexed = /^nodes\[(\d+)\]/.exec(path);
  if (indexed) return workflowText(workflowObject(definition.nodes[Number(indexed[1])]).id) || null;
  const edge = /^edges\[(\d+)\]/.exec(path);
  if (edge) return workflowText(workflowObject(definition.edges[Number(edge[1])]).from) || null;
  const node = definition.nodes.map(workflowObject).filter(row => typeof row.id === "string").sort((a, b) => String(b.id).length - String(a.id).length).find(row => path === `nodes.${row.id}` || path.startsWith(`nodes.${row.id}.`));
  return node ? String(node.id) : null;
}
