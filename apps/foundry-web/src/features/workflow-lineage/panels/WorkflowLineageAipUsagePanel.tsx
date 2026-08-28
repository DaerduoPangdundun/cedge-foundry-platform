import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import type {
  WorkflowLineageAipUsage,
  WorkflowLineageAipUsageMetric,
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";

export function workflowLineageAipUsage(node: WorkflowLineageNode): WorkflowLineageAipUsage | null {
  if (!node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const payload = node.payload as Record<string, unknown>;
  const direct = payload.workflowLineageAipUsage;
  if (direct && typeof direct === "object" && !Array.isArray(direct)) return direct as WorkflowLineageAipUsage;
  const logic = payload.workflowLineageLogic;
  if (!logic || typeof logic !== "object" || Array.isArray(logic)) return null;
  const usage = (logic as Record<string, unknown>).usage;
  return usage && typeof usage === "object" && !Array.isArray(usage) ? usage as WorkflowLineageAipUsage : null;
}

export function workflowLineageAipUsageValue(
  usage: WorkflowLineageAipUsage,
  metric: WorkflowLineageAipUsageMetric,
  outcome: WorkflowLineageAipUsageOutcome
): number {
  if (metric === "model_requests") {
    return outcome === "successful" ? usage.successfulRequests : outcome === "rate_limited" ? usage.rateLimitedRequests : usage.attemptedRequests;
  }
  return outcome === "successful" ? usage.successfulTokens : outcome === "rate_limited" ? usage.rateLimitedTokens : usage.attemptedTokens;
}

export function WorkflowLineageAipUsagePanel({
  i18n,
  metric,
  nodes,
  outcome,
  onClose,
  onMetricChange,
  onOutcomeChange
}: {
  i18n: I18nApi;
  metric: WorkflowLineageAipUsageMetric;
  nodes: WorkflowLineageNode[];
  outcome: WorkflowLineageAipUsageOutcome;
  onClose: () => void;
  onMetricChange: (metric: WorkflowLineageAipUsageMetric) => void;
  onOutcomeChange: (outcome: WorkflowLineageAipUsageOutcome) => void;
}) {
  const rows = nodes.flatMap((node) => {
    const usage = workflowLineageAipUsage(node);
    return usage ? [{ node, usage, value: workflowLineageAipUsageValue(usage, metric, outcome) }] : [];
  });
  const series = useMemo(() => {
    const points = new Map<string, number>();
    rows.forEach(({ usage }) => usage.series.forEach((point) => {
      const value = metric === "model_requests"
        ? outcome === "successful" ? point.successfulRequests : outcome === "rate_limited" ? point.rateLimitedRequests : point.attemptedRequests
        : outcome === "successful" ? point.successfulTokens : outcome === "rate_limited" ? point.rateLimitedTokens : point.attemptedTokens;
      points.set(point.timestamp, (points.get(point.timestamp) ?? 0) + value);
    }));
    return Array.from(points.entries()).sort(([left], [right]) => left.localeCompare(right));
  }, [metric, outcome, rows]);
  const max = Math.max(1, ...series.map(([, value]) => value));
  const polyline = series.map(([, value], index) => {
    const x = series.length === 1 ? 320 : 20 + index * (600 / Math.max(1, series.length - 1));
    const y = 126 - (value / max) * 100;
    return `${x},${y}`;
  }).join(" ");
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const totalRuns = rows.reduce((sum, row) => sum + row.usage.runCount, 0);
  const rateLimited = rows.reduce((sum, row) => sum + row.usage.rateLimitedRequests, 0);

  return (
    <section className="workflow-lineage-aip-usage-panel" data-testid="workflow-lineage-aip-usage-panel">
      <header>
        <div><Icon icon="timeline-line-chart" /><span><strong>{i18n.t("workflowLineage.aipUsage.title")}</strong><small>{i18n.t("workflowLineage.aipUsage.source")}</small></span></div>
        <div className="workflow-lineage-aip-usage-controls">
          <HTMLSelect aria-label={i18n.t("workflowLineage.aipUsage.metric")} onChange={(event) => onMetricChange(event.currentTarget.value as WorkflowLineageAipUsageMetric)} value={metric}>
            <option value="model_requests">{i18n.t("workflowLineage.aipUsage.modelRequests")}</option>
            <option value="token_usage">{i18n.t("workflowLineage.aipUsage.tokenUsage")}</option>
          </HTMLSelect>
          <HTMLSelect aria-label={i18n.t("workflowLineage.aipUsage.outcome")} onChange={(event) => onOutcomeChange(event.currentTarget.value as WorkflowLineageAipUsageOutcome)} value={outcome}>
            <option value="successful">{i18n.t("workflowLineage.aipUsage.successful")}</option>
            <option value="attempted">{i18n.t("workflowLineage.aipUsage.attempted")}</option>
            <option value="rate_limited">{i18n.t("workflowLineage.aipUsage.rateLimited")}</option>
          </HTMLSelect>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
        </div>
      </header>
      <div className="workflow-lineage-aip-usage-summary">
        <span><strong>{i18n.number(total)}</strong><small>{metric === "model_requests" ? i18n.t("workflowLineage.aipUsage.requests") : i18n.t("workflowLineage.aipUsage.tokens")}</small></span>
        <span><strong>{i18n.number(totalRuns)}</strong><small>{i18n.t("workflowLineage.aipUsage.runs")}</small></span>
        <span><strong>{i18n.number(rateLimited)}</strong><small>{i18n.t("workflowLineage.aipUsage.rateLimited")}</small></span>
      </div>
      <div className="workflow-lineage-aip-usage-chart">
        {series.length ? (
          <svg aria-label={i18n.t("workflowLineage.aipUsage.chart")} preserveAspectRatio="none" role="img" viewBox="0 0 640 145">
            <line x1="20" x2="620" y1="126" y2="126" />
            <polyline fill="none" points={polyline} />
            {series.map(([timestamp, value], index) => {
              const x = series.length === 1 ? 320 : 20 + index * (600 / Math.max(1, series.length - 1));
              const y = 126 - (value / max) * 100;
              return <circle key={timestamp} cx={x} cy={y} r="4"><title>{`${new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(new Date(timestamp))}: ${i18n.number(value)}`}</title></circle>;
            })}
          </svg>
        ) : <div className="workflow-lineage-aip-usage-empty"><Icon icon="timeline-line-chart" />{i18n.t("workflowLineage.aipUsage.noData")}</div>}
      </div>
      <div className="workflow-lineage-aip-usage-resources">
        {rows.map(({ node, value }) => <span key={node.id}><i style={{ background: "#d64583" }} /><strong>{node.label}</strong><Tag minimal>{i18n.number(value)}</Tag></span>)}
      </div>
    </section>
  );
}
