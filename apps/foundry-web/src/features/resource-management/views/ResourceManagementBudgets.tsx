import { Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  formatDateTime,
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

export function ResourceManagementBudgets({ summary }: { summary: ResourceManagementSummaryResponse | null }) {
  const i18n = useI18n();
  const budgets = summary?.budgets;
  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.budgetsTitle")}
        description={i18n.t("resourceManagement.view.budgets.description")}
      />
      <ResourceMetricGrid>
        <ResourceMetric icon="dollar" label={i18n.t("resourceManagement.budgets.totalAmount")} value={formatUsd(budgets?.totalAmount ?? 0, i18n.locale)} />
        <ResourceMetric icon="bank-account" label={i18n.t("resourceManagement.budgets.currentSpend")} value={formatUsd(budgets?.currentSpend ?? 0, i18n.locale)} />
        <ResourceMetric icon="warning-sign" label={i18n.t("resourceManagement.budgets.atRisk")} tone={(budgets?.budgetsAtRisk ?? 0) > 0 ? "warning" : "default"} value={i18n.number(budgets?.budgetsAtRisk ?? 0)} />
      </ResourceMetricGrid>
      <ResourcePanel title={i18n.t("resourceManagement.budgets.listTitle")} description={i18n.t("resourceManagement.budgets.listDescription")}>
        {budgets?.status !== "connected" ? (
          <ResourceSignalState
            status={budgets?.status}
            connectedDescription={i18n.t("resourceManagement.budgetsConnectedDescription", { count: budgets?.budgets.length ?? 0, spend: formatUsd(budgets?.currentSpend ?? 0, i18n.locale), atRisk: budgets?.budgetsAtRisk ?? 0 })}
            missingDescription={i18n.t("resourceManagement.budgetsMissingDescription")}
          />
        ) : budgets.budgets.length ? (
          <div className="resource-management-table-shell">
            <table className="resource-management-table">
              <thead><tr>
                <th>{i18n.t("resourceManagement.name")}</th>
                <th>{i18n.t("resourceManagement.budgets.scope")}</th>
                <th>{i18n.t("resourceManagement.budgets.period")}</th>
                <th>{i18n.t("resourceManagement.budgets.usage")}</th>
                <th>{i18n.t("resourceManagement.status")}</th>
                <th>{i18n.t("resourceManagement.updated")}</th>
              </tr></thead>
              <tbody>{budgets.budgets.map((budget) => (
                <tr key={budget.budgetId}>
                  <td><strong>{budget.name}</strong><small>{budget.description || budget.budgetId}</small></td>
                  <td><strong>{budget.scope.label || budget.scope.id || i18n.t("resourceManagement.enrollmentName")}</strong><small>{budget.scope.kind}</small></td>
                  <td><strong>{budget.frequency}</strong><small>{budget.periodStart}{budget.periodEnd ? ` – ${budget.periodEnd}` : ""}</small></td>
                  <td className="resource-management-budget-usage">
                    <span><strong>{formatUsd(budget.currentSpend, i18n.locale)}</strong> / {formatUsd(budget.amount, i18n.locale)}</span>
                    <ResourceProgress value={budget.usageRatio * 100} tone={budget.status === "exceeded" ? "red" : budget.status === "near_limit" ? "yellow" : "blue"} />
                    <small>{formatPercent(budget.usageRatio, i18n.locale)}</small>
                  </td>
                  <td><Tag intent={budget.status === "exceeded" ? "danger" : budget.status === "near_limit" ? "warning" : "success"} minimal>{i18n.t(`resourceManagement.budgets.status.${budget.status}` as never)}</Tag></td>
                  <td>{formatDateTime(budget.updatedAt, i18n.locale)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <ResourceEmptyState icon="dollar" title={i18n.t("resourceManagement.budgets.emptyTitle")} description={i18n.t("resourceManagement.budgets.emptyDescription")} />
        )}
      </ResourcePanel>
    </div>
  );
}
