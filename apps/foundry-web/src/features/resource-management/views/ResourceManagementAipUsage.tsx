import { Button, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  formatCompactNumber,
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel,
  ResourceProgress,
  ResourceSignalState
} from "../components/ResourceManagementShared";

export function ResourceManagementAipUsage({
  summary,
  onOpenAipControl
}: {
  summary: ResourceManagementSummaryResponse | null;
  onOpenAipControl: () => void;
}) {
  const i18n = useI18n();
  const usage = summary?.aipUsage;
  const models = summary?.aip?.models ?? [];
  const maxTokens = Math.max(...(usage?.byModel.map((model) => model.totalTokens) ?? []), 1);
  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.aipUsageLimits")}
        description={i18n.t("resourceManagement.view.aipUsage.description")}
        actions={<Button icon="cog" onClick={onOpenAipControl}>{i18n.t("resourceManagement.openAipControl")}</Button>}
      />
      <ResourceMetricGrid>
        <ResourceMetric icon="chat" label={i18n.t("resourceManagement.requests")} value={formatCompactNumber(usage?.totals.requests ?? 0, i18n.locale)} />
        <ResourceMetric icon="citation" label={i18n.t("resourceManagement.totalTokens")} value={formatCompactNumber(usage?.totals.totalTokens ?? 0, i18n.locale)} />
        <ResourceMetric icon="warning-sign" label={i18n.t("resourceManagement.limitHits")} tone={(usage?.totals.rateLimitHits ?? 0) > 0 ? "warning" : "default"} value={i18n.number(usage?.totals.rateLimitHits ?? 0)} />
        <ResourceMetric icon="cube" label={i18n.t("resourceManagement.modelsTitle", { count: models.length })} value={i18n.number(models.length)} />
      </ResourceMetricGrid>
      <div className="resource-management-overview-grid">
        <ResourcePanel title={i18n.t("resourceManagement.modelUsage")} description={i18n.t("resourceManagement.aip.modelBreakdownDescription")}>
          {usage?.status !== "connected" ? (
            <ResourceSignalState status={usage?.status} connectedDescription={i18n.t("resourceManagement.aipUsageConnectedDescription", { requests: usage?.totals.requests ?? 0, tokens: usage?.totals.totalTokens ?? 0, hits: usage?.totals.rateLimitHits ?? 0 })} missingDescription={i18n.t("resourceManagement.aipUsageMissingDescription")} />
          ) : usage.byModel.length ? (
            <div className="resource-management-breakdown-list">
              {usage.byModel.map((model) => (
                <div className="resource-management-breakdown-row" key={model.id}>
                  <div><strong>{model.label}</strong><span>{i18n.t("resourceManagement.aip.requestsValue", { count: model.requests })}</span></div>
                  <ResourceProgress value={(model.totalTokens / maxTokens) * 100} />
                  <strong>{formatCompactNumber(model.totalTokens, i18n.locale)}</strong>
                </div>
              ))}
            </div>
          ) : <ResourceEmptyState icon="timeline-events" title={i18n.t("resourceManagement.aip.emptyUsageTitle")} description={i18n.t("resourceManagement.aipUsageMissingDescription")} />}
        </ResourcePanel>
        <ResourcePanel title={i18n.t("resourceManagement.capacityLimits")} description={i18n.t("resourceManagement.modelsDescription")}>
          {models.length ? (
            <div className="resource-management-model-list">
              {models.map((model) => (
                <article key={model.id}>
                  <div><strong>{model.displayName}</strong><small>{model.provider} · {model.model}</small></div>
                  <Tag intent={model.status === "enabled" ? "success" : "none"} minimal>{model.status}</Tag>
                  <span>{model.rateLimits?.requestsPerMinute ? `${model.rateLimits.requestsPerMinute} RPM` : "--"}</span>
                </article>
              ))}
            </div>
          ) : <ResourceEmptyState icon="cube" title={i18n.t("resourceManagement.noModels")} description={i18n.t("resourceManagement.aip.noModelsDescription")} />}
        </ResourcePanel>
      </div>
    </div>
  );
}
