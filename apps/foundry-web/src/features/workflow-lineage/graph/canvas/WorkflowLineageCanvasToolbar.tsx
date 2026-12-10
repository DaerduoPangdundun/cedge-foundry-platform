import { Button, Menu, MenuItem, Popover } from "@blueprintjs/core";
import type { WorkflowLineageGraphDependencyScope } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";
import { workflowLineageLayoutShortcut } from "../../controllers/WorkflowLineageControllerUtils";
import type { CanvasInteractionMode, WorkflowLineageLayoutMode } from "../../domain/WorkflowLineageModel";
import {
  WorkflowLineageGraphToolbarSettings,
  type WorkflowLineageGraphToolbarSettingsProps
} from "../WorkflowLineageGraphToolbarSettings";

type WorkflowLineageCanvasToolbarProps = {
  automationTriggerAvailable?: boolean;
  automationTriggersVisible?: boolean;
  dependencyScope: WorkflowLineageGraphDependencyScope;
  dependencyScopeLabel: string;
  hasSelection: boolean;
  i18n: I18nApi;
  interactionMode: CanvasInteractionMode;
  layoutMode: WorkflowLineageLayoutMode;
  layoutModeLabel: string;
  relationshipEditingEnabled: boolean;
  searchActive: boolean;
  selectedTextNodeId: string | null;
  settings: Omit<WorkflowLineageGraphToolbarSettingsProps, "i18n">;
  onAddTextNode: () => void;
  onAutomationTriggersToggle?: () => void;
  onDependencyScopeChange: (scope: WorkflowLineageGraphDependencyScope) => void;
  onFitGraph: () => void;
  onInteractionModeChange: (mode: CanvasInteractionMode) => void;
  onLayoutModeChange: (mode: WorkflowLineageLayoutMode) => void;
  onRemoveSelected?: () => void;
  onSearchToggle: () => void;
  onImpactOpen?: () => void;
};

const layoutModes = ["hierarchy", "clusteredHierarchy", "grid", "vertical", "horizontal"] as const;
const dependencyScopes = ["all", "direct", "upstream", "downstream"] as const;

export function WorkflowLineageCanvasToolbar({
  automationTriggerAvailable = false,
  automationTriggersVisible = false,
  dependencyScope,
  dependencyScopeLabel,
  hasSelection,
  i18n,
  interactionMode,
  layoutMode,
  layoutModeLabel,
  relationshipEditingEnabled,
  searchActive,
  selectedTextNodeId,
  settings,
  onAddTextNode,
  onAutomationTriggersToggle,
  onDependencyScopeChange,
  onFitGraph,
  onInteractionModeChange,
  onLayoutModeChange,
  onRemoveSelected,
  onSearchToggle,
  onImpactOpen
}: WorkflowLineageCanvasToolbarProps) {
  return (
    <div className="workflow-lineage-toolbar-buttons">
      <span className="workflow-lineage-toolbar-group">
        <Button
          active={searchActive}
          aria-label={i18n.t("workflowLineage.searchPlaceholder")}
          className="workflow-lineage-add-resource-button"
          icon="plus"
          onClick={onSearchToggle}
          small
          text={i18n.t("workflowLineage.emptyGraph.addResources")}
          title={i18n.t("workflowLineage.searchPlaceholder")}
        />
      </span>
      {onImpactOpen ? <Button aria-label={i18n.t("workflowLineage.workspace.impact")} disabled={!hasSelection} icon="diagram-tree" small title={i18n.t("workflowLineage.workspace.impact")} onClick={onImpactOpen} /> : null}
      {automationTriggerAvailable ? (
        <span className="workflow-lineage-toolbar-group workflow-lineage-automation-trigger-action">
          <Button
            active={automationTriggersVisible}
            aria-label={i18n.t(automationTriggersVisible
              ? "workflowLineage.automation.hideTriggers"
              : "workflowLineage.automation.showTriggers")}
            className="workflow-lineage-automation-trigger-toggle"
            icon="lightning"
            onClick={onAutomationTriggersToggle}
            small
            title={i18n.t(automationTriggersVisible
              ? "workflowLineage.automation.hideTriggers"
              : "workflowLineage.automation.showTriggers")}
          />
        </span>
      ) : null}
      <span className="workflow-lineage-toolbar-group joined">
        <Button
          active={interactionMode === "pan"}
          aria-label={i18n.t("workflowLineage.tool.pan")}
          aria-pressed={interactionMode === "pan"}
          icon="move"
          onClick={() => onInteractionModeChange("pan")}
          small
          title={i18n.t("workflowLineage.tool.pan")}
        />
        <Button
          active={interactionMode === "select"}
          aria-label={i18n.t("workflowLineage.tool.select")}
          aria-pressed={interactionMode === "select"}
          icon="square"
          onClick={() => onInteractionModeChange("select")}
          small
          title={i18n.t("workflowLineage.tool.select")}
        />
      </span>
      <span className="workflow-lineage-toolbar-group workflow-lineage-toolbar-compact-overflow">
        <Button
          aria-label={i18n.t("workflowLineage.zoomToFit")}
          icon="target"
          onClick={onFitGraph}
          small
          title={i18n.t("workflowLineage.zoomToFit")}
        />
      </span>
      <span className="workflow-lineage-toolbar-group joined">
        <Popover
          placement="bottom"
          content={<Menu>
            {layoutModes.map((mode) => (
              <MenuItem
                active={layoutMode === mode}
                icon={mode === "grid" ? "grid-view" : mode === "vertical" ? "vertical-distribution" : mode === "horizontal" ? "horizontal-distribution" : "layout-hierarchy"}
                key={mode}
                labelElement={<kbd>{workflowLineageLayoutShortcut(mode)}</kbd>}
                onClick={() => onLayoutModeChange(mode)}
                text={i18n.t(`workflowLineage.layoutMode.${mode}` as MessageKey)}
              />
            ))}
          </Menu>}
        >
          <Button
            aria-label={i18n.t("workflowLineage.layoutMode.label", { mode: layoutModeLabel })}
            className="workflow-lineage-toolbar-menu-button"
            icon="layout-auto"
            rightIcon="caret-down"
            small
            title={i18n.t("workflowLineage.layoutMode.label", { mode: layoutModeLabel })}
          />
        </Popover>
      </span>
      <span className="workflow-lineage-toolbar-group workflow-lineage-toolbar-tertiary">
        <Popover
          placement="bottom"
          content={<Menu>
            {dependencyScopes.map((scope) => (
              <MenuItem
                active={dependencyScope === scope}
                disabled={scope !== "all" && !hasSelection}
                icon={scope === "all" ? "diagram-tree" : scope === "direct" ? "exchange" : scope === "upstream" ? "arrow-left" : "arrow-right"}
                key={scope}
                onClick={() => onDependencyScopeChange(scope)}
                text={i18n.t(`workflowLineage.dependencyScope.${scope}` as MessageKey)}
              />
            ))}
          </Menu>}
        >
          <Button
            active={dependencyScope !== "all"}
            aria-label={i18n.t("workflowLineage.dependencyScope.label", { scope: dependencyScopeLabel })}
            className="workflow-lineage-toolbar-menu-button"
            icon="expand-all"
            rightIcon="caret-down"
            small
            title={i18n.t("workflowLineage.dependencyScope.label", { scope: dependencyScopeLabel })}
          />
        </Popover>
      </span>
      <span className="workflow-lineage-toolbar-group">
        <WorkflowLineageGraphToolbarSettings i18n={i18n} {...settings} />
      </span>
      {onRemoveSelected ? <span className="workflow-lineage-toolbar-group workflow-lineage-toolbar-tertiary">
        <Button
          aria-label={i18n.t("workflowLineage.graphActions.removeFromGraph")}
          disabled={!hasSelection}
          icon="remove"
          onClick={onRemoveSelected}
          small
          title={i18n.t("workflowLineage.graphActions.removeFromGraph")}
        />
      </span> : null}
      <span className="workflow-lineage-toolbar-group workflow-lineage-toolbar-text-action">
        <Button
          active={Boolean(selectedTextNodeId)}
          aria-label={i18n.t("workflowLineage.textNode.add")}
          disabled={!relationshipEditingEnabled}
          icon="new-text-box"
          onClick={onAddTextNode}
          small
          title={i18n.t("workflowLineage.textNode.add")}
        />
      </span>
      <span className="workflow-lineage-toolbar-group workflow-lineage-toolbar-overflow">
        <Popover
          placement="bottom"
          content={<Menu>
            <MenuItem
              disabled={!relationshipEditingEnabled}
              icon="new-text-box"
              onClick={onAddTextNode}
              text={i18n.t("workflowLineage.textNode.add")}
            />
            <MenuItem
              icon="target"
              onClick={onFitGraph}
              text={i18n.t("workflowLineage.zoomToFit")}
            />
            <MenuItem
              active={dependencyScope !== "all"}
              icon="expand-all"
              text={i18n.t("workflowLineage.dependencyScope.label", { scope: dependencyScopeLabel })}
            >
              {dependencyScopes.map((scope) => (
                <MenuItem
                  active={dependencyScope === scope}
                  disabled={scope !== "all" && !hasSelection}
                  icon={scope === "all" ? "diagram-tree" : scope === "direct" ? "exchange" : scope === "upstream" ? "arrow-left" : "arrow-right"}
                  key={scope}
                  onClick={() => onDependencyScopeChange(scope)}
                  text={i18n.t(`workflowLineage.dependencyScope.${scope}` as MessageKey)}
                />
              ))}
            </MenuItem>
            {onRemoveSelected ? (
              <MenuItem
                disabled={!hasSelection}
                icon="remove"
                onClick={onRemoveSelected}
                text={i18n.t("workflowLineage.graphActions.removeFromGraph")}
              />
            ) : null}
          </Menu>}
        >
          <Button
            aria-label={i18n.t("workflowLineage.tool.more")}
            icon="more"
            small
            title={i18n.t("workflowLineage.tool.more")}
          />
        </Popover>
      </span>
    </div>
  );
}
