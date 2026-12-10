import { Button, Callout, Card, HTMLTable, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationDecisionsResponse
} from "#shared/applications";
import { useI18n } from "../../i18n/context";
import {
  executeGothamSimulationLaunch,
  gothamSimulationLaunchPersistence,
  loadGothamSimulationLaunchTemplates,
  restoreGothamSimulationLaunch,
  type GothamSimulationLaunchResult,
  type GothamSimulationLaunchProgress,
  type GothamSimulationLaunchTemplate,
  type GothamSimulationResultMetric
} from "./services/gothamSimulationLaunchClient";
import { GothamDecisionExplanation } from "./GothamDecisionExplanation";

type LaunchCatalogState =
  | { status: "loading" }
  | { status: "ready"; templates: GothamSimulationLaunchTemplate[] }
  | { status: "error"; message: string };

type LaunchExecutionState =
  | { status: "idle" }
  | { status: "running"; launchId: string; progress?: GothamSimulationLaunchProgress }
  | { status: "complete"; launchId: string; result: GothamSimulationLaunchResult }
  | { status: "error"; launchId: string; message: string };

type LaunchRestorationState =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "complete"; result: GothamSimulationLaunchResult }
  | { status: "error"; message: string };

export function GothamSimulationLaunch({
  application,
  decisions,
  onCompleted,
  onOpenReplay
}: {
  application: PlatformApplicationSummary;
  decisions: PlatformOperationalApplicationDecisionsResponse;
  onCompleted: () => void;
  onOpenReplay: (runId: string) => void;
}) {
  const i18n = useI18n();
  const [catalog, setCatalog] = useState<LaunchCatalogState>({ status: "loading" });
  const [execution, setExecution] = useState<LaunchExecutionState>({ status: "idle" });
  const [restorations, setRestorations] = useState<Record<string, LaunchRestorationState>>({});
  const proposalBindingKey = decisions.proposals
    .map((proposal) => `${proposal.proposalId}:${proposal.status}:${proposal.simulationEvidence?.candidateRunId ?? ""}`)
    .sort()
    .join("|");

  useEffect(() => {
    const controller = new AbortController();
    setCatalog({ status: "loading" });
    void loadGothamSimulationLaunchTemplates(application, controller.signal)
      .then((templates) => setCatalog({ status: "ready", templates }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setCatalog({ status: "error", message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [application.applicationId, application.version]);

  useEffect(() => {
    if (catalog.status !== "ready") return;
    const controller = new AbortController();
    const templates = catalog.templates;
    setRestorations(Object.fromEntries(templates.map((template) => [template.launchId, { status: "loading" }])));
    void Promise.all(templates.map(async (template) => {
      try {
        const result = await restoreGothamSimulationLaunch(template, decisions.proposals, controller.signal);
        return [template.launchId, result
          ? { status: "complete", result } as const
          : { status: "empty" } as const] as const;
      } catch (error) {
        if (controller.signal.aborted) return null;
        return [template.launchId, { status: "error", message: errorMessage(error) } as const] as const;
      }
    })).then((entries) => {
      if (!controller.signal.aborted) {
        setRestorations(Object.fromEntries(entries.filter((entry) => entry !== null)));
      }
    });
    return () => controller.abort();
  }, [application.applicationId, application.version, catalog, proposalBindingKey]);

  async function launch(template: GothamSimulationLaunchTemplate) {
    setExecution({ status: "running", launchId: template.launchId });
    try {
      const result = await executeGothamSimulationLaunch(
        template,
        decisions.proposals,
        undefined,
        (progress) => setExecution({ status: "running", launchId: template.launchId, progress })
      );
      setExecution({ status: "complete", launchId: template.launchId, result });
      onCompleted();
    } catch (error) {
      setExecution({ status: "error", launchId: template.launchId, message: errorMessage(error) });
    }
  }

  if (catalog.status === "ready" && catalog.templates.length === 0) return null;
  return (
    <section className="gotham-simulation-launch" aria-label={i18n.t("gotham.simulationLaunchTitle")}>
      <div className="gotham-simulation-launch__heading">
        <div>
          <h3>{i18n.t("gotham.simulationLaunchTitle")}</h3>
          <p>{i18n.t("gotham.simulationLaunchDescription")}</p>
        </div>
        <Tag icon="flows" intent="primary" minimal>{i18n.t("gotham.simulation")}</Tag>
      </div>
      {catalog.status === "loading" ? (
        <div className="gotham-simulation-launch__loading"><Spinner size={18} />{i18n.t("gotham.simulationLaunchLoading")}</div>
      ) : catalog.status === "error" ? (
        <Callout intent="warning" title={i18n.t("gotham.simulationLaunchUnavailable")}>{catalog.message}</Callout>
      ) : (
        <>
          <div className="gotham-simulation-launch__templates">
          {catalog.templates.map((template) => {
            const persistence = gothamSimulationLaunchPersistence(template);
            const restoration = restorations[template.launchId];
            const templateExecution = execution.status !== "idle" && execution.launchId === template.launchId
              ? execution
              : restoration?.status === "complete"
                ? { status: "complete" as const, launchId: template.launchId, result: restoration.result }
                : { status: "idle" as const };
            return (
              <Card className="gotham-simulation-launch__template" compact key={template.launchId}>
                <div className="gotham-simulation-launch__template-heading">
                  <div><strong>{template.title}</strong><small>{template.profileId}</small></div>
                  <Tag minimal>{template.provenance.fileName}</Tag>
                </div>
                <p>{template.description}</p>
                <div className="gotham-simulation-launch__classification">
                  <Tag icon="database" intent="success" minimal>
                    {i18n.t("gotham.simulationLaunchFacts", { count: template.inputClassification.facts.length })}
                  </Tag>
                  <Tag icon="lab-test" intent="warning" minimal>
                    {i18n.t("gotham.simulationLaunchAssumptions", { count: template.inputClassification.assumptions.length })}
                  </Tag>
                  <Tag icon={persistence === "proposal" ? "lock" : "timeline-events"} minimal>
                    {i18n.t(persistence === "proposal"
                      ? "gotham.simulationLaunchProposalOnly"
                      : "gotham.simulationLaunchEvidenceOnly")}
                  </Tag>
                </div>
                {template.truthBoundary ? (
                  <section className="gotham-simulation-launch__truth" aria-label={i18n.t("gotham.simulationTruthTitle")}>
                    <h4>{i18n.t("gotham.simulationTruthTitle")}</h4>
                    <TruthBoundaryRow intent="success" label={i18n.t("gotham.simulationTruthBaseline")} value={template.truthBoundary.baseline} />
                    <TruthBoundaryRow intent="warning" label={i18n.t("gotham.simulationTruthAssumptions")} value={template.truthBoundary.assumptions} />
                    <TruthBoundaryRow intent="primary" label={i18n.t("gotham.simulationTruthOutputs")} value={template.truthBoundary.outputs} />
                    <TruthBoundaryRow intent="none" label={i18n.t("gotham.simulationTruthGovernance")} value={template.truthBoundary.governance} />
                  </section>
                ) : null}
                <small className="gotham-simulation-launch__provenance">
                  {template.provenance.sha256.slice(0, 16)} · {template.bootstrap.body.savedObjectSetId}
                </small>
                {restoration?.status === "loading" && templateExecution.status === "idle" ? (
                  <div className="gotham-simulation-launch__loading"><Spinner size={16} />{i18n.t("gotham.simulationRestoreLoading")}</div>
                ) : null}
                {restoration?.status === "error" && templateExecution.status === "idle" ? (
                  <Callout compact intent="warning" title={i18n.t("gotham.simulationRestoreFailed")}>{restoration.message}</Callout>
                ) : null}
                {templateExecution.status === "running" && templateExecution.progress ? (
                  <Callout compact intent="primary" icon={<Spinner size={14} />} title={i18n.t(progressTranslationKey(templateExecution.progress.phase))}>
                    <span>{templateExecution.progress.runId}</span>
                    {templateExecution.progress.attempt !== undefined && templateExecution.progress.maxAttempts !== undefined ? (
                      <span> · {i18n.t("gotham.simulationLaunchWorkerAttempt", {
                        attempt: templateExecution.progress.attempt,
                        maxAttempts: templateExecution.progress.maxAttempts
                      })}</span>
                    ) : null}
                  </Callout>
                ) : null}
                {templateExecution.status === "complete" ? (
                  <>
                    <Callout compact intent="success" title={i18n.t("gotham.simulationLaunchComplete")}>
                      <span>{templateExecution.result.run.runId}</span>
                      {templateExecution.result.proposal ? <span> · {templateExecution.result.proposal.proposalId}</span> : null}
                    </Callout>
                    <GothamSimulationResult
                      result={templateExecution.result}
                      template={template}
                      onOpenReplay={onOpenReplay}
                    />
                  </>
                ) : templateExecution.status === "error" ? (
                  <Callout compact intent="danger" title={i18n.t("gotham.simulationLaunchFailed")}>{templateExecution.message}</Callout>
                ) : null}
                <Button
                  disabled={restoration?.status === "loading"}
                  icon="play"
                  intent="primary"
                  loading={templateExecution.status === "running"}
                  onClick={() => void launch(template)}
                  text={i18n.t(templateExecution.status === "complete" ? "gotham.simulationLaunchReplay" : "gotham.simulationLaunchRun")}
                />
              </Card>
            );
          })}
          </div>
        </>
      )}
    </section>
  );
}

function progressTranslationKey(phase: GothamSimulationLaunchProgress["phase"]) {
  if (phase === "leased") return "gotham.simulationLaunchWorkerRunning";
  if (phase === "retry_wait") return "gotham.simulationLaunchWorkerRetrying";
  return "gotham.simulationLaunchWorkerQueued";
}

function TruthBoundaryRow({
  intent,
  label,
  value
}: {
  intent: "success" | "warning" | "primary" | "none";
  label: string;
  value: string;
}) {
  return <div><Tag intent={intent === "none" ? undefined : intent} minimal>{label}</Tag><span>{value}</span></div>;
}

export interface GothamSimulationOptionProjection {
  objectId: string;
  label: string;
  strategy?: string;
  feasible?: boolean;
  pareto?: boolean;
  assumptions: string[];
  reasons: string[];
  metrics: Array<GothamSimulationResultMetric & { value?: string }>;
}

export function projectGothamSimulationOptions(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult
): GothamSimulationOptionProjection[] {
  const view = template.resultView;
  if (!view) return [];
  return result.ledger.states
    .filter((item) => item.objectTypeId === view.stateObjectTypeId)
    .map((item) => ({
      objectId: item.objectId,
      label: displayText(valueAt(item.state, view.labelField)) ?? item.objectId,
      ...(view.strategyField ? { strategy: displayText(valueAt(item.state, view.strategyField)) } : {}),
      ...(view.feasibleField ? { feasible: booleanValue(valueAt(item.state, view.feasibleField)) } : {}),
      ...(view.paretoField ? { pareto: booleanValue(valueAt(item.state, view.paretoField)) } : {}),
      assumptions: view.assumptionsField ? stringValues(valueAt(item.state, view.assumptionsField)) : [],
      reasons: view.reasonsField ? reasonValues(valueAt(item.state, view.reasonsField)) : [],
      metrics: view.metrics.map((metric) => ({
        ...metric,
        value: metricValue(valueAt(item.state, metric.field), metric.digits)
      }))
    }))
    .sort((left, right) => Number(Boolean(right.pareto)) - Number(Boolean(left.pareto)) || left.label.localeCompare(right.label));
}

function GothamSimulationResult({
  template,
  result,
  onOpenReplay
}: {
  template: GothamSimulationLaunchTemplate;
  result: GothamSimulationLaunchResult;
  onOpenReplay: (runId: string) => void;
}) {
  const i18n = useI18n();
  const options = projectGothamSimulationOptions(template, result);
  const binding = result.run.profileBinding;
  const isOpenManualClock = result.run.status === "running" && result.run.clockMode === "manual";
  const hasCommittedTick = result.ledger.events.length > 0 || result.ledger.metrics.length > 0 || result.ledger.states.length > 0;
  return (
    <section className="gotham-simulation-result" aria-label={template.resultView?.title ?? i18n.t("gotham.simulationResultTitle")}>
      <header>
        <div>
          <h4>{template.resultView?.title ?? i18n.t("gotham.simulationResultTitle")}</h4>
          <small>{result.run.runId}</small>
        </div>
        <div className="gotham-simulation-result__tags">
          <Tag intent="success" minimal>
            {isOpenManualClock ? i18n.t("gotham.simulationResultManualClockOpen") : result.run.status}
          </Tag>
          <Tag minimal>{i18n.t(hasCommittedTick ? "gotham.simulationResultTickCommitted" : "gotham.simulationResultTick", { count: result.run.currentTick })}</Tag>
          {binding?.solver ? <Tag minimal>{binding.solver.id} · v{binding.solver.version}</Tag> : null}
        </div>
      </header>
      <div className="gotham-simulation-result__ledger">
        <ResultDatum label={i18n.t("gotham.simulationResultObjects")} value={String(result.run.snapshot.objectCount ?? result.ledger.states.length)} />
        <ResultDatum label={i18n.t("gotham.simulationResultEvents")} value={String(result.ledger.events.length)} />
        <ResultDatum label={i18n.t("gotham.simulationResultMetrics")} value={String(result.ledger.metrics.length)} />
        <ResultDatum label={i18n.t("gotham.simulationResultStates")} value={String(result.ledger.states.length)} />
      </div>
      {result.reusedRun ? <Tag icon="history" intent="success" minimal>{i18n.t("gotham.simulationRestoredRun")}</Tag> : null}
      {options.length ? (
        <div className="gotham-simulation-result__options">
          {options.map((option) => (
            <Card className={`gotham-simulation-result__option${option.pareto ? " is-pareto" : ""}`} compact key={option.objectId}>
              <header>
                <div><strong>{option.label}</strong>{option.strategy ? <small>{option.strategy}</small> : null}</div>
                <div className="gotham-simulation-result__tags">
                  {option.pareto ? <Tag intent="primary" minimal>{i18n.t("gotham.simulationResultPareto")}</Tag> : null}
                  {option.feasible !== undefined ? (
                    <Tag intent={option.feasible ? "success" : "danger"} minimal>
                      {i18n.t(option.feasible ? "gotham.simulationResultFeasible" : "gotham.simulationResultInfeasible")}
                    </Tag>
                  ) : null}
                </div>
              </header>
              <div className="gotham-simulation-result__option-metrics">
                {option.metrics.map((metric) => (
                  <div key={metric.field}><span>{metric.label}</span><strong>{metric.value ?? "—"}{metric.value && metric.unit ? ` ${metric.unit}` : ""}</strong></div>
                ))}
              </div>
              {option.reasons.length ? <Callout compact intent="danger">{option.reasons.join(" · ")}</Callout> : null}
              {option.assumptions.length ? <small>{i18n.t("gotham.simulationResultAssumptions")}: {option.assumptions.join(" · ")}</small> : null}
            </Card>
          ))}
        </div>
      ) : null}
      {template.comparison && result.comparison ? (
        <GothamSimulationComparison definition={template.comparison} result={result.comparison} />
      ) : null}
      {result.comparisonDiagnostic ? (
        <Callout compact intent="warning" title={i18n.t("gotham.simulationRestoreComparisonFailed")}>{result.comparisonDiagnostic}</Callout>
      ) : null}
      <GothamDecisionExplanation
        onOpenReplay={onOpenReplay}
        options={options}
        result={result}
        template={template}
      />
      <footer>
        <small>{result.run.snapshot.frozenAt ?? result.run.createdAt} · {result.ledger.evidence.profileBinding?.parametersHash ?? "—"}</small>
        <Button icon="history" minimal onClick={() => onOpenReplay(result.run.runId)} text={i18n.t("gotham.simulationResultOpenReplay")} />
      </footer>
    </section>
  );
}

function GothamSimulationComparison({
  definition,
  result
}: {
  definition: NonNullable<GothamSimulationLaunchTemplate["comparison"]>;
  result: NonNullable<GothamSimulationLaunchResult["comparison"]>;
}) {
  const i18n = useI18n();
  const labels = new Map(definition.metrics.map((metric) => [metric.metricKey, metric]));
  return (
    <section className="gotham-simulation-comparison" aria-label={definition.label}>
      <header>
        <div><h4>{definition.label}</h4><small>{result.baselineRun.runId} → {result.response.runId}</small></div>
        <Tag icon="comparison" intent="primary" minimal>{i18n.t("gotham.simulationComparisonScenarioDelta")}</Tag>
      </header>
      <Callout compact icon="info-sign" intent="warning">{definition.disclaimer}</Callout>
      <HTMLTable compact striped>
        <thead><tr>
          <th>{i18n.t("gotham.simulationComparisonOption")}</th>
          <th>{i18n.t("gotham.simulationComparisonMetric")}</th>
          <th>{i18n.t("gotham.simulationComparisonBaseline")}</th>
          <th>{i18n.t("gotham.simulationComparisonCandidate")}</th>
          <th>{i18n.t("gotham.simulationComparisonDelta")}</th>
        </tr></thead>
        <tbody>
          {result.response.metrics.map((metric, index) => {
            const definitionMetric = labels.get(metric.metricKey);
            const direction = comparisonDirection(metric.delta, definitionMetric?.favorable ?? "neutral");
            return (
              <tr key={`${metric.metricKey}:${metric.scopeType}:${metric.scopeId ?? ""}:${index}`}>
                <td>{String(metric.dimensions.optionId ?? metric.scopeId ?? metric.scopeType)}</td>
                <td>{definitionMetric?.label ?? metric.metricKey}</td>
                <td>{comparisonValue(metric.baselineValue, metric.unit)}</td>
                <td>{comparisonValue(metric.candidateValue, metric.unit)}</td>
                <td><Tag intent={direction === "better" ? "success" : direction === "worse" ? "danger" : undefined} minimal>
                  {comparisonDelta(metric.delta, metric.unit)}
                </Tag></td>
              </tr>
            );
          })}
        </tbody>
      </HTMLTable>
      <small>{result.response.snapshotId} · {result.response.profileBinding.parametersHash}</small>
    </section>
  );
}

function comparisonDirection(delta: number | undefined, favorable: "lower" | "higher" | "neutral"): "better" | "worse" | "neutral" {
  if (delta === undefined || delta === 0 || favorable === "neutral") return "neutral";
  return (favorable === "lower" ? delta < 0 : delta > 0) ? "better" : "worse";
}

function comparisonValue(value: number | undefined, unit: string | undefined): string {
  return value === undefined ? "—" : `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
}

function comparisonDelta(value: number | undefined, unit: string | undefined): string {
  if (value === undefined) return "—";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
}

function ResultDatum({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function valueAt(record: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((value, segment) => (
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)[segment]
      : undefined
  ), record);
}

function displayText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function stringValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
}

function reasonValues(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string" && item.trim()) return [item.trim()];
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    return [displayText(record.message) ?? displayText(record.code)].filter((text): text is string => Boolean(text));
  });
}

function metricValue(value: unknown, digits = 1): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value.toLocaleString(undefined, { maximumFractionDigits: digits });
  return displayText(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
