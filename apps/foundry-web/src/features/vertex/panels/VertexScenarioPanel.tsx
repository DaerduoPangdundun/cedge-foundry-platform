import type {
  SimulationCapabilitiesResponse,
  SimulationMetric,
  SimulationProposalEvidenceResponse,
  SimulationRun,
  SimulationScenario,
  SimulationShadowComparisonResponse,
  SimulationTickPreviewResponse
} from "#shared/simulation";
import type { ActionTypeDefinition, ActionTypeValidationResponse } from "#shared/actions";
import type { VertexGraphScenarioObjective, VertexGraphScenarioParameter, VertexGraphScenarioRunParameter, VertexGraphState } from "#shared/vertex";
import { Button, ButtonGroup, Callout, FormGroup, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import type { VertexScenarioCandidateRanking } from "../domain/vertexScenarioModel";
import { VertexScenarioActionBuilder } from "./VertexScenarioActionBuilder";
import { VertexScenarioDecisionPanel } from "./VertexScenarioDecisionPanel";
import { useI18n } from "../../../i18n/context";

function parameterInput(value: VertexGraphScenarioRunParameter, raw: string): VertexGraphScenarioRunParameter {
  if (typeof value === "number") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (typeof value === "boolean") return raw === "true";
  if (value === null) return raw || null;
  return raw;
}

function latestMetrics(metrics: SimulationMetric[]): SimulationMetric[] {
  const latest = new Map<string, SimulationMetric>();
  for (const metric of metrics) {
    const key = `${metric.metricKey}:${metric.scopeType}:${metric.scopeId ?? ""}`;
    const current = latest.get(key);
    if (!current || current.tickIndex <= metric.tickIndex) latest.set(key, metric);
  }
  return [...latest.values()].sort((left, right) => left.metricKey.localeCompare(right.metricKey)).slice(0, 12);
}

export function VertexScenarioPanel({
  graph,
  scenarios,
  runs,
  metrics,
  comparison,
  tickPreview,
  actionTypes,
  actionValidations,
  capabilities,
  proposalEvidence,
  rankings,
  projectId,
  resourceId,
  canWrite,
  loading,
  onSelectScenario,
  onSetParameter,
  onAddAction,
  onRemoveAction,
  onSetActionTarget,
  onSetActionParameter,
  onAddObjective,
  onUpdateObjective,
  onRemoveObjective,
  onSelectRun,
  onSetBaseline,
  onRun,
  onPreviewTick,
  onAdvanceTick,
  onCompare,
  onRankCandidates
}: {
  graph: VertexGraphState;
  scenarios: SimulationScenario[];
  runs: SimulationRun[];
  metrics: SimulationMetric[];
  comparison: SimulationShadowComparisonResponse | null;
  tickPreview: SimulationTickPreviewResponse | null;
  actionTypes: ActionTypeDefinition[];
  actionValidations: ActionTypeValidationResponse[];
  capabilities: SimulationCapabilitiesResponse | null;
  proposalEvidence: SimulationProposalEvidenceResponse | null;
  rankings: VertexScenarioCandidateRanking[];
  projectId: string;
  resourceId: string;
  canWrite: boolean;
  loading: boolean;
  onSelectScenario: (scenarioId: string) => void;
  onSetParameter: (name: string, value: VertexGraphScenarioRunParameter) => void;
  onAddAction: (actionTypeId: string) => void;
  onRemoveAction: (stepId: string) => void;
  onSetActionTarget: (stepId: string, layerId: string) => void;
  onSetActionParameter: (stepId: string, name: string, value: VertexGraphScenarioParameter) => void;
  onAddObjective: (metricKey: string) => void;
  onUpdateObjective: (objectiveId: string, patch: Partial<VertexGraphScenarioObjective>) => void;
  onRemoveObjective: (objectiveId: string) => void;
  onSelectRun: (runId: string) => void;
  onSetBaseline: (runId: string) => void;
  onRun: () => void;
  onPreviewTick: () => void;
  onAdvanceTick: () => void;
  onCompare: () => void;
  onRankCandidates: () => void;
}) {
  const i18n = useI18n();
  const binding = graph.scenario;
  const activeScenario = scenarios.find((scenario) => scenario.scenarioId === binding?.scenarioId);
  const activeRun = runs.find((run) => run.runId === binding?.runId);
  const metricRows = latestMetrics(metrics);
  return (
    <section className="vertex-scenario-panel">
      <h3>{i18n.t("vertex.scenarioCaseStudy")}</h3>
      <FormGroup label={i18n.t("vertex.publishedScenario")}>
        <HTMLSelect fill disabled={!canWrite} value={binding?.scenarioId ?? ""} onChange={(event) => onSelectScenario(event.currentTarget.value)}>
          <option value="">{i18n.t("vertex.currentOperationalState")}</option>
          {scenarios.map((scenario) => <option key={scenario.scenarioId} value={scenario.scenarioId}>{scenario.name}</option>)}
        </HTMLSelect>
      </FormGroup>
      {binding ? (
        <>
          <div className="vertex-scenario-inputs">
            {Object.entries(binding.parameters).map(([name, value]) => (
              <FormGroup key={name} label={name}>
                {typeof value === "boolean" ? (
                  <HTMLSelect fill disabled={!canWrite} value={String(value)} onChange={(event) => onSetParameter(name, event.currentTarget.value === "true")}>
                    <option value="true">{i18n.t("vertex.true")}</option><option value="false">{i18n.t("vertex.false")}</option>
                  </HTMLSelect>
                ) : (
                  <InputGroup
                    disabled={!canWrite}
                    type={typeof value === "number" ? "number" : "text"}
                    value={value === null ? "" : String(value)}
                    onChange={(event) => onSetParameter(name, parameterInput(value, event.currentTarget.value))}
                  />
                )}
              </FormGroup>
            ))}
            {!Object.keys(binding.parameters).length ? <p className="vertex-muted">{i18n.t("vertex.noPrimitiveOverrides")}</p> : null}
          </div>
          <VertexScenarioActionBuilder
            scenario={activeScenario}
            steps={binding.actionSteps}
            layers={graph.layers}
            actionTypes={actionTypes}
            validations={actionValidations}
            projectId={projectId}
            resourceId={resourceId}
            canWrite={canWrite}
            onAdd={onAddAction}
            onRemove={onRemoveAction}
            onSetTarget={onSetActionTarget}
            onSetParameter={onSetActionParameter}
          />
          <Button fill intent="primary" icon="play" loading={loading} disabled={!canWrite} onClick={onRun}>{i18n.t("vertex.createCaseStudyRun")}</Button>
          <div className="vertex-runs">
            {runs.slice(0, 8).map((run) => (
              <button key={run.runId} type="button" className={binding.runId === run.runId ? "is-active" : ""} onClick={() => onSelectRun(run.runId)}>
                <strong>{run.runId}</strong><span>{i18n.status(run.status)}</span><small>{i18n.t("vertex.tick", { count: run.currentTick })}</small>
              </button>
            ))}
          </div>
          {activeRun ? (
            <>
              <ButtonGroup fill className="vertex-scenario-actions">
                <Button icon="eye-open" loading={loading} onClick={onPreviewTick}>{i18n.t("vertex.previewTick")}</Button>
                <Button icon="step-forward" loading={loading} disabled={!canWrite} onClick={onAdvanceTick}>{i18n.t("vertex.commitTick")}</Button>
              </ButtonGroup>
              {tickPreview ? (
                <Callout icon="eye-open" intent="primary">
                  {i18n.t("vertex.tickPreview", { tick: tickPreview.tick.tickIndex, events: tickPreview.events.length, metrics: tickPreview.metrics.length, states: tickPreview.states.length })}
                </Callout>
              ) : null}
              {proposalEvidence ? (
                <Callout icon="document" intent="success">
                  {i18n.t("vertex.proposalEvidence", { events: proposalEvidence.evidence.eventIds.length, metrics: proposalEvidence.evidence.metricIds.length, actions: proposalEvidence.evidence.proposalActions?.length ?? 0 })}
                </Callout>
              ) : null}
              <FormGroup label={i18n.t("vertex.baselineRun")}>
                <HTMLSelect fill value={binding.baselineRunId ?? ""} onChange={(event) => onSetBaseline(event.currentTarget.value)}>
                  <option value="">{i18n.t("vertex.selectBaseline")}</option>
                  {runs.filter((run) => run.runId !== binding.runId).map((run) => <option key={run.runId} value={run.runId}>{run.runId}</option>)}
                </HTMLSelect>
              </FormGroup>
              <Button fill icon="comparison" disabled={!binding.baselineRunId} loading={loading} onClick={onCompare}>{i18n.t("vertex.compareBaseline")}</Button>
            </>
          ) : null}
          {metricRows.length ? (
            <div className="vertex-metric-grid">
              {metricRows.map((metric) => <article key={metric.metricId}><span>{metric.metricKey}</span><strong>{metric.metricValue.toLocaleString(i18n.locale)}</strong><small>{metric.unit ?? i18n.t("vertex.tick", { count: metric.tickIndex })}</small></article>)}
            </div>
          ) : null}
          {comparison ? (
            <div className="vertex-comparison-results">
              <header><strong>{i18n.t("vertex.scenarioDelta")}</strong><Tag minimal>{i18n.t("vertex.metrics", { count: comparison.metrics.length })}</Tag></header>
              {comparison.metrics.slice(0, 20).map((metric, index) => (
                <article key={`${metric.metricKey}-${metric.scopeId ?? "all"}-${index}`}>
                  <span>{metric.metricKey}</span>
                  <small>{metric.baselineValue ?? "-"} {i18n.t("vertex.to")} {metric.candidateValue ?? "-"}</small>
                  <strong className={(metric.delta ?? 0) > 0 ? "is-positive" : (metric.delta ?? 0) < 0 ? "is-negative" : ""}>{metric.delta === undefined ? "-" : `${metric.delta > 0 ? "+" : ""}${metric.delta.toLocaleString()}`}</strong>
                </article>
              ))}
            </div>
          ) : null}
          <VertexScenarioDecisionPanel
            binding={binding}
            scenario={activeScenario}
            capabilities={capabilities}
            rankings={rankings}
            canWrite={canWrite}
            loading={loading}
            onAddObjective={onAddObjective}
            onUpdateObjective={onUpdateObjective}
            onRemoveObjective={onRemoveObjective}
            onRank={onRankCandidates}
          />
        </>
      ) : null}
    </section>
  );
}
