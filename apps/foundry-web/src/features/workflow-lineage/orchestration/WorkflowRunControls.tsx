import type { WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";

export function WorkflowRunControls({ run, enabled, busy, i18n, onAction }: {
  run: WorkflowRunSummary; enabled: boolean; busy: boolean; i18n: I18nApi;
  onAction: (action: "cancel" | "retry") => void;
}) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  if (!run.canCancel && !run.canRetry) return null;
  return <section className="workflow-run-controls" aria-label={t("controls")}>
    {run.canCancel ? <div><button type="button" disabled={busy} onClick={() => onAction("cancel")}>{t("stop")}</button><p>{t("stopHint")}</p></div> : null}
    {run.canRetry ? <div><button type="button" disabled={!enabled || busy} onClick={() => onAction("retry")}>{t("retryStep")}</button><p>{t("retryStepHint")}</p></div> : null}
  </section>;
}
