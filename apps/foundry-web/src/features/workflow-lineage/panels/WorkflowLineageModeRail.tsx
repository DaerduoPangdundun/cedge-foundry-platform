import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export type WorkflowLineageModeRailProps = {
  branchPanelOpen: boolean;
  branchResourceCount: number;
  detailsAvailable: boolean;
  detailsPanelOpen: boolean;
  i18n: I18nApi;
  marketplacePanelOpen: boolean;
  searchActive: boolean;
  onBranchPanelToggle: () => void;
  onDetailsPanelToggle: () => void;
  onGraphOpen: () => void;
  onMarketplacePanelToggle: () => void;
  onSearchOpen: () => void;
};

export function WorkflowLineageModeRail({
  branchPanelOpen,
  branchResourceCount,
  detailsAvailable,
  detailsPanelOpen,
  i18n,
  marketplacePanelOpen,
  searchActive,
  onBranchPanelToggle,
  onDetailsPanelToggle,
  onGraphOpen,
  onMarketplacePanelToggle,
  onSearchOpen
}: WorkflowLineageModeRailProps) {
  return (
    <aside className="workflow-lineage-left-rail" aria-label={i18n.t("workflowLineage.tabs")}>
      <button
        aria-label={i18n.t("workflowLineage.graphTitle")}
        className="active"
        onClick={onGraphOpen}
        title={i18n.t("workflowLineage.graphTitle")}
        type="button"
      >
        <Icon icon="graph" />
      </button>
      <button
        aria-label={i18n.t("workflowLineage.marketplace.open")}
        className={marketplacePanelOpen ? "active" : ""}
        onClick={onMarketplacePanelToggle}
        title={i18n.t("workflowLineage.marketplace.open")}
        type="button"
      >
        <Icon icon="shopping-cart" />
      </button>
      <button
        aria-label={i18n.t("workflowLineage.searchPlaceholder")}
        className={searchActive ? "active" : ""}
        onClick={onSearchOpen}
        title={i18n.t("workflowLineage.searchPlaceholder")}
        type="button"
      >
        <Icon icon="search" />
      </button>
      <button
        aria-label={i18n.t("workflowLineage.resourcesOnBranch")}
        className={branchPanelOpen ? "active workflow-lineage-branch-toggle" : "workflow-lineage-branch-toggle"}
        onClick={onBranchPanelToggle}
        title={i18n.t("workflowLineage.resourcesOnBranch")}
        type="button"
      >
        <Icon icon="git-branch" />
        {branchResourceCount > 0 ? (
          <span className="workflow-lineage-rail-count">{i18n.number(branchResourceCount)}</span>
        ) : null}
      </button>
      <button
        data-testid="workflow-lineage-scope-toggle"
        aria-label={i18n.t("workflowLineage.selectionDetails")}
        className={detailsPanelOpen ? "active" : ""}
        disabled={!detailsAvailable}
        onClick={onDetailsPanelToggle}
        title={detailsAvailable ? i18n.t("workflowLineage.selectionDetails") : i18n.t("workflowLineage.noSelection")}
        type="button"
      >
        <Icon icon="properties" />
      </button>
    </aside>
  );
}
