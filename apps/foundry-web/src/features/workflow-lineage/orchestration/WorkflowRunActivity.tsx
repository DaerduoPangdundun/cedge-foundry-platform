import { useEffect, useState } from "react";
import type { WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";

/** A scheduled time is not proof that the worker has dispatched another attempt. */
export function WorkflowRunActivity({ run, stale, i18n }: { run: WorkflowRunSummary; stale: boolean; i18n: I18nApi }) {
  const [now, setNow] = useState(Date.now);
  const retryTime = run.status === "retry_wait" && run.retryAt ? Date.parse(run.retryAt) : NaN;
  useEffect(() => {
    setNow(Date.now());
    if (stale || !Number.isFinite(retryTime)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run.runId, run.status, retryTime, stale]);
  if (!["ready", "invoking", "waiting_native", "retry_wait", "cancel_requested"].includes(run.status)) return null;
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const attempt = [...(run.progress?.entries ?? [])].reverse().find(entry => entry.nodeId === run.nodeId && entry.attempt !== undefined && ["invocation_started", "invocation_failed", "retry_scheduled"].includes(entry.kind))?.attempt;
  const seconds = Math.max(0, Math.ceil((retryTime - now) / 1000));
  const message = run.status === "ready" ? "activityQueued" : run.status === "invoking" ? "activityInvoking" : run.status === "waiting_native" ? "activityNative" : run.status === "cancel_requested" ? "activityCancelRequested" : "activityRetry";
  return <section className="workflow-run-activity" aria-label={t("activity")}>
    <h4>{t(message)}</h4>
    <p>{t(`${message}Hint`)}</p>
    {attempt !== undefined && Number.isSafeInteger(attempt) && attempt >= 1 ? <p>{t("attempt")} {i18n.number(attempt)}</p> : null}
    {run.status === "retry_wait" ? Number.isFinite(retryTime) ? <>
      <p>{t("plannedRetry")} <time dateTime={run.retryAt}>{new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(retryTime))}</time></p>
      {!stale ? <p aria-live="off">{seconds > 0 ? i18n.t("workflowLineage.run.retryCountdown" as never, { seconds: i18n.number(seconds) }) : t("retryDue")}</p> : null}
    </> : <p>{t("retryScheduleUnavailable")}</p> : null}
    {stale ? <p className="workflow-run-activity-stale">{t("activityStale")}</p> : null}
  </section>;
}
