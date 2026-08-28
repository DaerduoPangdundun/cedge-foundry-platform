import { Button, Callout, Icon, Spinner } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import type { PlatformProjectActivityItem } from "../../../shared/types";
import { useProjectActivity } from "./useProjectActivity";

type ProjectActivityDetailsPanelProps = {
  formatDate: (value?: string) => string;
  projectId: string;
  projectName: string;
  onClose: () => void;
};

const activityLabelKeys: Record<string, MessageKey> = {
  "project.created": "files.activity.projectCreated",
  "project.updated": "files.activity.projectUpdated",
  "project.member.updated": "files.activity.memberUpdated",
  "project.member.removed": "files.activity.memberRemoved",
  "project.resource.created": "files.activity.resourceCreated",
  "project.resource.updated": "files.activity.resourceUpdated",
  "project.resource.archived": "files.activity.resourceArchived",
  "project.resource.permanently_deleted": "files.activity.resourceDeleted",
  "project.resource.files.appended": "files.activity.filesAppended",
  "project.resource.files.replaced": "files.activity.filesReplaced",
  "project.resource.files.compacted": "files.activity.filesCompacted",
  "project.resource.file.branch.created": "files.activity.branchCreated"
};

function activityTarget(event: PlatformProjectActivityItem): string | null {
  return event.resourceId ?? event.resourceType ?? null;
}

export function ProjectActivityDetailsPanel({
  formatDate,
  projectId,
  projectName,
  onClose
}: ProjectActivityDetailsPanelProps) {
  const i18n = useI18n();
  const activity = useProjectActivity(projectId);

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{i18n.t("files.toolActivity")}</div>
          <div>
            <Icon icon="feed" />
            <strong>{projectName}</strong>
          </div>
        </div>
        <div className="project-activity-header-actions">
          <Button
            aria-label={i18n.t("files.activity.refresh")}
            disabled={activity.loading}
            icon="refresh"
            loading={activity.loading}
            minimal
            small
            onClick={() => void activity.refresh()}
          />
          <Button aria-label={i18n.t("files.closeDetails")} icon="cross" minimal onClick={onClose} />
        </div>
      </div>
      <section className="project-activity-section">
        <p>{i18n.t("files.activity.description")}</p>
        {activity.loading && !activity.events.length ? (
          <div className="project-activity-loading"><Spinner size={18} />{i18n.t("common.loading")}</div>
        ) : activity.error ? (
          <Callout icon="error" intent="danger">
            {i18n.t("files.activity.loadFailed")}
            <Button minimal small onClick={() => void activity.refresh()}>{i18n.t("files.activity.retry")}</Button>
          </Callout>
        ) : activity.events.length ? (
          <div className="project-activity-list">
            {activity.events.map((event) => {
              const labelKey = activityLabelKeys[event.eventType];
              const target = activityTarget(event);
              return (
                <article className="project-activity-item" key={event.eventId}>
                  <div className="project-activity-marker" aria-hidden="true" />
                  <div className="project-activity-main">
                    <strong>{labelKey ? i18n.t(labelKey) : event.eventType}</strong>
                    {target ? <span>{target}</span> : null}
                    <small>
                      {formatDate(event.createdAt)}
                      {event.actor ? ` · ${event.actor}` : ""}
                    </small>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="project-activity-empty">
            <Icon icon="history" size={24} />
            <strong>{i18n.t("files.activity.empty")}</strong>
            <span>{i18n.t("files.activity.emptyDescription")}</span>
          </div>
        )}
        {activity.hasMore ? (
          <Button
            fill
            loading={activity.loadingMore}
            onClick={() => void activity.loadMore()}
          >
            {i18n.t("files.activity.loadMore")}
          </Button>
        ) : null}
      </section>
    </>
  );
}
