import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { useProductContextActions, useProductContextCrumb, useProductContextMenu } from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n";
import type { NodePosition } from "../domain/WorkflowLineageModel";
import { WorkflowLineageApplicationMenus } from "./WorkflowLineageApplicationMenus";
import { WorkflowLineageTopActions } from "./WorkflowLineageTopActions";
import { CodeLineageTopActions, type CodeLineageTopActionState } from "./CodeLineageControls";

export function WorkflowLineageGraphContextSlots({
  artifactViewActive = false,
  branchLabel,
  canRedo,
  canUndo,
  codeLineageActions,
  codeLineageMode,
  historyMode = false,
  titleEditable = true,
  editingTitle,
  graphReadOnly,
  graphSaving,
  i18n,
  loading,
  nodePositions,
  savingTitle,
  savedGraphAvailable,
  selectedNode,
  shareCopied,
  title,
  titleAudit,
  titleDraft,
  workspaceLabel,
  onCancelTitleEdit,
  onCenterSelectedNode,
  onEditTitle,
  onFocusBranchResources,
  onCopySavedGraphLink,
  onExportGraphSvg,
  onOpenSavedGraph,
  onOpenReview,
  onRedo,
  onResetSelectedNodePosition,
  onSaveLayoutSnapshot,
  onSaveTitle,
  onTitleDraftChange,
  onUndo
}: {
  artifactViewActive?: boolean;
  branchLabel: string;
  canRedo: boolean;
  canUndo: boolean;
  codeLineageActions?: CodeLineageTopActionState;
  codeLineageMode: boolean;
  historyMode?: boolean;
  titleEditable?: boolean;
  editingTitle: boolean;
  graphReadOnly: boolean;
  graphSaving: boolean;
  i18n: I18nApi;
  loading: boolean;
  nodePositions: Record<string, NodePosition>;
  savingTitle: boolean;
  savedGraphAvailable: boolean;
  selectedNode: WorkflowLineageNode | null;
  shareCopied: boolean;
  title: string;
  titleAudit?: string;
  titleDraft: string;
  workspaceLabel: string;
  onCancelTitleEdit: () => void;
  onCenterSelectedNode: () => void;
  onEditTitle: () => void;
  onFocusBranchResources: () => void;
  onCopySavedGraphLink: () => void;
  onExportGraphSvg: () => void;
  onOpenSavedGraph: () => void;
  onOpenReview: () => void;
  onRedo: () => void;
  onResetSelectedNodePosition: () => void;
  onSaveLayoutSnapshot: () => void;
  onSaveTitle: (nextValue?: string) => Promise<void>;
  onTitleDraftChange: (value: string) => void;
  onUndo: () => void;
}) {
  const handlersRef = useRef({
    onCancelTitleEdit,
    onCenterSelectedNode,
    onEditTitle,
    onFocusBranchResources,
    onCopySavedGraphLink,
    onExportGraphSvg,
    onOpenSavedGraph,
    onOpenReview,
    onRedo,
    onResetSelectedNodePosition,
    onSaveLayoutSnapshot,
    onSaveTitle,
    onTitleDraftChange,
    onUndo,
    codeLineageActions
  });
  handlersRef.current = {
    onCancelTitleEdit,
    onCenterSelectedNode,
    onEditTitle,
    onFocusBranchResources,
    onCopySavedGraphLink,
    onExportGraphSvg,
    onOpenSavedGraph,
    onOpenReview,
    onRedo,
    onResetSelectedNodePosition,
    onSaveLayoutSnapshot,
    onSaveTitle,
    onTitleDraftChange,
    onUndo,
    codeLineageActions
  };

  const crumb = useMemo(() => (
    <WorkflowLineagePath
      editable={!codeLineageMode && !historyMode && titleEditable}
      editing={!codeLineageMode && !historyMode && titleEditable && editingTitle}
      i18n={i18n}
      loading={loading}
      saving={savingTitle}
      title={title}
      titleAudit={titleAudit}
      titleDraft={titleDraft}
      workspaceLabel={workspaceLabel}
      showBranchingTag={!artifactViewActive && !codeLineageMode && !historyMode}
      onCancelEdit={() => handlersRef.current.onCancelTitleEdit()}
      onEdit={() => handlersRef.current.onEditTitle()}
      onSaveTitle={(nextValue) => handlersRef.current.onSaveTitle(nextValue)}
      onTitleDraftChange={(value) => handlersRef.current.onTitleDraftChange(value)}
    />
  ), [artifactViewActive, codeLineageMode, historyMode, titleEditable, editingTitle, i18n, loading, savingTitle, title, titleAudit, titleDraft, workspaceLabel]);

  const codeHasNodes = codeLineageActions?.hasNodes ?? false;
  const codeFlowAnimationEnabled = codeLineageActions?.flowAnimationEnabled ?? false;
  const codeSavedLayoutAvailable = codeLineageActions?.savedLayoutAvailable ?? false;
  const actions = useMemo(() => {
    if (historyMode) return null;
    if (codeLineageMode) {
      return (
        <CodeLineageTopActions
          branchLabel={branchLabel}
          flowAnimationEnabled={codeFlowAnimationEnabled}
          hasNodes={codeHasNodes}
          i18n={i18n}
          savedLayoutAvailable={codeSavedLayoutAvailable}
          onFit={() => handlersRef.current.codeLineageActions?.onFit()}
          onFlowAnimationToggle={() => handlersRef.current.codeLineageActions?.onFlowAnimationToggle()}
          onOpenDataset={() => handlersRef.current.codeLineageActions?.onOpenDataset()}
          onOpenSavedLayout={() => handlersRef.current.codeLineageActions?.onOpenSavedLayout()}
          onSaveLayout={() => handlersRef.current.codeLineageActions?.onSaveLayout()}
        />
      );
    }
    return (
      <WorkflowLineageTopActions
        branchLabel={branchLabel}
        canRedo={canRedo}
        canUndo={canUndo}
        graphSaving={graphSaving}
        i18n={i18n}
        nodePositions={nodePositions}
        readOnly={graphReadOnly}
        selectedNode={selectedNode}
        onCenterSelectedNode={() => handlersRef.current.onCenterSelectedNode()}
        onFocusBranchResources={() => handlersRef.current.onFocusBranchResources()}
        onOpenReview={() => handlersRef.current.onOpenReview()}
        onRedo={() => handlersRef.current.onRedo()}
        onResetSelectedNodePosition={() => handlersRef.current.onResetSelectedNodePosition()}
        onSaveGraph={() => handlersRef.current.onSaveLayoutSnapshot()}
        onUndo={() => handlersRef.current.onUndo()}
      />
    );
  }, [branchLabel, canRedo, canUndo, codeFlowAnimationEnabled, codeHasNodes, codeLineageMode, codeSavedLayoutAvailable, historyMode, graphReadOnly, graphSaving, i18n, nodePositions, selectedNode]);

  const menu = useMemo(() => (
    artifactViewActive || codeLineageMode || historyMode ? null : (
      <WorkflowLineageApplicationMenus
        graphReadOnly={graphReadOnly}
        graphSaving={graphSaving}
        i18n={i18n}
        savedGraphAvailable={savedGraphAvailable}
        shareCopied={shareCopied}
        onCopySavedGraphLink={() => handlersRef.current.onCopySavedGraphLink()}
        onExportGraphSvg={() => handlersRef.current.onExportGraphSvg()}
        onOpenSavedGraph={() => handlersRef.current.onOpenSavedGraph()}
        onSaveLayoutSnapshot={() => handlersRef.current.onSaveLayoutSnapshot()}
      />
    )
  ), [artifactViewActive, codeLineageMode, historyMode, graphReadOnly, graphSaving, i18n, savedGraphAvailable, shareCopied]);

  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);

  return null;
}

export function WorkflowLineageHomeContextSlots({
  i18n
}: {
  i18n: I18nApi;
}) {
  const crumb = useMemo(() => (
    <div className="workflow-lineage-home-product-context">
      <span aria-hidden><Icon icon="diagram-tree" /></span>
      <strong>{i18n.t("workflowLineage.title")}</strong>
    </div>
  ), [i18n]);

  useProductContextCrumb(crumb);
  useProductContextActions(null);

  return null;
}

function WorkflowLineagePath({
  editable = true,
  editing,
  i18n,
  loading,
  saving,
  title,
  titleAudit,
  titleDraft,
  workspaceLabel,
  showBranchingTag = true,
  onCancelEdit,
  onEdit,
  onSaveTitle,
  onTitleDraftChange
}: {
  editable?: boolean;
  editing: boolean;
  i18n: I18nApi;
  loading: boolean;
  saving: boolean;
  title: string;
  titleAudit?: string;
  titleDraft: string;
  workspaceLabel: string;
  showBranchingTag?: boolean;
  onCancelEdit: () => void;
  onEdit: () => void;
  onSaveTitle: (nextValue?: string) => Promise<void>;
  onTitleDraftChange: (value: string) => void;
}) {
  function handleTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void onSaveTitle(event.currentTarget.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancelEdit();
    }
  }

  return (
    <div className="workflow-lineage-path">
      <div className="workflow-lineage-title-stack">
        <div className={`workflow-lineage-title-control${editing ? " is-editing" : ""}`}>
          {editing ? (
            <input
              aria-label={i18n.t("workflowLineage.renameWorkflow")}
              autoFocus
              className="workflow-lineage-title-input"
              disabled={saving}
              maxLength={120}
              placeholder={i18n.t("workflowLineage.workflowNamePlaceholder")}
              value={titleDraft}
              onChange={(event) => onTitleDraftChange(event.currentTarget.value)}
              onKeyDown={handleTitleKeyDown}
            />
          ) : (
            <strong title={title}>{title}</strong>
          )}
          {editing ? (
            <>
              <Button
                aria-label={i18n.t("common.save")}
                disabled={saving}
                icon="tick"
                loading={saving}
                minimal
                onClick={(event) => {
                  event.stopPropagation();
                  void onSaveTitle();
                }}
                onPointerDown={(event) => event.stopPropagation()}
                small
                title={i18n.t("common.save")}
              />
              <Button
                aria-label={i18n.t("common.cancel")}
                disabled={saving}
                icon="cross"
                minimal
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onCancelEdit();
                }}
                onPointerDown={(event) => event.stopPropagation()}
                small
                title={i18n.t("common.cancel")}
              />
            </>
          ) : editable ? (
            <Button
              aria-label={i18n.t("workflowLineage.renameWorkflow")}
              icon="edit"
              minimal
              onClick={(event) => {
                event.stopPropagation();
                onEdit();
              }}
              onPointerDown={(event) => event.stopPropagation()}
              small
              title={i18n.t("workflowLineage.renameWorkflow")}
            />
          ) : null}
        </div>
        {titleAudit ? <small className="workflow-lineage-title-audit" title={titleAudit}>{titleAudit}</small> : null}
      </div>
      {!editing ? <span>{workspaceLabel}</span> : null}
      {!editing && showBranchingTag ? <Tag minimal>{loading ? i18n.t("status.loading") : i18n.t("workflowLineage.globalBranching")}</Tag> : null}
    </div>
  );
}
