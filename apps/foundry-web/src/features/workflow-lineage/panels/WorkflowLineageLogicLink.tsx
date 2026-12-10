import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { aipLogicResourcePath } from "../../../shared/aip-logic-route";
import "./WorkflowLineageLogicLink.css";

export function workflowLineageLogicPath(node: WorkflowLineageNode | undefined, projectId: string | null): string | undefined {
  if (!projectId?.trim() || node?.kind !== "aip") return undefined;
  const payload = node.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const logic = (payload as Record<string, unknown>).workflowLineageLogic;
  if (!logic || typeof logic !== "object" || Array.isArray(logic)) return undefined;
  const { functionId, projectId: boundProjectId } = logic as Record<string, unknown>;
  if (boundProjectId !== projectId) return undefined;
  if (typeof functionId !== "string" || !functionId.trim()) return undefined;
  return aipLogicResourcePath(projectId, functionId.trim());
}

export function WorkflowLineageLogicLink({ node, projectId, i18n }: {
  node: WorkflowLineageNode | undefined;
  projectId: string | null;
  i18n: I18nApi;
}) {
  const href = workflowLineageLogicPath(node, projectId);
  return href ? <a className="workflow-lineage-native-resource-link" href={href}>
    {i18n.t("workflowLineage.workspace.openLogic")}
  </a> : null;
}
