import type { WorkflowRunSummary } from "#shared/workflow-orchestration";
import type { I18nApi } from "../../../i18n";

export function WorkflowRunProgress({ run, i18n, selectedNodeId, navigableNodes, onInspectStep }: { run: WorkflowRunSummary; i18n: I18nApi; selectedNodeId?: string; navigableNodes?: ReadonlySet<string>; onInspectStep?: (nodeId: string) => void }) {
  const t = (key: string) => i18n.t(`workflowLineage.run.${key}` as never);
  const format = (value: string) => Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value)) : "—";
  return <section className="workflow-run-progress" aria-label={t("progress")}>
    <h4>{t("progress")}</h4>
    <p className="workflow-run-note">{t("created")} <time dateTime={run.createdAt}>{format(run.createdAt)}</time></p>
    {run.progress ? <>
      {run.progress.truncated ? <p className="workflow-run-note">{t("progressTruncated")}</p> : null}
      {run.progress.entries.length ? <ol>{run.progress.entries.map(entry => <li key={entry.sequence} data-kind={entry.kind} data-selected={selectedNodeId === entry.nodeId || undefined}>
        {onInspectStep && navigableNodes?.has(entry.nodeId) ? <button type="button" className="workflow-run-locate-step" aria-label={`${t("inspectStep")}: ${entry.nodeLabel}`} aria-pressed={selectedNodeId === entry.nodeId} onClick={() => onInspectStep(entry.nodeId)}><strong>{entry.nodeLabel}</strong><span aria-hidden="true">↗</span></button> : <strong>{entry.nodeLabel}</strong>}
        <span>{t(`event.${entry.kind}`)}{entry.outcome ? ` · ${t(`outcome.${entry.outcome}`)}` : ""}</span>
        <time dateTime={entry.at}>{format(entry.at)}</time>
        {entry.attempt !== undefined ? <small>{t("attempt")} {i18n.number(entry.attempt)}</small> : null}
      </li>)}</ol> : <p className="workflow-run-note">{t("progressPending")}</p>}
    </> : <p className="workflow-run-note">{t("progressUnavailable")}</p>}
  </section>;
}
