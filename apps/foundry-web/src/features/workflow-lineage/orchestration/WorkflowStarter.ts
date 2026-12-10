import type { WorkflowDraftDefinition } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";
import { workflowEditorLabel } from "./WorkflowEditorLabels";
import { createWorkflowNode } from "./WorkflowEditorModel";

export type WorkflowStarter = "blank" | "agent";

export function createWorkflowDraft(projectId: string, title: string, starter: WorkflowStarter, i18n: I18nApi): WorkflowDraftDefinition {
  const draft: WorkflowDraftDefinition = { schemaVersion: 1, id: `workflow-${crypto.randomUUID()}`, projectId, title: title.trim(), entryNodeId: "", nodes: [], edges: [] };
  if (starter === "blank") return draft;
  const agent = createWorkflowNode("agent", workflowEditorLabel(i18n, "agent"), `step-${crypto.randomUUID()}`);
  const end = createWorkflowNode("end", workflowEditorLabel(i18n, "completed"), `step-${crypto.randomUUID()}`);
  return { ...draft, entryNodeId: agent.id, nodes: [agent, end], edges: [{ from: agent.id, outcome: "success", to: end.id }] };
}
