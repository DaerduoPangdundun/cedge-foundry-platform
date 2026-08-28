import { Button, Menu, MenuItem, Popover } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageGraphToolbarSettingsProps = {
  aipUsageAvailable: boolean;
  aipUsagePanelOpen: boolean;
  i18n: I18nApi;
  previewCollapsed: boolean;
  onAipUsageToggle: () => void;
  onFocusBranchResources: () => void;
  onOpenHistory: () => void;
  onOpenResources: () => void;
  onResetLayout: () => void;
  onTogglePreview: () => void;
};

export function WorkflowLineageGraphToolbarSettings({
  aipUsageAvailable,
  aipUsagePanelOpen,
  i18n,
  previewCollapsed,
  onAipUsageToggle,
  onFocusBranchResources,
  onOpenHistory,
  onOpenResources,
  onResetLayout,
  onTogglePreview
}: WorkflowLineageGraphToolbarSettingsProps) {
  return (
    <Popover
      placement="bottom-end"
      content={
        <div className="workflow-lineage-toolbar-settings-panel">
          <Menu>
            <MenuItem
              icon="reset"
              onClick={onResetLayout}
              text={i18n.t("workflowLineage.resetLayout")}
            />
            <MenuItem
              active={aipUsagePanelOpen}
              disabled={!aipUsageAvailable}
              icon="timeline-line-chart"
              onClick={onAipUsageToggle}
              text={i18n.t("workflowLineage.aipUsage.title")}
            />
            <MenuItem
              icon="flows"
              onClick={onFocusBranchResources}
              text={i18n.t("workflowLineage.resourcesOnBranch")}
            />
            <MenuItem
              icon="list-detail-view"
              onClick={onOpenResources}
              text={i18n.t("workflowLineage.tab.resources")}
            />
            <MenuItem
              icon="history"
              onClick={onOpenHistory}
              text={i18n.t("workflowLineage.tab.history")}
            />
            <MenuItem
              icon="properties"
              onClick={onTogglePreview}
              text={i18n.t(previewCollapsed ? "workflowLineage.showPreview" : "workflowLineage.hidePreview")}
            />
          </Menu>
        </div>
      }
    >
      <Button
        active={aipUsagePanelOpen || !previewCollapsed}
        aria-label={i18n.t("workflowLineage.tool.settings")}
        icon="cog"
        small
        title={i18n.t("workflowLineage.tool.settings")}
      />
    </Popover>
  );
}
