import type { WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";

export function WorkflowRunReview({ run, busy, enabled, i18n, onDecide }: { run: WorkflowRunSummary; busy: boolean; enabled: boolean; i18n: I18nApi; onDecide: (outcome: "approved" | "rejected") => void }) {
  if (run.status !== "waiting_approval") return null;
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  return <section className="workflow-run-review" aria-label={t("reviewInstructions")}>
    <h4>{t("reviewInstructions")}</h4>
    {run.approval?.instructions ? <p className="workflow-run-review-instructions">{run.approval.instructions}</p> : <p>{t("reviewContext")}</p>}
    {run.canDecide && run.approval ? <div><button type="button" className="workflow-catalog-primary" disabled={busy || !enabled} onClick={() => onDecide("approved")}>{t("approve")}</button><button type="button" disabled={busy || !enabled} onClick={() => onDecide("rejected")}>{t("reject")}</button></div> : <p>{t("cannotDecide")}</p>}
    {run.approval?.mode === "administrator_single" ? <small>{t("singleAdminReview")}</small> : null}
  </section>;
}
