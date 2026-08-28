import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type { AgentStudioOperatorDiagnostics } from "../model/agentRuntimeDiagnostics";
import { formatUsd, summarizeAgentUsage } from "../model/agentUsageMetrics";
import "./AgentOperationalPanel.css";

export function AgentUsagePanel({
  runs,
  diagnostics,
  runsLoading,
  runsError,
  diagnosticsLoading,
  diagnosticsError,
  onRefreshDiagnostics
}: {
  runs: PlatformAgentRunRecord[];
  diagnostics: AgentStudioOperatorDiagnostics | null;
  runsLoading: boolean;
  runsError: string | null;
  diagnosticsLoading: boolean;
  diagnosticsError: string | null;
  onRefreshDiagnostics: () => void;
}) {
  const i18n = useI18n();
  const metrics = summarizeAgentUsage(runs);
  const providerCard = diagnostics?.cards.find((card) => card.id === "provider-usage");

  return (
    <section className="agent-operational-panel" aria-label={i18n.t("agentStudio.usage.title")}>
      <header>
        <span><Icon icon="chart" /><h2>{i18n.t("agentStudio.usage.title")}</h2></span>
        <Button
          icon="refresh"
          minimal
          small
          loading={diagnosticsLoading}
          onClick={onRefreshDiagnostics}
          title={i18n.t("agentStudio.usage.refresh")}
          aria-label={i18n.t("agentStudio.usage.refresh")}
        />
      </header>
      <p>{i18n.t("agentStudio.usage.description")}</p>
      <small className="agent-operational-panel__scope">{i18n.t("agentStudio.usage.scope")}</small>
      {runsLoading ? <div className="agent-operational-panel__loading"><Spinner size={18} />{i18n.t("agentStudio.usage.loading")}</div> : null}
      {runsError ? <Callout intent="danger">{runsError}</Callout> : null}
      {diagnosticsError ? <Callout intent="warning">{diagnosticsError}</Callout> : null}
      {!runsLoading && !runsError && !runs.length ? <Callout icon="info-sign">{i18n.t("agentStudio.usage.empty")}</Callout> : null}
      <div className="agent-operational-panel__grid">
        <Metric label={i18n.t("agentStudio.usage.inputTokens")} value={numberOrDash(metrics.inputTokens, i18n)} />
        <Metric label={i18n.t("agentStudio.usage.outputTokens")} value={numberOrDash(metrics.outputTokens, i18n)} />
        <Metric label={i18n.t("agentStudio.usage.totalTokens")} value={numberOrDash(metrics.totalTokens, i18n)} />
        <Metric label={i18n.t("agentStudio.usage.providerCalls")} value={numberOrDash(metrics.providerCalls, i18n)} />
        <Metric label={i18n.t("agentStudio.usage.toolCalls")} value={i18n.number(metrics.toolCalls)} />
        <Metric label={i18n.t("agentStudio.usage.estimatedCost")} value={formatUsd(metrics.estimatedCostUsd)} />
      </div>
      <section className="agent-operational-panel__section">
        <header><h3>{i18n.t("agentStudio.usage.models")}</h3><Tag minimal>{i18n.number(metrics.models.length)}</Tag></header>
        <p>{metrics.models.length ? metrics.models.join(", ") : i18n.t("agentStudio.usage.modelsUnavailable")}</p>
      </section>
      <section className="agent-operational-panel__section">
        <header><h3>{i18n.t("agentStudio.usage.providerPressure")}</h3></header>
        {providerCard ? (
          <div className="agent-operational-panel__provider">
            <header><strong>{i18n.t("agentStudio.usage.providerPressure")}</strong><Tag minimal intent={providerIntent(providerCard.status)}>{providerStatusLabel(providerCard.status, i18n)}</Tag></header>
            <dl>{providerCard.metrics.map((metric) => <div key={metric.label}><dt>{providerMetricLabel(metric.label, i18n)}</dt><dd>{metric.value}</dd></div>)}</dl>
          </div>
        ) : <Callout icon="info-sign">{i18n.t("agentStudio.usage.providerPressureUnavailable")}</Callout>}
      </section>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="agent-operational-panel__metric"><span>{label}</span><strong>{value}</strong></div>;
}

function numberOrDash(value: number | null, i18n: ReturnType<typeof useI18n>): string {
  return value === null ? "-" : i18n.number(value);
}

function providerIntent(status: string): "none" | "success" | "warning" | "danger" {
  if (status === "critical") return "danger";
  if (status === "warning") return "warning";
  if (status === "ok") return "success";
  return "none";
}

function providerMetricLabel(label: string, i18n: ReturnType<typeof useI18n>): string {
  const keyByLabel: Record<string, "windows" | "maxUsage" | "warning" | "critical" | "alerts"> = {
    windows: "windows",
    "max usage": "maxUsage",
    warning: "warning",
    critical: "critical",
    alerts: "alerts"
  };
  const key = keyByLabel[label];
  return key ? i18n.t(`agentStudio.usage.providerMetric.${key}`) : label;
}

function providerStatusLabel(status: string, i18n: ReturnType<typeof useI18n>): string {
  const keyByStatus: Record<string, "idle" | "ok" | "warning" | "critical"> = {
    idle: "idle",
    ok: "ok",
    warning: "warning",
    critical: "critical"
  };
  const key = keyByStatus[status];
  return key ? i18n.t(`agentStudio.usage.providerStatus.${key}`) : i18n.status(status);
}
