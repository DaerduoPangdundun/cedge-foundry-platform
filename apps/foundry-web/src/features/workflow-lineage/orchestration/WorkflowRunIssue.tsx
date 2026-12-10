import type { WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";

export function workflowRunIssueKind(code: string): string {
  if (["value_path_missing", "step_output_missing", "invalid_agent_inputs"].includes(code)) return "input";
  if (["condition_number_required", "condition_scalar_required"].includes(code)) return "condition";
  if (["agent_version_unavailable", "logic_version_unavailable", "workflow_version_unavailable", "invalid_publication", "publication_mismatch"].includes(code)) return "version";
  if (["requester_unavailable", "project_forbidden", "project_archived", "execution_forbidden"].includes(code)) return "access";
  if (["agent_unavailable", "resource_unavailable", "resource_authority_unavailable", "logic_runtime_unavailable", "agent_runtime_unavailable", "logic_broker_unavailable"].includes(code)) return "dependency";
  if (["agent_failed", "agent_incomplete"].includes(code)) return "agent";
  if (["logic_failed", "logic_incomplete", "logic_review_required"].includes(code)) return "logic";
  return "generic";
}

export function WorkflowRunIssue({ run, i18n }: { run: WorkflowRunSummary; i18n: I18nApi }) {
  if (!run.errorCode) return null;
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const terminal = run.status === "interrupted" || run.status === "failed";
  const title = run.status === "interrupted" ? "issueInterrupted" : run.status === "failed" ? "issueFailed" : run.status === "retry_wait" ? "issueRetry" : "issueRetained";
  return <section className={`workflow-run-issue${terminal ? " is-terminal" : ""}`} role={terminal ? "alert" : "note"}>
    <h4>{t(title)}</h4><p>{t(`issue.${workflowRunIssueKind(run.errorCode)}`)}</p>
    {run.status === "interrupted" ? <p>{t("issueNoReplay")}</p> : run.status === "retry_wait" ? <p>{t("issueRetryHint")}</p> : null}
    <details><summary>{t("issueTechnical")}</summary><code>{run.errorCode}</code></details>
  </section>;
}
