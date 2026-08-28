import type { WorkflowLineageBranchResource } from "#shared/workflow-lineage";
import {
  nowIso,
  ontologyNodeId,
  statusFromString
} from "./workflow_lineage_model.js";

export function branchResourcesFromDrafts(drafts: unknown[]): WorkflowLineageBranchResource[] {
  return drafts.map((item, index) => {
    const draft = item as Record<string, unknown>;
    const validation = draft.validation as { warnings?: string[] } | undefined;
    return {
      id: String(draft.draftId ?? draft.id ?? `draft-${index}`),
      nodeId: typeof draft.objectTypeId === "string" ? ontologyNodeId(draft.objectTypeId) : undefined,
      name: String(draft.title ?? draft.name ?? draft.draftId ?? `Draft ${index + 1}`),
      kind: String(draft.kind ?? "Draft").replace(/_/g, " "),
      status: statusFromString(draft.status),
      change: String(draft.status ?? "draft"),
      owner: String(draft.createdBy ?? draft.owner ?? "platform-runtime"),
      updatedAt: String(draft.updatedAt ?? draft.createdAt ?? nowIso()),
      summary: String((draft.notes as string[] | undefined)?.[0]
        ?? validation?.warnings?.[0]
        ?? "Branch resource waiting for review."),
      payload: draft
    };
  });
}
