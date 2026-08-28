import { Button, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import type { I18nApi, MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type {
  LogicEvalRunComparisonRecord,
  LogicEvalRunComparisonResponse,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionRunRecord
} from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { LogicProblemsPanel } from "../shared/LogicProblemsPanel";
import { formatDate, formatDurationMs, logicDisplayText, logicMetricLabel } from "../shared/logic-format";
import {
  aggregateEvalCaseProblems,
  changedComparisonCases,
  comparisonBaselineForSelection,
  countEvalCases,
  evalMetricSummaryText,
  filterEvalCases,
  groupEvalRunsBySuiteId,
  initialExpandedEvalCaseId,
  logicEvalCaseFilters,
  selectedEvalRunForSuite,
  signedNumber,
  signedPercent
} from "./LogicEvalModel";
import type { LogicEvalCaseFilter } from "./LogicEvalModel";

export function LogicEvalSuitePanel({
  evalRuns,
  evalSuites,
  loading,
  runs,
  selectedRunId,
  runningEvalSuiteId,
  onRunEvalSuite,
  onSelectEvalRun,
  onSelectRunById
}: {
  evalRuns: LogicEvalRunRecord[];
  evalSuites: LogicEvalSuiteDefinition[];
  loading: boolean;
  runs: LogicFunctionRunRecord[];
  selectedRunId: string | null;
  runningEvalSuiteId: string | null;
  onRunEvalSuite: (suite: LogicEvalSuiteDefinition) => Promise<LogicEvalRunRecord | null>;
  onSelectEvalRun: (evalRun: LogicEvalRunRecord) => void;
  onSelectRunById: (runId: string) => Promise<LogicFunctionRunRecord | null>;
}) {
  const i18n = useI18n();
  const [selectedEvalRunIds, setSelectedEvalRunIds] = useState<Record<string, string>>({});
  const [comparisonBySuiteId, setComparisonBySuiteId] = useState<Record<string, LogicEvalRunComparisonRecord | null>>({});
  const [comparisonLoadingBySuiteId, setComparisonLoadingBySuiteId] = useState<Record<string, boolean>>({});
  const evalRunsBySuiteId = useMemo(() => groupEvalRunsBySuiteId(evalRuns), [evalRuns]);

  async function loadEvalRunComparison(
    suiteId: string,
    candidate: LogicEvalRunRecord | null,
    baseline: LogicEvalRunRecord | null
  ) {
    if (!candidate || !baseline || candidate.evalRunId === baseline.evalRunId) {
      setComparisonBySuiteId((current) => ({ ...current, [suiteId]: null }));
      return;
    }
    setComparisonLoadingBySuiteId((current) => ({ ...current, [suiteId]: true }));
    try {
      const response = await apiGet<LogicEvalRunComparisonResponse>(
        `/api/logic/eval-runs/${encodeURIComponent(candidate.evalRunId)}/compare?baselineEvalRunId=${encodeURIComponent(baseline.evalRunId)}`
      );
      setComparisonBySuiteId((current) => ({ ...current, [suiteId]: response.comparison }));
    } catch {
      setComparisonBySuiteId((current) => ({ ...current, [suiteId]: null }));
    } finally {
      setComparisonLoadingBySuiteId((current) => ({ ...current, [suiteId]: false }));
    }
  }

  return (
    <section className="logic-eval-panel">
      <header>
        <Icon icon="lab-test" />
        <div>
          <strong>{i18n.t("logic.evalSuites")}</strong>
          <small>{i18n.t("logic.evalRunsSummary", { count: i18n.number(evalRuns.length) })}</small>
        </div>
        {loading ? <Spinner size={14} /> : null}
      </header>
      {evalSuites.length ? evalSuites.map((suite) => {
        const suiteEvalRuns = evalRunsBySuiteId.get(suite.id) ?? [];
        const latest = suiteEvalRuns[0] ?? null;
        const selectedEvalRun = selectedEvalRunForSuite(suiteEvalRuns, selectedEvalRunIds[suite.id]);
        const comparisonBaseline = comparisonBaselineForSelection(suiteEvalRuns, selectedEvalRun);
        const comparison = comparisonBySuiteId[suite.id] ?? null;
        const suiteTitle = logicDisplayText(suite.title, i18n, suite.id);
        const metricText = evalMetricSummaryText(suite, selectedEvalRun, i18n);
        return (
          <article className="logic-eval-suite-row" key={suite.id}>
            <div className="logic-eval-suite-main">
              <strong>{suiteTitle}</strong>
              <small>{metricText || i18n.t("logic.metrics")}</small>
              <div>
                <Tag minimal>{i18n.t("logic.cases")}: {i18n.number(suite.cases)}</Tag>
                <Tag minimal intent={statusIntent(selectedEvalRun?.status ?? suite.status)}>
                  {i18n.status(selectedEvalRun?.status ?? suite.status)}
                </Tag>
                {selectedEvalRun?.experiment ? <Tag minimal icon="grid-view">
                  {i18n.t("logic.evalExperimentRun", {
                    name: selectedEvalRun.experiment.name,
                    index: i18n.number(selectedEvalRun.experiment.combinationIndex),
                    count: i18n.number(selectedEvalRun.experiment.combinationCount)
                  })}
                </Tag> : null}
              </div>
            </div>
            <div className="logic-eval-suite-run">
              <small>
                {selectedEvalRun
                  ? i18n.t(selectedEvalRun.evalRunId === latest?.evalRunId ? "logic.evalLatest" : "logic.evalSelected", {
                      passed: i18n.number(selectedEvalRun.summary.passed),
                      total: i18n.number(selectedEvalRun.summary.total)
                    })
                  : i18n.t("logic.evalNeverRun")}
              </small>
              {suiteEvalRuns.length > 1 ? (
                <label className="logic-eval-suite-history">
                  <span>{i18n.t("logic.evalHistory")}</span>
                  <select
                    value={selectedEvalRun?.evalRunId ?? ""}
                    onChange={(event) => {
                      const evalRunId = event.currentTarget.value;
                      setSelectedEvalRunIds((current) => ({ ...current, [suite.id]: evalRunId }));
                      const evalRun = suiteEvalRuns.find((run) => run.evalRunId === evalRunId);
                      if (evalRun) {
                        onSelectEvalRun(evalRun);
                        void loadEvalRunComparison(
                          suite.id,
                          latest,
                          latest && evalRun.evalRunId === latest.evalRunId ? suiteEvalRuns[1] ?? null : evalRun
                        );
                      }
                    }}
                  >
                    {suiteEvalRuns.slice(0, 10).map((run) => (
                      <option key={run.evalRunId} value={run.evalRunId}>
                        {evalRunOptionLabel(run, i18n)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <Button
                icon="play"
                loading={runningEvalSuiteId === suite.id}
                onClick={() => {
                  void onRunEvalSuite(suite).then((evalRun) => {
                    if (evalRun) {
                      setSelectedEvalRunIds((current) => ({ ...current, [suite.id]: evalRun.evalRunId }));
                      onSelectEvalRun(evalRun);
                      void loadEvalRunComparison(suite.id, evalRun, latest);
                    }
                  });
                }}
                outlined
                small
              >
                {i18n.t("logic.runEvalSuite")}
              </Button>
            </div>
            {latest && comparisonBaseline ? (
              <LogicEvalComparisonPanel
                baseline={comparisonBaseline}
                candidate={latest}
                comparison={comparison}
                loading={Boolean(comparisonLoadingBySuiteId[suite.id])}
              />
            ) : null}
            {selectedEvalRun ? (
              <LogicEvalCaseList
                evalRun={selectedEvalRun}
                runs={runs}
                selectedRunId={selectedRunId}
                suite={suite}
                onSelectRunById={onSelectRunById}
              />
            ) : null}
          </article>
        );
      }) : (
        <div className="logic-eval-empty">
          <Icon icon="lab-test" />
          <div>
            <strong>{i18n.t("logic.noEvalSuites")}</strong>
            <small>{i18n.t("logic.noEvalSuitesDescription")}</small>
          </div>
        </div>
      )}
    </section>
  );
}

function LogicEvalComparisonPanel({
  baseline,
  candidate,
  comparison,
  loading
}: {
  baseline: LogicEvalRunRecord;
  candidate: LogicEvalRunRecord;
  comparison: LogicEvalRunComparisonRecord | null;
  loading: boolean;
}) {
  const i18n = useI18n();
  const changedCases = changedComparisonCases(comparison);
  return (
    <section className="logic-eval-comparison">
      <header>
        <Icon icon="comparison" />
        <div>
          <strong>{i18n.t("logic.evalComparison")}</strong>
          <small>
            {i18n.t("logic.evalComparisonPair", {
              baseline: formatDate(baseline.startedAt),
              candidate: formatDate(candidate.startedAt)
            })}
          </small>
        </div>
        {loading ? <Spinner size={14} /> : null}
      </header>
      {comparison ? (
        <>
          <div className="logic-eval-comparison-kpis">
            <span>
              <b>{signedPercent(comparison.summary.passRateDelta)}</b>
              <small>{i18n.t("logic.evalPassRateDelta")}</small>
            </span>
            <span>
              <b>{signedNumber(comparison.summary.recoveredCases)}</b>
              <small>{i18n.t("logic.evalRecoveredCases")}</small>
            </span>
            <span>
              <b>{signedNumber(comparison.summary.regressedCases + comparison.summary.newFailedCases)}</b>
              <small>{i18n.t("logic.evalNewFailures")}</small>
            </span>
          </div>
          <div className="logic-eval-comparison-metrics">
            {comparison.summary.metricDeltas.slice(0, 3).map((metric) => (
              <Tag intent={metric.passedDelta < 0 ? Intent.DANGER : metric.passedDelta > 0 ? Intent.SUCCESS : Intent.NONE} key={metric.metric} minimal>
                {logicMetricLabel(metric.metric, i18n)} {signedNumber(metric.passedDelta)}
              </Tag>
            ))}
          </div>
          {changedCases.length ? (
            <div className="logic-eval-comparison-cases">
              {changedCases.map((item) => (
                <article className={`logic-eval-comparison-case is-${item.status}`} key={item.caseId}>
                  <Icon icon={item.status === "recovered" || item.status === "new_passed" ? "tick-circle" : item.status === "removed" ? "disable" : "warning-sign"} />
                  <div>
                    <strong>{item.title}</strong>
                    <small>{logicEvalCaseComparisonStatusLabel(item.status, i18n)}</small>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <small className="logic-eval-comparison-empty">{i18n.t("logic.evalComparisonNoCaseChanges")}</small>
          )}
        </>
      ) : (
        <small className="logic-eval-comparison-empty">{i18n.t("logic.evalComparisonPending")}</small>
      )}
    </section>
  );
}

function LogicEvalCaseList({
  evalRun,
  runs,
  selectedRunId,
  suite,
  onSelectRunById
}: {
  evalRun: LogicEvalRunRecord;
  runs: LogicFunctionRunRecord[];
  selectedRunId: string | null;
  suite: LogicEvalSuiteDefinition;
  onSelectRunById: (runId: string) => Promise<LogicFunctionRunRecord | null>;
}) {
  const i18n = useI18n();
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
  const [caseFilter, setCaseFilter] = useState<LogicEvalCaseFilter>("all");
  const runsById = useMemo(() => new Map(runs.map((run) => [run.runId, run])), [runs]);
  const caseDefinitionsById = useMemo(
    () => new Map((suite.caseDefinitions ?? []).map((item) => [item.id, item])),
    [suite.caseDefinitions]
  );
  const caseCounts = useMemo(() => countEvalCases(evalRun.cases), [evalRun.cases]);
  const filteredCases = useMemo(
    () => filterEvalCases(evalRun.cases, caseFilter),
    [caseFilter, evalRun.cases]
  );
  const problemGroups = useMemo(
    () => aggregateEvalCaseProblems(filteredCases, caseDefinitionsById, i18n),
    [caseDefinitionsById, filteredCases, i18n]
  );

  useEffect(() => {
    setExpandedCaseId(initialExpandedEvalCaseId(evalRun.cases));
    setCaseFilter("all");
  }, [evalRun.evalRunId, evalRun.cases]);

  return (
    <div className="logic-eval-case-list">
      <div className="logic-eval-case-list-header">
        <strong>{i18n.t("logic.evalCaseResults")}</strong>
        <div className="logic-eval-case-filters" aria-label={i18n.t("logic.evalCaseFilters")}>
          {logicEvalCaseFilters.map((filter) => (
            <button
              className={`logic-eval-case-filter${caseFilter === filter ? " is-active" : ""}`}
              key={filter}
              onClick={() => {
                setCaseFilter(filter);
                setExpandedCaseId(filterEvalCases(evalRun.cases, filter)[0]?.caseId ?? null);
              }}
              type="button"
            >
              <span>{logicEvalCaseFilterLabel(filter, i18n)}</span>
              <b>{i18n.number(caseCounts[filter])}</b>
            </button>
          ))}
        </div>
      </div>
      {problemGroups.length ? (
        <div className="logic-eval-issue-summary">
          <strong>{i18n.t("logic.evalIssueSummary")}</strong>
          {problemGroups.slice(0, 4).map((group) => (
            <article className={`logic-eval-issue-row is-${group.severity}`} key={group.id}>
              <Icon icon={group.severity === "error" ? "error" : group.severity === "warning" ? "warning-sign" : "info-sign"} />
              <div>
                <strong>{group.code}</strong>
                <small>{group.message}</small>
              </div>
              <Tag minimal>{i18n.t("logic.evalIssueCases", { count: i18n.number(group.count) })}</Tag>
            </article>
          ))}
        </div>
      ) : null}
      {filteredCases.length ? filteredCases.map((item) => {
        const metricScore = Object.values(item.metrics).filter(Boolean).length;
        const metricTotal = Object.keys(item.metrics).length;
        const expanded = expandedCaseId === item.caseId;
        const selected = selectedRunId === item.functionRunId;
        const title = logicDisplayText(caseDefinitionsById.get(item.caseId)?.title, i18n, item.title);
        const functionRun = runsById.get(item.functionRunId) ?? null;
        return (
          <article className={`logic-eval-case-item is-${item.status}${selected ? " is-active" : ""}`} key={item.caseId}>
            <button
              aria-expanded={expanded}
              aria-current={selected ? "true" : undefined}
              className="logic-eval-case-row"
              onClick={() => {
                setExpandedCaseId((current) => current === item.caseId ? null : item.caseId);
                void onSelectRunById(item.functionRunId);
              }}
              type="button"
            >
              <Tag minimal intent={statusIntent(item.status)}>{i18n.status(item.status)}</Tag>
              <span title={title}>{title}</span>
              <small>{i18n.t("logic.inDuration", { duration: formatDurationMs(item.durationMs) })}</small>
              <small>
                {i18n.t("logic.evalMetricScore", {
                  passed: i18n.number(metricScore),
                  total: i18n.number(metricTotal)
                })}
              </small>
              <small>{i18n.t("logic.evalProblemsCount", { count: i18n.number(item.problems.length) })}</small>
              <Icon icon={expanded ? "chevron-up" : "chevron-down"} />
            </button>
            {expanded ? (
              <div className="logic-eval-case-details">
                <div className="logic-eval-case-metrics">
                  {Object.entries(item.metrics).map(([metric, passed]) => (
                    <Tag intent={passed ? Intent.SUCCESS : Intent.DANGER} key={metric} minimal>
                      {logicMetricLabel(metric, i18n)}
                    </Tag>
                  ))}
                </div>
                <div className="logic-eval-case-run-link">
                  <Icon icon="timeline-events" />
                  <span>{functionRun ? formatDate(functionRun.startedAt) : item.functionRunId.slice(0, 8)}</span>
                  <Tag minimal>{i18n.t("logic.openRunTrace")}</Tag>
                </div>
                <LogicProblemsPanel compact problems={item.problems} />
              </div>
            ) : null}
          </article>
        );
      }) : (
        <div className="logic-eval-filter-empty">
          <Icon icon="filter-remove" />
          <div>
            <strong>{i18n.t("logic.noEvalCasesForFilter")}</strong>
            <small>{logicEvalCaseFilterLabel(caseFilter, i18n)}</small>
          </div>
        </div>
      )}
    </div>
  );
}

function logicEvalCaseFilterLabel(filter: LogicEvalCaseFilter, i18n: I18nApi): string {
  if (filter === "all") return i18n.t("logic.evalFilterAll");
  return i18n.status(filter);
}

function evalRunOptionLabel(run: LogicEvalRunRecord, i18n: I18nApi): string {
  const base = i18n.t("logic.evalRunOption", {
    date: formatDate(run.startedAt),
    passed: i18n.number(run.summary.passed),
    total: i18n.number(run.summary.total)
  });
  return run.experiment
    ? i18n.t("logic.evalExperimentRunOption", {
        name: run.experiment.name,
        index: i18n.number(run.experiment.combinationIndex),
        count: i18n.number(run.experiment.combinationCount),
        run: base
      })
    : base;
}

function logicEvalCaseComparisonStatusLabel(
  status: LogicEvalRunComparisonRecord["cases"][number]["status"],
  i18n: I18nApi
): string {
  const keyByStatus: Record<LogicEvalRunComparisonRecord["cases"][number]["status"], MessageKey> = {
    unchanged_passed: "logic.evalComparisonUnchangedPassed",
    unchanged_failed: "logic.evalComparisonUnchangedFailed",
    unchanged_blocked: "logic.evalComparisonUnchangedBlocked",
    recovered: "logic.evalComparisonRecovered",
    regressed: "logic.evalComparisonRegressed",
    new_passed: "logic.evalComparisonNewPassed",
    new_failed: "logic.evalComparisonNewFailed",
    new_blocked: "logic.evalComparisonNewBlocked",
    removed: "logic.evalComparisonRemoved",
    changed: "logic.evalComparisonChanged"
  };
  return i18n.t(keyByStatus[status]);
}
