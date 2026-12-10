import { Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  formatDateTime,
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel,
  ResourceSignalState
} from "../components/ResourceManagementShared";

export function ResourceManagementAnomalies({ summary }: { summary: ResourceManagementSummaryResponse | null }) {
  const i18n = useI18n();
  const anomalies = summary?.anomalyDetection;
  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.anomalyDetectionTitle")}
        description={i18n.t("resourceManagement.view.anomalies.description")}
      />
      <ResourceMetricGrid>
        <ResourceMetric icon="pulse" label={i18n.t("resourceManagement.anomalies.activeDetectors")} value={i18n.number(anomalies?.activeDetectorCount ?? 0)} />
        <ResourceMetric icon="warning-sign" label={i18n.t("resourceManagement.anomalies.recent") } tone={(anomalies?.recentAnomalyCount ?? 0) > 0 ? "warning" : "default"} value={i18n.number(anomalies?.recentAnomalyCount ?? 0)} />
        <ResourceMetric icon="notifications" label={i18n.t("resourceManagement.anomalies.subscribers")} value={i18n.number(new Set(anomalies?.detectors.flatMap((detector) => detector.subscribers) ?? []).size)} />
      </ResourceMetricGrid>
      <ResourcePanel title={i18n.t("resourceManagement.anomalies.detectorsTitle")} description={i18n.t("resourceManagement.anomalies.detectorsDescription")}>
        {anomalies?.status !== "connected" ? (
          <ResourceSignalState
            status={anomalies?.status}
            connectedDescription={i18n.t("resourceManagement.anomalyDetectionConnectedDescription", { count: anomalies?.activeDetectorCount ?? 0, anomalies: anomalies?.recentAnomalyCount ?? 0 })}
            missingDescription={i18n.t("resourceManagement.anomalyDetectionMissingDescription")}
          />
        ) : anomalies.detectors.length ? (
          <div className="resource-management-table-shell">
            <table className="resource-management-table">
              <thead><tr>
                <th>{i18n.t("resourceManagement.name")}</th>
                <th>{i18n.t("resourceManagement.anomalies.scope")}</th>
                <th>{i18n.t("resourceManagement.anomalies.strategy")}</th>
                <th>{i18n.t("resourceManagement.anomalies.recent")}</th>
                <th>{i18n.t("resourceManagement.status")}</th>
                <th>{i18n.t("resourceManagement.updated")}</th>
              </tr></thead>
              <tbody>{anomalies.detectors.map((detector) => (
                <tr key={detector.detectorId}>
                  <td><strong>{detector.name}</strong><small>{detector.detectorId}</small></td>
                  <td><strong>{detector.scope.label || detector.scope.id || i18n.t("resourceManagement.enrollmentName")}</strong><small>{detector.scope.kind}</small></td>
                  <td>{i18n.t(`resourceManagement.anomalies.strategy.${detector.strategy}` as never)}</td>
                  <td><strong>{i18n.number(detector.recentAnomalyCount)}</strong><small>{formatDateTime(detector.lastAnomalyAt, i18n.locale)}</small></td>
                  <td><Tag intent={detector.status === "active" ? "success" : "none"} minimal>{i18n.t(`resourceManagement.anomalies.status.${detector.status}` as never)}</Tag></td>
                  <td>{formatDateTime(detector.updatedAt, i18n.locale)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <ResourceEmptyState icon="issue" title={i18n.t("resourceManagement.anomalies.emptyTitle")} description={i18n.t("resourceManagement.anomalies.emptyDescription")} />
        )}
      </ResourcePanel>
    </div>
  );
}
