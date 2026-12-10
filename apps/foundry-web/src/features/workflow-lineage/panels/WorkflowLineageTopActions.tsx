import { Button, ButtonGroup } from "@blueprintjs/core";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import type { NodePosition } from "../domain/WorkflowLineageModel";

export type WorkflowLineageTopActionsProps = {
  branchLabel: string;
  canRedo: boolean;
  canUndo: boolean;
  graphSaving: boolean;
  i18n: I18nApi;
  nodePositions: Record<string, NodePosition>;
  readOnly?: boolean;
  selectedNode: WorkflowLineageNode | null;
  onCenterSelectedNode: () => void;
  onFocusBranchResources: () => void;
  onOpenReview: () => void;
  onRedo: () => void;
  onResetSelectedNodePosition: () => void;
  onSaveGraph: () => void;
  onUndo: () => void;
};

export function WorkflowLineageTopActions({
  branchLabel,
  canRedo,
  canUndo,
  graphSaving,
  i18n,
  nodePositions,
  readOnly = false,
  selectedNode,
  onCenterSelectedNode,
  onFocusBranchResources,
  onOpenReview,
  onRedo,
  onResetSelectedNodePosition,
  onSaveGraph,
  onUndo
}: WorkflowLineageTopActionsProps) {
  return (
    <div className="workflow-lineage-actions">
      {selectedNode ? (
        <>
          <Button
            aria-label={i18n.t("workflowLineage.resetSelected")}
            disabled={!nodePositions[selectedNode.id]}
            icon="reset"
            minimal
            onClick={onResetSelectedNodePosition}
            small
            title={i18n.t("workflowLineage.resetSelected")}
          />
          <Button
            aria-label={i18n.t("workflowLineage.centerSelected")}
            icon="locate"
            minimal
            onClick={onCenterSelectedNode}
            small
            title={i18n.t("workflowLineage.centerSelected")}
          />
        </>
      ) : null}
      <div className="workflow-lineage-context-actions">
        <Button
          className="workflow-lineage-branch-toggle"
          icon="git-branch"
          onClick={onFocusBranchResources}
          small
          title={i18n.t("workflowLineage.resourcesOnBranch")}
        >
          {branchLabel}
        </Button>
        <Button
          className="workflow-lineage-review-toggle"
          icon="warning-sign"
          onClick={onOpenReview}
          outlined
          small
          title={i18n.t("workflowLineage.reviewNeeded")}
        >
          {i18n.t("workflowLineage.reviewNeeded")}
        </Button>
      </div>
      <ButtonGroup className="workflow-lineage-history-actions">
        <Button
          aria-label={i18n.t("workflowLineage.graphActions.undo")}
          disabled={!canUndo || graphSaving}
          icon="undo"
          onClick={onUndo}
          small
          title={i18n.t("workflowLineage.graphActions.undo")}
        />
        <Button
          aria-label={i18n.t("workflowLineage.graphActions.redo")}
          disabled={!canRedo || graphSaving}
          icon="redo"
          onClick={onRedo}
          small
          title={i18n.t("workflowLineage.graphActions.redo")}
        />
      </ButtonGroup>
      <Button
        className="workflow-lineage-save-graph-button"
        disabled={readOnly}
        icon="upload"
        intent="success"
        loading={graphSaving}
        onClick={onSaveGraph}
        outlined
        small
      >
        {i18n.t("workflowLineage.graphActions.save")}
      </Button>
    </div>
  );
}
