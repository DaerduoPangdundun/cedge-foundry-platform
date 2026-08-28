import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import {
  actionLabelKeys,
  transformActions
} from "../core/pipelineConstants";
import {
  pipelineToolActionIsUnavailable,
  type PipelineToolActionOrigin
} from "../domain/pipelineToolActions";
import type {
  ActiveNodeOverlayStyles,
  PipelineActionId,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNode,
  PreviewTab
} from "../core/pipelineTypes";

export function PipelineActiveNodeOverlay({
  actionMenuOpen,
  activeNode,
  activeNodePreviewUnavailable,
  activeOverlayStyles,
  i18n,
  localDeploymentStatus,
  localOutputs,
  pipelineCoachVisible,
  analyzeLocalOutputInContour,
  handleToolAction,
  onPreviewCollapsedChange,
  onPreviewTabChange,
  openExistingJoinConfig,
  setActionMenuOpen
}: {
  actionMenuOpen: boolean;
  activeNode: PipelineNode;
  activeNodePreviewUnavailable: boolean;
  activeOverlayStyles: ActiveNodeOverlayStyles;
  i18n: I18nApi;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  pipelineCoachVisible: boolean;
  analyzeLocalOutputInContour: (node: PipelineNode) => void;
  handleToolAction: (actionId: PipelineActionId, targetLabel?: string, origin?: PipelineToolActionOrigin) => void;
  onPreviewCollapsedChange: (collapsed: boolean) => void;
  onPreviewTabChange: (tab: PreviewTab) => void;
  openExistingJoinConfig: (node: PipelineNode) => boolean;
  setActionMenuOpen: (open: boolean) => void;
}) {
  return (
    <>
      <div
        className="pipeline-node-selection-ui pipeline-active-node-label"
        style={activeOverlayStyles.label}
        title={activeNode.label}
      >
        {activeNode.label}
      </div>
      <div
        className="pipeline-node-selection-ui pipeline-active-node-actions"
        style={activeOverlayStyles.edit}
      >
        {activeNode.kind === "source" ? (
          <button
            aria-label={i18n.t("pipeline.snapshot")}
            title={i18n.t("pipeline.snapshot")}
            type="button"
            onClick={() => {
              setActionMenuOpen(false);
              onPreviewCollapsedChange(false);
              onPreviewTabChange("selection");
            }}
          >
            <span>{i18n.t("pipeline.snapshot")}</span>
            <Icon icon="caret-down" />
          </button>
        ) : (
          <>
            <button
              aria-label={i18n.t("common.edit")}
              title={i18n.t("common.edit")}
              type="button"
              onClick={() => {
                if (activeNode.kind === "join" && openExistingJoinConfig(activeNode)) return;
                handleToolAction("transform", activeNode.label, "overlay");
              }}
            >
              <Icon icon="edit" />
              <span>{i18n.t("common.edit")}</span>
            </button>
            {!activeNodePreviewUnavailable ? (
              <button
                aria-label={i18n.t("pipeline.preview.tab.preview")}
                title={i18n.t("pipeline.preview.tab.preview")}
                type="button"
                onClick={() => {
                  setActionMenuOpen(false);
                  onPreviewCollapsedChange(false);
                  onPreviewTabChange("preview");
                }}
              >
                <Icon icon="eye-open" />
                <span>{i18n.t("pipeline.preview.tab.preview")}</span>
              </button>
            ) : null}
          </>
        )}
        {activeNode.kind === "output" && localDeploymentStatus === "succeeded" && !activeNode.trainedModelOutput && localOutputs.some((output) => output.id === activeNode.id) ? (
          <button
            aria-label={i18n.t("files.context.analyzeInContour")}
            title={i18n.t("files.context.analyzeInContour")}
            type="button"
            onClick={() => analyzeLocalOutputInContour(activeNode)}
          >
            <Icon icon="panel-stats" />
            <span>{i18n.t("files.context.analyzeInContour")}</span>
          </button>
        ) : null}
      </div>
      {actionMenuOpen ? (
        <div
          className="pipeline-node-selection-ui pipeline-action-menu"
          style={activeOverlayStyles.menu}
        >
          {transformActions.map((action) => {
            const actionUnavailable = pipelineToolActionIsUnavailable(action.id, activeNode);
            const actionLabel = i18n.t(actionLabelKeys[action.id]);
            return (
              <button
                aria-label={actionLabel}
                className={`${action.tone}${pipelineCoachVisible && action.id === "transform" ? " is-coach-target" : ""}`}
                disabled={actionUnavailable}
                key={action.id}
                title={actionLabel}
                type="button"
                onClick={() => handleToolAction(action.id, activeNode.label, "nodeMenu")}
              >
                <Icon icon={action.icon as never} />
                <span className="pipeline-action-label">{actionLabel}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );
}
