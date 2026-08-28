import { Button, ButtonGroup, Callout, Card, Collapse, Intent, Spinner, Tag, TextArea } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/context";
import type {
  SimulationSystemDraftPlanningPanelData,
  SimulationSystemDraftFixtureMaturityLevel,
  SimulationSystemDraftPlanningPanelOptions
} from "./clients";
import {
  loadSimulationSystemDraftPlanningPanelData,
  parseSimulationSystemDraftPlanningBaseline
} from "./clients";
import { SimulationSystemDraftPlanningPanel } from "./SimulationSystemDraftPlanningPanel";

const DEFAULT_SIMULATION_PLANNING_OPTIONS: SimulationSystemDraftPlanningPanelOptions = {};
const SIMULATION_PLANNING_TARGET_LEVELS: SimulationSystemDraftFixtureMaturityLevel[] = [
  "basic_ready",
  "derived_ready",
  "async_ready"
];

export interface SimulationSystemDraftPlanningPanelLoaderProps {
  autoLoad?: boolean;
  options?: SimulationSystemDraftPlanningPanelOptions;
}

export function SimulationSystemDraftPlanningPanelLoader({
  autoLoad = true,
  options = DEFAULT_SIMULATION_PLANNING_OPTIONS
}: SimulationSystemDraftPlanningPanelLoaderProps) {
  const i18n = useI18n();
  const [data, setData] = useState<SimulationSystemDraftPlanningPanelData | null>(null);
  const [baselineJson, setBaselineJson] = useState("");
  const [baselineIssues, setBaselineIssues] = useState<string[]>([]);
  const [baselineOpen, setBaselineOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const baselineJsonRef = useRef("");
  const [targetLevel, setTargetLevel] = useState<SimulationSystemDraftFixtureMaturityLevel>(
    () => options.targetLevel ?? "async_ready"
  );
  const baselinePreview = useMemo(() => baselineFromJson(baselineJson), [baselineJson]);

  const load = useCallback(async () => {
    const baseline = baselineFromJson(baselineJsonRef.current);
    if (baseline?.status === "rejected") {
      setBaselineIssues(baseline.issues);
      setError(null);
      return;
    }

    const planningOptions: SimulationSystemDraftPlanningPanelOptions = {
      ...options,
      ...(baseline?.snapshot ? {
        baselineSource: baseline.source,
        previousSnapshot: baseline.snapshot
      } : {}),
      targetLevel
    };

    setBaselineIssues([]);
    setLoading(true);
    setError(null);
    try {
      setData(await loadSimulationSystemDraftPlanningPanelData(planningOptions));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  }, [options, targetLevel]);

  const updateBaselineJson = (value: string) => {
    baselineJsonRef.current = value;
    setBaselineJson(value);
    if (baselineIssues.length > 0) setBaselineIssues([]);
  };
  const clearBaseline = () => {
    baselineJsonRef.current = "";
    setBaselineJson("");
    setBaselineIssues([]);
  };

  useEffect(() => {
    if (!autoLoad) return;
    void load();
  }, [autoLoad, load]);

  return (
    <section className="simulation-planning-panel-loader" aria-busy={loading}>
      <Card className="simulation-planning-panel-loader__configuration">
        <header className="simulation-planning-panel-loader__configuration-header">
          <div>
            <span className="simulation-planning-panel__eyebrow">{i18n.t("controlPanel.simulationPlanning.inputs")}</span>
            <h2>{i18n.t("controlPanel.simulationPlanning.configure")}</h2>
            <p>{i18n.t("controlPanel.simulationPlanning.configureDescription")}</p>
          </div>
          <div className="simulation-planning-panel-loader__toolbar">
            <ButtonGroup
              aria-label={i18n.t("controlPanel.simulationPlanning.targetAria")}
              className="simulation-planning-panel-loader__targets"
              minimal
            >
              {SIMULATION_PLANNING_TARGET_LEVELS.map((level) => (
                <Button
                  aria-pressed={targetLevel === level}
                  className={targetLevel === level ? "is-active" : ""}
                  disabled={loading}
                  key={level}
                  onClick={() => setTargetLevel(level)}
                >
                  {targetLevelLabel(i18n, level)}
                </Button>
              ))}
            </ButtonGroup>
            <Button
              aria-expanded={baselineOpen}
              icon="comparison"
              minimal
              onClick={() => setBaselineOpen((open) => !open)}
            >
              {i18n.t(baselineOpen
                ? "controlPanel.simulationPlanning.hideBaseline"
                : "controlPanel.simulationPlanning.showBaseline")}
            </Button>
            <Button icon="refresh" loading={loading} onClick={() => void load()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </header>
        {error ? (
          <Callout intent="danger" title={i18n.t("controlPanel.simulationPlanning.failedTitle")}>
            {error}
          </Callout>
        ) : null}
        <div className="simulation-planning-panel-loader__baseline-summary">
          <BaselinePreview preview={baselinePreview} />
        </div>
        <Collapse isOpen={baselineOpen}>
          <div className="simulation-planning-panel-loader__baseline">
            <div className="simulation-planning-panel-loader__baseline-header">
              <div>
                <label htmlFor="simulation-planning-baseline-json">{i18n.t("controlPanel.simulationPlanning.baselineLabel")}</label>
                <small>{i18n.t("controlPanel.simulationPlanning.baselineDescription")}</small>
              </div>
              <Button disabled={baselineJson.length === 0} minimal small onClick={clearBaseline}>
                {i18n.t("controlPanel.simulationPlanning.clearBaseline")}
              </Button>
            </div>
            <TextArea
              fill
              id="simulation-planning-baseline-json"
              onChange={(event) => updateBaselineJson(event.currentTarget.value)}
              placeholder='{"kind":"simulation_system_draft_planning_report","version":1}'
              value={baselineJson}
            />
          </div>
        </Collapse>
        {baselineIssues.length > 0 ? (
          <Callout intent="warning" title={i18n.t("controlPanel.simulationPlanning.baselineRejected")}>
            {baselineIssues.join(" ")}
          </Callout>
        ) : null}
      </Card>
      {loading && !data ? (
        <div className="simulation-planning-panel-loader__loading">
          <Spinner size={24} />
          <span>{i18n.t("controlPanel.simulationPlanning.loading")}</span>
        </div>
      ) : null}
      {data ? <SimulationSystemDraftPlanningPanel data={data} /> : null}
    </section>
  );
}

function baselineFromJson(baselineJson: string) {
  const trimmed = baselineJson.trim();
  return trimmed.length > 0 ? parseSimulationSystemDraftPlanningBaseline(trimmed) : null;
}

function BaselinePreview({
  preview
}: {
  preview: ReturnType<typeof baselineFromJson>;
}) {
  const i18n = useI18n();
  if (!preview) {
    return (
      <div className="simulation-planning-panel-loader__baseline-preview">
        <Tag minimal>{i18n.t("controlPanel.simulationPlanning.noBaseline")}</Tag>
      </div>
    );
  }
  if (preview.status === "rejected") {
    return (
      <div className="simulation-planning-panel-loader__baseline-preview">
        <Tag intent={Intent.WARNING} minimal>{i18n.t("controlPanel.simulationPlanning.baselineNeedsReview")}</Tag>
        <span>{preview.issues[0]}</span>
      </div>
    );
  }
  const snapshot = preview.snapshot;
  if (!snapshot) return null;
  return (
    <div className="simulation-planning-panel-loader__baseline-preview">
      <Tag intent={Intent.SUCCESS} minimal>{baselineAcceptedLabel(i18n, preview.source)}</Tag>
      <span>
        {i18n.t("controlPanel.simulationPlanning.baselineSummary", {
          actions: snapshot.actionCount,
          profiles: snapshot.profileCount
        })}
      </span>
    </div>
  );
}

function baselineAcceptedLabel(i18n: ReturnType<typeof useI18n>, source: "report" | "snapshot" | undefined): string {
  return source === "report"
    ? i18n.t("controlPanel.simulationPlanning.baselineReportAccepted")
    : i18n.t("controlPanel.simulationPlanning.baselineSnapshotAccepted");
}

function targetLevelLabel(
  i18n: ReturnType<typeof useI18n>,
  level: SimulationSystemDraftFixtureMaturityLevel
): string {
  if (level === "basic_ready") return i18n.t("controlPanel.simulationPlanning.levelBasic");
  if (level === "derived_ready") return i18n.t("controlPanel.simulationPlanning.levelDerived");
  return i18n.t("controlPanel.simulationPlanning.levelAsync");
}
