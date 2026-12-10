import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import type { ResourceManagementViewId } from "../model/ResourceManagementNavigation";
import {
  formatCompactNumber,
  formatPercent,
  formatUsd,
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel,
  ResourceProgress,
  ResourceSignalState
} from "../components/ResourceManagementShared";

export function ResourceManagementOverview({
  loading,
  summary,
  onRefresh,
  onViewChange
}: {
  loading: boolean;
  summary: ResourceManagementSummaryResponse | null;
  onRefresh: () => void;
  onViewChange: (view: ResourceManagementViewId) => void;
}) {
  const i18n = useI18n();
  const usage = summary?.usageCost;
  const budget = summary?.budgets;
  const anomaly = summary?.anomalyDetection;
  const queues = summary?.resourceQueues.queues ?? [];
  const highestQueue = [...queues].sort((left, right) => right.utilization - left.utilization)[0];
  const topAccounts = usage?.byUsageAccount.slice(0, 5) ?? [];

  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        eyebrow={i18n.t("resourceManagement.enrollmentName")}
        title={i18n.t("resourceManagement.overview")}
        description={i18n.t("resourceManagement.view.overview.description")}
        actions={<Button icon="refresh" loading={loading} onClick={onRefresh}>{i18n.t("resourceManagement.refresh")}</Button>}
      />

      <ResourceMetricGrid>
        <ResourceMetric
          detail={usage?.status === "connected" ? i18n.t("resourceManagement.metric.currentPeriod") : i18n.t("resourceManagement.notConnected")}
          icon="dollar"
          label={i18n.t("resourceManagement.metric.spend")}
          value={formatUsd(usage?.totals.spendUsd ?? 0, i18n.locale)}
        />
        <ResourceMetric
          detail={i18n.t("resourceManagement.metric.computeDetail")}
          icon="predictive-analysis"
          label={i18n.t("resourceManagement.metric.compute")}
          value={formatCompactNumber(usage?.totals.computeSeconds ?? 0, i18n.locale)}
        />
        <ResourceMetric
          detail={i18n.t("resourceManagement.metric.storageDetail")}
          icon="database"
          label={i18n.t("resourceManagement.metric.storage")}
          value={formatCompactNumber(usage?.totals.storageGbMonths ?? 0, i18n.locale)}
        />
        <ResourceMetric
          detail={i18n.t("resourceManagement.metric.activeResourceDetail")}
          icon="cube"
          label={i18n.t("resourceManagement.activeResources")}
          value={i18n.number(summary?.inventory.activeResources ?? 0)}
        />
      </ResourceMetricGrid>

      <div className="resource-management-overview-grid">
        <ResourcePanel
          title={i18n.t("resourceManagement.spendTrackingTitle")}
          description={i18n.t("resourceManagement.overview.spendDescription")}
          actions={<Button minimal rightIcon="chevron-right" onClick={() => onViewChange("analysis")}>{i18n.t("resourceManagement.analysis")}</Button>}
        >
          {usage?.status === "connected" ? (
            <div className="resource-management-breakdown-list">
              {usage.byMetric.map((metric) => {
                const max = Math.max(...usage.byMetric.map((item) => item.quantity), 1);
                return (
                  <div className="resource-management-breakdown-row" key={metric.metric}>
                    <div>
                      <strong>{usageMetricLabel(metric.metric, i18n.t)}</strong>
                      <span>{formatCompactNumber(metric.quantity, i18n.locale)} {metric.unit}</span>
                    </div>
                    <ResourceProgress value={(metric.quantity / max) * 100} />
                    <strong>{formatUsd(metric.costUsd, i18n.locale)}</strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <ResourceSignalState
              status={usage?.status}
              connectedDescription={i18n.t("resourceManagement.usageCostConnectedDescription", {
                compute: i18n.number(Math.round(usage?.totals.computeSeconds ?? 0)),
                storage: i18n.number(Math.round(usage?.totals.storageGbMonths ?? 0)),
                spend: formatUsd(usage?.totals.spendUsd ?? 0, i18n.locale)
              })}
              missingDescription={i18n.t("resourceManagement.usageCostMissingDescription")}
            />
          )}
        </ResourcePanel>

        <ResourcePanel
          title={i18n.t("resourceManagement.overview.attentionTitle")}
          description={i18n.t("resourceManagement.overview.attentionDescription")}
        >
          <div className="resource-management-attention-list">
            <OverviewAttentionRow
              icon="dollar"
              label={i18n.t("resourceManagement.budgetsTitle")}
              value={budget?.status === "connected" ? i18n.t("resourceManagement.overview.atRisk", { count: budget.budgetsAtRisk }) : i18n.t("resourceManagement.notConnected")}
              onClick={() => onViewChange("budgets")}
            />
            <OverviewAttentionRow
              icon="issue"
              label={i18n.t("resourceManagement.anomalyDetectionTitle")}
              value={anomaly?.status === "connected" ? i18n.t("resourceManagement.overview.recentAnomalies", { count: anomaly.recentAnomalyCount }) : i18n.t("resourceManagement.notConnected")}
              onClick={() => onViewChange("anomalies")}
            />
            <OverviewAttentionRow
              icon="flag"
              label={i18n.t("resourceManagement.resourceQueues")}
              value={highestQueue ? `${highestQueue.name} · ${formatPercent(highestQueue.utilization, i18n.locale)}` : i18n.t("resourceManagement.notConnected")}
              onClick={() => onViewChange("resourceQueues")}
            />
          </div>
        </ResourcePanel>
      </div>

      <ResourcePanel
        title={i18n.t("resourceManagement.overview.topAccountsTitle")}
        description={i18n.t("resourceManagement.overview.topAccountsDescription")}
        actions={<Button minimal rightIcon="chevron-right" onClick={() => onViewChange("usageAccounts")}>{i18n.t("resourceManagement.usageAccounts")}</Button>}
      >
        {topAccounts.length ? (
          <div className="resource-management-ranked-list">
            {topAccounts.map((account, index) => (
              <div key={account.id}>
                <span>{index + 1}</span>
                <strong>{account.label}</strong>
                <small>{i18n.t("resourceManagement.overview.records", { count: account.recordCount })}</small>
                <b>{formatUsd(account.costUsd, i18n.locale)}</b>
              </div>
            ))}
          </div>
        ) : (
          <ResourceEmptyState
            icon="people"
            title={i18n.t("resourceManagement.overview.noAccountUsage")}
            description={i18n.t("resourceManagement.usageCostMissingDescription")}
          />
        )}
      </ResourcePanel>
    </div>
  );
}

function OverviewAttentionRow({ icon, label, onClick, value }: { icon: string; label: string; onClick: () => void; value: string }) {
  return (
    <button onClick={onClick} type="button">
      <Icon icon={icon as never} />
      <span><strong>{label}</strong><small>{value}</small></span>
      <Icon icon="chevron-right" />
    </button>
  );
}

function usageMetricLabel(metric: string, t: (key: never) => string): string {
  const key = metric === "compute_seconds"
    ? "resourceManagement.metric.compute"
    : metric === "storage_gb_months"
      ? "resourceManagement.metric.storage"
      : metric === "ontology_gb_months"
        ? "resourceManagement.metric.ontology"
        : "resourceManagement.metric.spend";
  return t(key as never);
}
