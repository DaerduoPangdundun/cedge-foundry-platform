import { Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { monitoringPercent, summarizeAgentMonitoring } from "../model/agentMonitoringMetrics";
import "./AgentOperationalPanel.css";

export function AgentMonitoringPanel({ runs, loading, error }: {
  runs: PlatformAgentRunRecord[];
  loading: boolean;
  error: string | null;
}) {
  const i18n = useI18n();
  const metrics = summarizeAgentMonitoring(runs);
  const recentRuns = [...runs]
    .sort((left, right) => runTime(right).localeCompare(runTime(left)))
    .slice(0, 8);

  return (
    <section className="agent-operational-panel" aria-label={i18n.t("agentStudio.monitoring.title")}>
      <header>
        <span><Icon icon="timeline-events" /><h2>{i18n.t("agentStudio.monitoring.title")}</h2></span>
      </header>
      <p>{i18n.t("agentStudio.monitoring.description")}</p>
      <small className="agent-operational-panel__scope">{i18n.t("agentStudio.monitoring.scope")}</small>
      {loading ? <div className="agent-operational-panel__loading"><Spinner size={18} />{i18n.t("agentStudio.monitoring.loading")}</div> : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {!loading && !error && !runs.length ? <Callout icon="info-sign">{i18n.t("agentStudio.monitoring.empty")}</Callout> : null}
      {runs.length ? (
        <>
          <div className="agent-operational-panel__grid">
            <Metric label={i18n.t("agentStudio.monitoring.totalRuns")} value={i18n.number(metrics.totalRuns)} />
            <Metric label={i18n.t("agentStudio.monitoring.completionRate")} value={monitoringPercent(metrics.completionPercent)} />
            <Metric label={i18n.t("agentStudio.monitoring.completedRuns")} value={i18n.number(metrics.completedRuns)} />
            <Metric label={i18n.t("agentStudio.monitoring.failedRuns")} value={i18n.number(metrics.failedRuns)} />
            <Metric label={i18n.t("agentStudio.monitoring.incompleteRuns")} value={i18n.number(metrics.incompleteRuns)} />
            <Metric label={i18n.t("agentStudio.monitoring.runtimeErrors")} value={i18n.number(metrics.runtimeErrors)} />
            <Metric label={i18n.t("agentStudio.monitoring.sessionEvents")} value={i18n.number(metrics.sessionEvents)} />
            <Metric label={i18n.t("agentStudio.monitoring.toolCalls")} value={i18n.number(metrics.toolCalls)} />
          </div>
          <section className="agent-operational-panel__section" aria-label={i18n.t("agentStudio.monitoring.feedbackTitle")}>
            <header>
              <h3>{i18n.t("agentStudio.monitoring.feedbackTitle")}</h3>
              <Tag minimal>{i18n.number(metrics.feedbackResponses)}</Tag>
            </header>
            {metrics.feedbackResponses ? (
              <div className="agent-operational-panel__grid">
                <Metric
                  label={i18n.t("agentStudio.monitoring.helpfulFeedback")}
                  value={`${monitoringPercent(metrics.helpfulPercent)} · ${i18n.number(metrics.helpfulFeedback)}`}
                />
                <Metric
                  label={i18n.t("agentStudio.monitoring.unhelpfulFeedback")}
                  value={`${monitoringPercent(metrics.unhelpfulPercent)} · ${i18n.number(metrics.unhelpfulFeedback)}`}
                />
              </div>
            ) : <Callout icon="info-sign">{i18n.t("agentStudio.monitoring.feedbackEmpty")}</Callout>}
          </section>
          <section className="agent-operational-panel__section">
            <header><h3>{i18n.t("agentStudio.monitoring.recentRuns")}</h3><Tag minimal>{i18n.number(recentRuns.length)}</Tag></header>
            <div className="agent-operational-panel__runs">
              {recentRuns.map((run) => (
                <article className="agent-operational-panel__run" key={run.runId}>
                  <header>
                    <code>{compactId(run.runId)}</code>
                    <Tag minimal intent={run.status === "failed" ? "danger" : run.status === "completed" ? "success" : "warning"}>
                      {i18n.status(run.status)}
                    </Tag>
                  </header>
                  <p title={run.input}>{run.input || i18n.t("agentStudio.monitoring.emptyInput")}</p>
                  <small>{formatTime(runTime(run), i18n)} · {i18n.t("agentStudio.monitoring.toolCallsShort", { count: i18n.number(run.toolCalls.length) })}</small>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="agent-operational-panel__metric"><span>{label}</span><strong>{value}</strong></div>;
}

function runTime(run: PlatformAgentRunRecord): string {
  return run.createdAt || run.generatedAt;
}

function formatTime(value: string, i18n: ReturnType<typeof useI18n>): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : i18n.dateTime(date);
}

function compactId(value: string): string {
  return value.length > 28 ? `${value.slice(0, 8)}...${value.slice(-12)}` : value;
}
