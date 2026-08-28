import { Button, Callout, Icon, ProgressBar, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import { projectResourceQueueAssignments } from "./projectResourceQueuesModel";

type ProjectResourceQueuesDetailsPanelProps = {
  projectId: string;
  projectName: string;
  onClose: () => void;
};

export function ProjectResourceQueuesDetailsPanel({
  projectId,
  projectName,
  onClose
}: ProjectResourceQueuesDetailsPanelProps) {
  const i18n = useI18n();
  const requestSequence = useRef(0);
  const [summary, setSummary] = useState<ResourceManagementSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(false);
    try {
      const response = await apiGet<ResourceManagementSummaryResponse>("/api/resource-management/summary");
      if (sequence === requestSequence.current) setSummary(response);
    } catch {
      if (sequence === requestSequence.current) setError(true);
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [refresh]);

  const assignments = useMemo(
    () => projectResourceQueueAssignments(summary, projectId),
    [projectId, summary]
  );
  const connected = summary?.resourceQueues.status === "connected";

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
        {loading && !summary ? (
          <div className="project-resource-queue-loading">
            <Spinner size={18} />
            <span>{i18n.t("common.loading")}</span>
          </div>
        ) : error ? (
          <Callout icon="error" intent="danger">
            {i18n.t("files.resourceQueues.loadFailed")}
            <Button minimal small onClick={() => void refresh()}>{i18n.t("files.activity.retry")}</Button>
          </Callout>
        ) : !connected ? (
          <Callout icon="offline">{i18n.t("resourceManagement.resourceQueuesMissingDescription")}</Callout>
        ) : assignments.length ? (
          <div className="project-resource-queue-list">
            {assignments.map(({ assignment, queue }) => (
              <article className="project-resource-queue-card" key={queue.queueId}>
                <div className="project-resource-queue-card__title">
                  <strong>{queue.name}</strong>
                  <Tag minimal>{queue.type.toUpperCase()}</Tag>
                  {assignment === "default" ? <Tag intent="primary" minimal>{i18n.t("files.resourceQueues.defaultAssignment")}</Tag> : null}
                </div>
                <dl>
                  <div>
                    <dt>{i18n.t("files.resourceQueues.computeGroup")}</dt>
                    <dd>{queue.computeGroup || i18n.t("common.notReported")}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("files.resourceQueues.capacity")}</dt>
                    <dd>{queue.used} / {queue.limit}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("files.resourceQueues.queued")}</dt>
                    <dd>{queue.queued}</dd>
                  </div>
                </dl>
                <ProgressBar
                  aria-label={i18n.t("files.resourceQueues.utilization")}
                  intent={queue.utilization >= 0.9 ? "danger" : queue.utilization >= 0.7 ? "warning" : "primary"}
                  value={Math.max(0, Math.min(1, queue.utilization))}
                />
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
