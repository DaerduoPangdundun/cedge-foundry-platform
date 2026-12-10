import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  formatCompactNumber,
  formatUsd,
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel,
  ResourceProgress,
  ResourceSignalState
} from "../components/ResourceManagementShared";

type AnalysisDimension = "projects" | "accounts" | "types";

export function ResourceManagementAnalysis({ summary }: { summary: ResourceManagementSummaryResponse | null }) {
  const i18n = useI18n();
  const [dimension, setDimension] = useState<AnalysisDimension>("projects");
  const usage = summary?.usageCost;
  const rows = useMemo(() => {
    if (dimension === "projects") return usage?.byProject ?? [];
    if (dimension === "accounts") return usage?.byUsageAccount ?? [];
    return (summary?.resourceTypes ?? []).map((item) => ({
      id: item.resourceType,
      label: item.resourceType,
      quantity: item.count,
      costUsd: 0,
      recordCount: item.fileCount
    }));
  }, [dimension, summary?.resourceTypes, usage?.byProject, usage?.byUsageAccount]);
  const maxCost = Math.max(...rows.map((row) => row.costUsd || row.quantity), 1);

  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.analysis")}
        description={i18n.t("resourceManagement.view.analysis.description")}
        actions={(
          <div className="resource-management-segments" role="group" aria-label={i18n.t("resourceManagement.analysis.dimensionAria")}>
            {(["projects", "accounts", "types"] as AnalysisDimension[]).map((item) => (
              <button className={dimension === item ? "is-active" : ""} key={item} onClick={() => setDimension(item)} type="button">
                {i18n.t(`resourceManagement.analysis.dimension.${item}` as never)}
              </button>
            ))}
          </div>
        )}
      />

      <ResourceMetricGrid>
        <ResourceMetric icon="predictive-analysis" label={i18n.t("resourceManagement.metric.compute")} value={formatCompactNumber(usage?.totals.computeSeconds ?? 0, i18n.locale)} />
        <ResourceMetric icon="database" label={i18n.t("resourceManagement.metric.storage")} value={formatCompactNumber(usage?.totals.storageGbMonths ?? 0, i18n.locale)} />
        <ResourceMetric icon="graph" label={i18n.t("resourceManagement.metric.ontology")} value={formatCompactNumber(usage?.totals.ontologyGbMonths ?? 0, i18n.locale)} />
        <ResourceMetric icon="dollar" label={i18n.t("resourceManagement.metric.spend")} value={formatUsd(usage?.totals.spendUsd ?? 0, i18n.locale)} />
      </ResourceMetricGrid>

      <ResourcePanel
        title={i18n.t(`resourceManagement.analysis.dimension.${dimension}` as never)}
        description={i18n.t("resourceManagement.analysis.breakdownDescription")}
      >
        {usage?.status !== "connected" && dimension !== "types" ? (
          <ResourceSignalState
            status={usage?.status}
            connectedDescription={i18n.t("resourceManagement.analysis.connected")}
            missingDescription={i18n.t("resourceManagement.usageCostMissingDescription")}
          />
        ) : rows.length ? (
          <div className="resource-management-analysis-list">
            {rows.map((row) => (
              <div className="resource-management-analysis-row" key={row.id}>
                <div><strong>{row.label}</strong><span>{i18n.t("resourceManagement.overview.records", { count: row.recordCount })}</span></div>
                <ResourceProgress value={((row.costUsd || row.quantity) / maxCost) * 100} />
                <div><strong>{dimension === "types" ? i18n.number(row.quantity) : formatUsd(row.costUsd, i18n.locale)}</strong><span>{formatCompactNumber(row.quantity, i18n.locale)}</span></div>
              </div>
            ))}
          </div>
        ) : (
          <ResourceEmptyState icon="timeline-area-chart" title={i18n.t("resourceManagement.analysis.noData")} description={i18n.t("resourceManagement.usageCostMissingDescription")} />
        )}
      </ResourcePanel>
    </div>
  );
}
