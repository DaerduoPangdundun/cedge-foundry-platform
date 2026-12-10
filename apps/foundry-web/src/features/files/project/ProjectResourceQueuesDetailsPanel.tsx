import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ResourceManagementProjectQueueSummary } from "#shared/resource-management";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { projectResourceQueueAssignments } from "./projectResourceQueuesModel";

type ProjectResourceQueuesDetailsPanelProps = {
  projectId: string;
  projectName: string;
  onClose: () => void;
};

type QueueLoad = { projectId: string } & (
  { status: "loading" | "error" } | { status: "ready"; summary: ResourceManagementProjectQueueSummary }
);

export function ProjectResourceQueuesDetailsPanel({
  projectId,
  projectName,
  onClose
}: ProjectResourceQueuesDetailsPanelProps) {
  const i18n = useI18n();
  const requestSequence = useRef(0);
  const [load, setLoad] = useState<QueueLoad | null>(null);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    if (!projectId.trim()) {
      setLoad({ projectId, status: "error" });
      return;
    }
    setLoad({ projectId, status: "loading" });
    try {
      const query = new URLSearchParams({ projectId });
      const summary = await apiGet<ResourceManagementProjectQueueSummary>(`/api/resource-management/resource-queues?${query}`);
      if (sequence === requestSequence.current) setLoad({ projectId, status: "ready", summary });
    } catch {
      if (sequence === requestSequence.current) setLoad({ projectId, status: "error" });
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [refresh]);

  const currentLoad = load?.projectId === projectId ? load : null;
  const loading = currentLoad === null || currentLoad.status === "loading";
  const summary = currentLoad?.status === "ready" ? currentLoad.summary : null;
  const assignments = useMemo(() => projectResourceQueueAssignments(summary), [summary]);

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{i18n.t("files.toolResourceQueues")}</div>
          <div>
            <Icon icon="stacked-chart" />
            <strong>{projectName}</strong>
          </div>
        </div>
        <div className="project-resource-queue-header-actions">
          <Button
            aria-label={i18n.t("files.resourceQueues.refresh")}
            disabled={loading}
            icon="refresh"
            loading={loading}
            minimal
            small
            onClick={() => void refresh()}
          />
          <Button aria-label={i18n.t("files.closeDetails")} icon="cross" minimal onClick={onClose} />
        </div>
      </div>
      <section className="project-resource-queue-section">
        <p>{i18n.t("files.resourceQueues.description")}</p>
        {loading ? (
          <div className="project-resource-queue-loading">
            <Spinner size={18} />
            <span>{i18n.t("common.loading")}</span>
          </div>
        ) : currentLoad?.status === "error" ? (
          <Callout icon="error" intent="danger">
            {i18n.t("files.resourceQueues.loadFailed")}
            <Button minimal small onClick={() => void refresh()}>{i18n.t("files.activity.retry")}</Button>
          </Callout>
        ) : summary?.status !== "connected" ? (
          <Callout icon="offline">{i18n.t("resourceManagement.resourceQueuesMissingDescription")}</Callout>
        ) : assignments.length ? (
          <div className="project-resource-queue-list">
            {assignments.map(({ assignment, isDefaultFallback, queue }) => (
              <article className="project-resource-queue-card" key={queue.queueId}>
                <div className="project-resource-queue-card__title">
                  <strong>{queue.name}</strong>
                  <Tag minimal>{queue.type === "vcpu" ? "vCPU" : "vGPU"}</Tag>
                  {assignment && <Tag minimal>{i18n.t(assignment === "branch-only"
                    ? "files.resourceQueues.branchOnlyAssignment"
                    : "files.resourceQueues.explicitAssignment")}</Tag>}
                  {isDefaultFallback && <Tag intent="primary" minimal>{i18n.t("files.resourceQueues.defaultAssignment")}</Tag>}
                </div>
                <dl>
                  <div>
                    <dt>{i18n.t("files.resourceQueues.capacity")}</dt>
                    <dd>{i18n.number(queue.limit)}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <Callout icon="info-sign">{i18n.t("files.resourceQueues.empty")}</Callout>
        )}
      </section>
    </>
  );
}
