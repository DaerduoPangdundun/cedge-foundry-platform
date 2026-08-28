// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { HTMLTable, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { LogicFunctionMonitoringResponse } from "#shared/logic";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type { WorkshopResourceBinding } from "../model";
import type { PlacedWidget } from "../workshopTypes";

export function WorkshopFunctionObservabilityWidget({
  resourceBinding,
  widget
}: {
  resourceBinding: WorkshopResourceBinding | null;
  widget: PlacedWidget;
}) {
  const i18n = useI18n();
  const [response, setResponse] = useState<LogicFunctionMonitoringResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const functionId = widget.functionId?.trim() ?? "";

  useEffect(() => {
    if (!functionId) {
      setResponse(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    const query = new URLSearchParams({
      from: from.toISOString(),
      to: to.toISOString(),
      ...(resourceBinding?.projectId ? { projectId: resourceBinding.projectId } : {})
    });
    setResponse(null);
    setError(null);
    void apiGet<LogicFunctionMonitoringResponse>(
      `/api/logic/functions/${encodeURIComponent(functionId)}/monitoring?${query}`,
      { signal: controller.signal }
    ).then(setResponse).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => controller.abort();
  }, [functionId, resourceBinding?.projectId]);

  if (!functionId) {
    return <p className="workshop-widget-empty">{i18n.t("workshop.functionObservability.configure")}</p>;
  }
  if (error) return <p className="workshop-widget-empty" role="alert">{error}</p>;
  if (!response) return <Spinner size={22} />;
  const monitoring = response.monitoring;
  return (
    <div className="workshop-function-observability">
      <header>
        <strong>{functionId}</strong>
        <Tag minimal>30d</Tag>
      </header>
      <div className="definition-grid">
        <span><strong>{i18n.number(monitoring.runs)}</strong><small>{i18n.t("ontology.functionMonitoringRuns")}</small></span>
        <span><strong>{i18n.number(monitoring.failures)}</strong><small>{i18n.t("ontology.functionMonitoringFailures")}</small></span>
        <span><strong>{monitoring.durationP95Ms === undefined ? "-" : `${i18n.number(monitoring.durationP95Ms)} ms`}</strong><small>{i18n.t("ontology.functionMonitoringP95")}</small></span>
      </div>
      <HTMLTable compact striped>
        <thead><tr><th>{i18n.t("ontology.functionVersionLabel")}</th><th>{i18n.t("ontology.functionMonitoringRuns")}</th><th>{i18n.t("ontology.functionMonitoringFailures")}</th></tr></thead>
        <tbody>
          {monitoring.versions.slice(0, 7).map((version) => (
            <tr key={version.version}><td>{version.version}</td><td>{i18n.number(version.runs)}</td><td>{i18n.number(version.failures)}</td></tr>
          ))}
        </tbody>
      </HTMLTable>
    </div>
  );
}
