import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import {
  formatDateTime,
  formatPercent,
  ResourceEmptyState,
  ResourceMetric,
  ResourceMetricGrid,
  ResourcePageHeader,
  ResourcePanel,
  ResourceProgress,
  ResourceSignalState
} from "../components/ResourceManagementShared";

export function ResourceManagementQueues({ summary }: { summary: ResourceManagementSummaryResponse | null }) {
  const i18n = useI18n();
  const queueSummary = summary?.resourceQueues;
  const queues = queueSummary?.queues ?? [];
  const totals = queues.reduce((result, queue) => ({
    limit: result.limit + queue.limit,
    used: result.used + queue.used,
    queued: result.queued + queue.queued
  }), { limit: 0, used: 0, queued: 0 });
  return (
    <div className="resource-management-view">
      <ResourcePageHeader
        title={i18n.t("resourceManagement.resourceQueues")}
        description={i18n.t("resourceManagement.view.resourceQueues.description")}
      />
      <ResourceMetricGrid>
        <ResourceMetric icon="flag" label={i18n.t("resourceManagement.queues.totalQueues")} value={i18n.number(queues.length)} />
        <ResourceMetric icon="automatic-updates" label={i18n.t("resourceManagement.queues.allocated")} value={i18n.number(totals.limit)} />
        <ResourceMetric icon="automatic-updates" label={i18n.t("resourceManagement.queues.inUse")} value={i18n.number(totals.used)} />
        <ResourceMetric icon="time" label={i18n.t("resourceManagement.queues.waiting")} tone={totals.queued > 0 ? "warning" : "default"} value={i18n.number(totals.queued)} />
      </ResourceMetricGrid>
      <ResourcePanel title={i18n.t("resourceManagement.queues.listTitle")} description={i18n.t("resourceManagement.queues.listDescription")}>
        {queueSummary?.status !== "connected" ? (
          <ResourceSignalState
            status={queueSummary?.status}
            connectedDescription={i18n.t("resourceManagement.resourceQueuesConnectedDescription", { count: queues.length, used: totals.used, limit: totals.limit })}
            missingDescription={i18n.t("resourceManagement.resourceQueuesMissingDescription")}
          />
        ) : queues.length ? (
          <div className="resource-management-queue-grid">
            {queues.map((queue) => (
              <article className="resource-management-queue-card" key={queue.queueId}>
                <header>
                  <span className="resource-management-queue-icon"><Icon icon={queue.type === "vgpu" ? "heat-grid" : "automatic-updates"} /></span>
                  <div><strong>{queue.name}</strong><small>{queue.computeGroup || i18n.t("resourceManagement.queues.defaultComputeGroup")}</small></div>
                  {queue.defaultQueue ? <Tag minimal>{i18n.t("resourceManagement.queues.default")}</Tag> : null}
                </header>
                <div className="resource-management-queue-capacity">
                  <div><span>{i18n.t("resourceManagement.queues.utilization")}</span><strong>{formatPercent(queue.utilization, i18n.locale)}</strong></div>
                  <ResourceProgress value={queue.utilization * 100} tone={queue.utilization >= .9 ? "red" : queue.utilization >= .75 ? "yellow" : "blue"} />
                  <small>{i18n.t("resourceManagement.queues.capacityValue", { used: queue.used, limit: queue.limit, type: queue.type })}</small>
                </div>
                <dl>
                  <div><dt>{i18n.t("resourceManagement.projectsTitle", { count: queue.projectIds.length })}</dt><dd>{queue.projectIds.slice(0, 3).join(", ") || "--"}</dd></div>
                  <div><dt>{i18n.t("resourceManagement.queues.waiting")}</dt><dd>{i18n.number(queue.queued)}</dd></div>
                  <div><dt>{i18n.t("resourceManagement.updated")}</dt><dd>{formatDateTime(queue.updatedAt, i18n.locale)}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <ResourceEmptyState icon="flag" title={i18n.t("resourceManagement.queues.emptyTitle")} description={i18n.t("resourceManagement.queues.emptyDescription")} />
        )}
      </ResourcePanel>
    </div>
  );
}
