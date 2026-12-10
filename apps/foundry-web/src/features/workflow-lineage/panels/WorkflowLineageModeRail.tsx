import { Button } from "@blueprintjs/core";
import type { MouseEvent, ReactNode } from "react";
import type { I18nApi } from "../../../i18n";
import { workflowLineageDatasetPanelLabels, type WorkflowLineageDatasetPanel } from "./WorkflowLineageDatasetDetails";

export function WorkflowLineageToolRail({
  children,
  detailsAvailable,
  detailsPanelOpen,
  i18n,
  panelOpen,
  propertiesLabel,
  searchActive,
  searchLabel,
  onCollapsePanels,
  onDetailsPanelToggle,
  onSearchToggle
}: {
  children?: ReactNode;
  detailsAvailable: boolean;
  detailsPanelOpen: boolean;
  i18n: I18nApi;
  panelOpen: boolean;
  propertiesLabel: string;
  searchActive: boolean;
  searchLabel: string;
  onCollapsePanels: () => void;
  onDetailsPanelToggle: () => void;
  onSearchToggle: (event: MouseEvent<HTMLElement>) => void;
}) {
  const collapseLabel = i18n.t("workflowLineage.collapseScope");

  return (
    <aside className="workflow-lineage-right-rail" aria-label={i18n.t("workflowLineage.tabs")}>
      <Button active={searchActive} aria-label={searchLabel} aria-pressed={searchActive}
        icon="search" minimal onClick={onSearchToggle} small title={searchLabel} />
      <Button active={detailsPanelOpen} aria-label={propertiesLabel} aria-pressed={detailsPanelOpen}
        data-testid="workflow-lineage-scope-toggle" disabled={!detailsAvailable} icon="properties"
        minimal onClick={onDetailsPanelToggle} small title={detailsAvailable ? propertiesLabel : i18n.t("workflowLineage.noSelection")} />
      {children}
      <Button aria-label={collapseLabel} className="workflow-lineage-rail-section-start" disabled={!panelOpen}
        icon="double-chevron-right" minimal onClick={onCollapsePanels} small title={collapseLabel} />
    </aside>
  );
}

export type WorkflowLineageModeRailProps = {
  datasetTools?: {
    activePanel: WorkflowLineageDatasetPanel | null;
    buildAvailable: boolean;
    relatedCount: number;
    schedulesAvailable: boolean;
    onToggle: (panel: WorkflowLineageDatasetPanel) => void;
  };
  branchPanelOpen: boolean;
  branchResourceCount: number;
  detailsAvailable: boolean;
  detailsPanelOpen: boolean;
  graphActive: boolean;
  i18n: I18nApi;
  marketplacePanelOpen: boolean;
  searchActive: boolean;
  securityAvailable: boolean;
  securityOpen: boolean;
  onBranchPanelToggle: () => void;
  onCollapsePanels: () => void;
  onDetailsPanelToggle: () => void;
  onGraphOpen: () => void;
  onMarketplacePanelToggle: () => void;
  onSearchToggle: () => void;
  onSecurityOpen: () => void;
};

export function WorkflowLineageModeRail({
  datasetTools,
  branchPanelOpen,
  branchResourceCount,
  detailsAvailable,
  detailsPanelOpen,
  graphActive,
  i18n,
  marketplacePanelOpen,
  searchActive,
  securityAvailable,
  securityOpen,
  onBranchPanelToggle,
  onCollapsePanels,
  onDetailsPanelToggle,
  onGraphOpen,
  onMarketplacePanelToggle,
  onSearchToggle,
  onSecurityOpen
}: WorkflowLineageModeRailProps) {
  const searchLabel = i18n.t("workflowLineage.searchPlaceholder");
  const propertiesLabel = i18n.t(workflowLineageDatasetPanelLabels.properties);
  const buildLabel = i18n.t(workflowLineageDatasetPanelLabels.build);
  const schedulesLabel = i18n.t(workflowLineageDatasetPanelLabels.schedules);
  const relatedLabel = i18n.t(workflowLineageDatasetPanelLabels.related);
  const graphLabel = i18n.t("workflowLineage.graphTitle");
  const marketplaceLabel = i18n.t("workflowLineage.marketplace.open");
  const branchLabel = i18n.t("workflowLineage.resourcesOnBranch");
  const securityLabel = i18n.t("workflowLineage.security.viewAsUser");
  const datasetRequired = i18n.t("workflowLineage.artifacts.selectDataset");
  const panelOpen = searchActive || detailsPanelOpen || Boolean(datasetTools?.activePanel) || branchPanelOpen || marketplacePanelOpen;

  return (
    <WorkflowLineageToolRail
      detailsAvailable={detailsAvailable}
      detailsPanelOpen={detailsPanelOpen}
      i18n={i18n}
      panelOpen={panelOpen}
      propertiesLabel={propertiesLabel}
      searchActive={searchActive}
      searchLabel={searchLabel}
      onCollapsePanels={onCollapsePanels}
      onDetailsPanelToggle={onDetailsPanelToggle}
      onSearchToggle={onSearchToggle}
    >
      <Button active={datasetTools?.activePanel === "build"} aria-label={buildLabel} aria-pressed={datasetTools?.activePanel === "build"}
        disabled={!datasetTools?.buildAvailable} icon="build" minimal onClick={() => datasetTools?.onToggle("build")} small
        title={datasetTools?.buildAvailable ? buildLabel : datasetTools ? i18n.t("workflowLineage.artifacts.buildUnavailable") : datasetRequired} />
      <Button active={datasetTools?.activePanel === "schedules"} aria-label={schedulesLabel} aria-pressed={datasetTools?.activePanel === "schedules"}
        disabled={!datasetTools?.schedulesAvailable} icon="calendar" minimal onClick={() => datasetTools?.onToggle("schedules")} small
        title={datasetTools?.schedulesAvailable ? schedulesLabel : datasetTools ? i18n.t("workflowLineage.artifacts.schedulesUnavailable") : datasetRequired} />
      <Button active={securityOpen} aria-haspopup="dialog" aria-label={securityLabel} disabled={!securityAvailable}
        icon="shield" minimal onClick={onSecurityOpen} small title={securityLabel} />
      <Button active={datasetTools?.activePanel === "related"} aria-label={relatedLabel} aria-pressed={datasetTools?.activePanel === "related"}
        disabled={!datasetTools} icon="link" minimal onClick={() => datasetTools?.onToggle("related")}
        small title={datasetTools ? relatedLabel : datasetRequired}>
        {datasetTools && datasetTools.relatedCount > 0 ? (
          <span className="workflow-lineage-rail-count">{i18n.number(datasetTools.relatedCount)}</span>
        ) : null}
      </Button>
      <Button active={graphActive && !panelOpen} aria-current={graphActive ? "page" : undefined}
        aria-label={graphLabel} className="workflow-lineage-rail-section-start" icon="graph" minimal onClick={onGraphOpen}
        small title={graphLabel} />
      <Button active={branchPanelOpen} aria-label={branchLabel} aria-pressed={branchPanelOpen}
        className="workflow-lineage-branch-toggle" icon="git-branch" minimal onClick={onBranchPanelToggle}
        small title={branchLabel}>
        {branchResourceCount > 0 ? (
          <span className="workflow-lineage-rail-count">{i18n.number(branchResourceCount)}</span>
        ) : null}
      </Button>
      <Button active={marketplacePanelOpen} aria-label={marketplaceLabel} aria-pressed={marketplacePanelOpen}
        icon="shopping-cart" minimal onClick={onMarketplacePanelToggle} small title={marketplaceLabel} />
    </WorkflowLineageToolRail>
  );
}
