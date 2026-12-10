import { Button, ButtonGroup, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useRef } from "react";
import type { I18nApi } from "../../../i18n";
import { keyboardEventTargetsEditableControl } from "../controllers/WorkflowLineageControllerUtils";
import type { useWorkflowLineageCodeLineage } from "../integrations/code-lineage/useWorkflowLineageCodeLineage";
import { WorkflowLineageToolRail } from "./WorkflowLineageModeRail";

type CodeLineage = ReturnType<typeof useWorkflowLineageCodeLineage>;

export function CodeLineageToolRail({ graph, i18n }: { graph: CodeLineage; i18n: I18nApi }) {
  const datasetLabel = i18n.t("workflowLineage.codeLineage.openDataset");

  return (
    <WorkflowLineageToolRail
      detailsAvailable={Boolean(graph.selectedVertex)}
      detailsPanelOpen={graph.detailsPanelOpen}
      i18n={i18n}
      panelOpen={graph.vertexPanelOpen || graph.detailsPanelOpen}
      propertiesLabel={i18n.t("workflowLineage.codeLineage.detailsTitle")}
      searchActive={graph.vertexPanelOpen}
      searchLabel={i18n.t("workflowLineage.codeLineage.searchPlaceholder")}
      onCollapsePanels={graph.closePanels}
      onDetailsPanelToggle={graph.toggleDetailsPanel}
      onSearchToggle={(event) => {
        if (graph.vertexPanelOpen) graph.closeVertexPanel();
        else graph.openVertexPanel(event.currentTarget);
      }}
    >
      <Button aria-label={datasetLabel} icon="database" minimal onClick={graph.openDataset} small title={datasetLabel} />
    </WorkflowLineageToolRail>
  );
}

export function CodeLineageToolbar({
  graph,
  i18n,
  onFit,
  onSave
}: {
  graph: CodeLineage;
  i18n: I18nApi;
  onFit: () => void;
  onSave: () => void;
}) {
  const hasNodes = graph.vertices.length > 0;
  const selectedId = graph.selectedVertexId;
  const addLabel = i18n.t("workflowLineage.codeLineage.addVertex");
  const expandLabel = i18n.t(graph.expanded ? "workflowLineage.collapseResources" : "workflowLineage.expandResources");
  const fitLabel = i18n.t("workflowLineage.zoomToFit");
  const undoLabel = i18n.t("workflowLineage.graphActions.undo");
  const redoLabel = i18n.t("workflowLineage.graphActions.redo");
  const removeLabel = i18n.t("workflowLineage.graphActions.removeFromGraph");
  const findLabel = i18n.t("workflowLineage.codeLineage.searchPlaceholder");
  const legendLabel = i18n.t("workflowLineage.legend");
  const resourceLabel = i18n.t("workflowLineage.resourceType");
  const colorLabel = graph.colorNodes ? resourceLabel : i18n.t("common.none");
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event) => {
    if (event.defaultPrevented || keyboardEventTargetsEditableControl(event)) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === "s") {
        event.preventDefault();
        onSave();
      } else if (key === "z" || key === "y") {
        event.preventDefault();
        if (key === "y" || event.shiftKey) graph.redo();
        else graph.undo();
      }
    } else if (event.key === "Home" && hasNodes) {
      event.preventDefault();
      onFit();
    }
  };
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <div className="workflow-lineage-code-toolbar" role="group" aria-label={i18n.t("workflowLineage.tool.settings")}>
      <div className="workflow-lineage-code-tools">
        <Button
          active={graph.vertexPanelOpen}
          aria-expanded={graph.vertexPanelOpen}
          aria-label={addLabel}
          className="workflow-lineage-code-add-button"
          icon="plus"
          onClick={() => graph.openVertexPanel()}
          ref={graph.addVertexButtonRef}
          small
          text={addLabel}
          title={addLabel}
        />
        <ButtonGroup>
          <Button aria-label={fitLabel} disabled={!hasNodes} icon="zoom-to-fit" onClick={onFit} small title={fitLabel} />
          <Button
            aria-label={expandLabel}
            aria-pressed={graph.expanded}
            disabled={!hasNodes}
            icon={graph.expanded ? "collapse-all" : "expand-all"}
            onClick={() => graph.setExpanded(!graph.expanded)}
            small
            title={expandLabel}
          />
        </ButtonGroup>
        <ButtonGroup>
          <Button aria-label={undoLabel} icon="undo" disabled={!graph.canUndo} onClick={graph.undo} small title={undoLabel} />
          <Button aria-label={redoLabel} icon="redo" disabled={!graph.canRedo} onClick={graph.redo} small title={redoLabel} />
        </ButtonGroup>
        <Button aria-label={findLabel} icon="search" onClick={(event) => graph.openVertexPanel(event.currentTarget)} small title={findLabel} />
        <Button
          aria-label={removeLabel}
          disabled={!selectedId}
          icon="remove"
          onClick={() => selectedId && graph.removeDataSource(selectedId)}
          small
          title={removeLabel}
        />
      </div>
      <div className="workflow-lineage-code-view-controls">
        <Button
          active={graph.showLegend && graph.colorNodes && hasNodes}
          aria-expanded={graph.showLegend && graph.colorNodes && hasNodes}
          aria-label={legendLabel}
          disabled={!graph.colorNodes || !hasNodes}
          icon="list"
          onClick={graph.toggleLegend}
          small
          title={legendLabel}
        />
        <Popover
          placement="bottom-end"
          content={(
            <Menu>
              <MenuItem icon={graph.colorNodes ? "tick" : "blank"} onClick={() => graph.setColorNodes(true)} text={resourceLabel} />
              <MenuItem icon={graph.colorNodes ? "blank" : "tick"} onClick={() => graph.setColorNodes(false)} text={i18n.t("common.none")} />
            </Menu>
          )}
        >
          <Button aria-label={resourceLabel} className="workflow-lineage-code-color-button" icon="th" rightIcon="caret-down" small text={colorLabel} title={resourceLabel} />
        </Popover>
      </div>
    </div>
  );
}

export type CodeLineageTopActionState = {
  flowAnimationEnabled: boolean;
  hasNodes: boolean;
  savedLayoutAvailable: boolean;
  onFit: () => void;
  onFlowAnimationToggle: () => void;
  onOpenDataset: () => void;
  onOpenSavedLayout: () => void;
  onSaveLayout: () => void;
};

export function CodeLineageTopActions({
  branchLabel,
  flowAnimationEnabled,
  hasNodes,
  i18n,
  savedLayoutAvailable,
  onFit,
  onFlowAnimationToggle,
  onOpenDataset,
  onOpenSavedLayout,
  onSaveLayout
}: CodeLineageTopActionState & { branchLabel: string; i18n: I18nApi }) {
  const settingsLabel = i18n.t("workflowLineage.tool.settings");
  const saveLabel = i18n.t("workflowLineage.saveGraph");
  return (
    <div className="workflow-lineage-actions workflow-lineage-code-top-actions">
      <Tag className="workflow-lineage-code-branch" icon="git-branch" minimal title={branchLabel}>
        {branchLabel}
      </Tag>
      <Popover
        placement="bottom-end"
        content={(
          <Menu>
            <MenuItem icon="database" text={i18n.t("workflowLineage.codeLineage.openDataset")} onClick={onOpenDataset} />
            <MenuItem icon="zoom-to-fit" disabled={!hasNodes} text={i18n.t("workflowLineage.zoomToFit")} onClick={onFit} />
            <MenuItem
              icon={flowAnimationEnabled ? "tick" : "blank"}
              aria-checked={flowAnimationEnabled}
              role="menuitemcheckbox"
              onClick={onFlowAnimationToggle}
              text={i18n.t("workflowLineage.flowAnimation")}
            />
            <MenuItem icon="folder-open" disabled={!savedLayoutAvailable} text={i18n.t("workflowLineage.graphActions.open")} onClick={onOpenSavedLayout} />
          </Menu>
        )}
      >
        <Button aria-label={settingsLabel} icon="cog" minimal small title={settingsLabel} />
      </Popover>
      <Button
        aria-label={saveLabel}
        className="workflow-lineage-save-graph-button"
        disabled={!hasNodes}
        icon="floppy-disk"
        intent="success"
        onClick={onSaveLayout}
        small
        text={saveLabel}
        title={saveLabel}
      />
    </div>
  );
}
