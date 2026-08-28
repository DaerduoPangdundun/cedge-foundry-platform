import { useEffect, useState } from "react";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { ApiError } from "../../../shared/api";
import type { I18nApi } from "../../../i18n/core";
import {
  defaultRelationshipType,
  type RelationshipDraft
} from "../domain/WorkflowLineageModel";
import {
  deleteWorkflowLineageRelationship,
  saveWorkflowLineageRelationship
} from "../client/workflowLineageClient";

export function useWorkflowLineageRelationships({
  currentProjectId,
  editingEnabled,
  i18n,
  nodes,
  onNotice,
  onReload,
  selectedNode
}: {
  currentProjectId: string | null;
  editingEnabled: boolean;
  i18n: I18nApi;
  nodes: readonly WorkflowLineageNode[];
  onNotice: (notice: string | null) => void;
  onReload: () => Promise<unknown>;
  selectedNode: WorkflowLineageNode | undefined;
}) {
  const [draft, setDraft] = useState<RelationshipDraft>({
    targetNodeId: "",
    relationType: defaultRelationshipType,
    label: ""
  });
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedNode) return;
    setDraft((current) => {
      const currentTargetValid = current.targetNodeId
        && current.targetNodeId !== selectedNode.id
        && nodes.some((node) => node.id === current.targetNodeId);
      if (currentTargetValid) return current;
      return {
        ...current,
        targetNodeId: nodes.find((node) => node.id !== selectedNode.id)?.id ?? ""
      };
    });
  }, [nodes, selectedNode]);

  async function save() {
    if (!editingEnabled) {
      onNotice(i18n.t("workflowLineage.focusedGraphReadOnly"));
      return;
    }
    if (!selectedNode || !draft.targetNodeId) {
      onNotice(i18n.t("workflowLineage.notice.relationshipRequired"));
      return;
    }
    const relationType = draft.relationType.trim() || defaultRelationshipType;
    setSaving(true);
    onNotice(null);
    try {
      await saveWorkflowLineageRelationship(currentProjectId, {
        from: selectedNode.id,
        to: draft.targetNodeId,
        label: draft.label.trim() || undefined,
        relationType,
        branchState: "changed"
      });
      await onReload();
      setDraft((current) => ({ ...current, label: "", relationType }));
      onNotice(i18n.t("workflowLineage.notice.relationshipSaved"));
    } catch (error) {
      onNotice(error instanceof ApiError && error.status === 409
        ? i18n.t("workflowLineage.notice.relationshipConflict")
        : [
            i18n.t("workflowLineage.notice.relationshipSaveFailed"),
            error instanceof ApiError ? error.message : ""
          ].filter(Boolean).join(" "));
    } finally {
      setSaving(false);
    }
  }

  async function remove(edge: WorkflowLineageEdge) {
    setDeletingId(edge.id);
    onNotice(null);
    try {
      await deleteWorkflowLineageRelationship(
        currentProjectId,
        edge.id,
        edge.updatedAt ? { expectedUpdatedAt: edge.updatedAt } : undefined
      );
      await onReload();
      onNotice(i18n.t("workflowLineage.notice.relationshipDeleted"));
    } catch (error) {
      onNotice(error instanceof ApiError && error.status === 409
        ? i18n.t("workflowLineage.notice.relationshipConflict")
        : [
            i18n.t("workflowLineage.notice.relationshipDeleteFailed"),
            error instanceof ApiError ? error.message : ""
          ].filter(Boolean).join(" "));
    } finally {
      setDeletingId(null);
    }
  }

  return {
    deletingId,
    draft,
    remove,
    save,
    saving,
    setDraft
  };
}
