import { Button, Callout, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export function PipelineNotificationLayer({
  buildNotice,
  i18n,
  notice,
  onCloseBuildNotice,
  onCloseNotice
}: {
  buildNotice: string | null;
  i18n: I18nApi;
  notice: string | null;
  onCloseBuildNotice: () => void;
  onCloseNotice: () => void;
}) {
  const deploymentSuccessNotice = i18n.t("pipeline.deployPanel.successNotice");
  const noticeIntent = notice?.includes("failed") || notice?.includes(i18n.t("pipeline.notice.noRunnable"))
    ? "danger"
    : notice === deploymentSuccessNotice
    ? "success"
    : "primary";

  return (
    <>
      {notice ? (
        <Callout
          aria-live="polite"
          className={`pipeline-notice pipeline-notice-${noticeIntent}${notice === deploymentSuccessNotice ? " deployment-success" : ""}`}
          icon={notice === deploymentSuccessNotice ? "build" : "info-sign"}
          intent={noticeIntent}
          role="status"
        >
          <div className="pipeline-notice-content">
            <span>{notice}</span>
            <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onCloseNotice} small />
          </div>
        </Callout>
      ) : null}
      {buildNotice ? (
        <div className="pipeline-build-toast" role="status">
          <button aria-label={i18n.t("common.close")} type="button" onClick={onCloseBuildNotice}>
            <Icon icon="cross" />
          </button>
          <span>
            <Icon icon="tick-circle" />
            <strong>
              {buildNotice}
            </strong>
          </span>
          <small>{i18n.t("pipeline.deployPanel.buildCompleteAgo")}</small>
        </div>
      ) : null}
    </>
  );
}
