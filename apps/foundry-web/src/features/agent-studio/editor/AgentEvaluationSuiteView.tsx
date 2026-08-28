import { Button, Callout, Checkbox, HTMLSelect, Icon, InputGroup, Switch, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  LogicEvalCaseRunRecord,
  LogicEvalEvaluatorObjective,
  LogicEvalExperimentRequest,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteRunResponse,
  LogicEvalSuiteRunRequest,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { LocalizedText } from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import { builtInEvaluatorLabelKey } from "./AgentEvaluationSuiteEditorModel";

export function AgentEvaluationSuiteView({
  suite,
  functionDefinition,
  result,
  running,
  onEdit,
  onRun
}: {
  suite: LogicEvalSuiteDefinition;
  functionDefinition: LogicFunctionDefinition | null;
  result: LogicEvalSuiteRunResponse | null;
  running: boolean;
  onEdit?: () => void;
  onRun: (configuration: Pick<LogicEvalSuiteRunRequest, "caseIds" | "iterations" | "experiment">) => void;
}) {
  const i18n = useI18n();
  const [iterations, setIterations] = useState(3);
  const [selectedCaseRunId, setSelectedCaseRunId] = useState<string | null>(null);
  const [experimentEnabled, setExperimentEnabled] = useState(false);
  const [experimentName, setExperimentName] = useState("");
  const [experimentValues, setExperimentValues] = useState<Record<string, string>>({});
  const [experimentError, setExperimentError] = useState<string | null>(null);
  useEffect(() => setSelectedCaseRunId(null), [result?.evalRun.evalRunId]);
  useEffect(() => {
    setExperimentEnabled(false);
    setExperimentName("");
    setExperimentValues({});
    setExperimentError(null);
  }, [suite.id]);
  const selectedCase = result?.evalRun.cases.find((item) => evalCaseRunId(item) === selectedCaseRunId) ?? null;
  const selectedRun = useMemo(() => selectedCase
    ? result?.functionRuns.find((run) => run.runId === selectedCase.functionRunId) ?? null
    : null, [result, selectedCase]);
  const combinationCount = experimentCombinationCount(experimentValues);

  const run = (caseIds?: string[]) => {
    try {
      const experiment = experimentEnabled
        ? experimentRequest(experimentName, experimentValues, i18n)
        : undefined;
      setExperimentError(null);
      onRun({ ...(caseIds ? { caseIds } : {}), iterations, ...(experiment ? { experiment } : {}) });
    } catch (error) {
      setExperimentError(error instanceof Error ? error.message : i18n.t("agentStudio.evaluation.experimentInvalid"));
    }
  };

  return (
    <article className="agent-evaluation-suite">
      <header className="agent-evaluation-suite__header">
        <div>
          <strong>{localizedText(suite.title, suite.id)}</strong>
          <small>{i18n.t("agentStudio.evaluation.suiteSummary", {
            cases: i18n.number(suite.cases),
            metrics: i18n.number(suite.metrics.length)
          })}</small>
        </div>
        <div className="agent-evaluation-suite__run-controls">
          {onEdit ? <Button icon="edit" onClick={onEdit}>{i18n.t("agentStudio.evaluation.editSuite")}</Button> : null}
          <label>{i18n.t("agentStudio.evaluation.iterations")}
            <HTMLSelect value={iterations} onChange={(event) => setIterations(Number(event.currentTarget.value))}
              options={[1, 3, 5].map((value) => ({ label: String(value), value }))} />
          </label>
          <Button intent="primary" icon="play" loading={running} onClick={() => run()}>
            {i18n.t(experimentEnabled ? "agentStudio.evaluation.runExperiment" : "agentStudio.evaluation.run")}
          </Button>
        </div>
      </header>

      <section className="agent-evaluation-suite__experiment">
        <Switch checked={experimentEnabled} onChange={(event) => {
          setExperimentEnabled(event.currentTarget.checked);
          setExperimentError(null);
        }} label={i18n.t("agentStudio.evaluation.experimentEnable")} />
        {experimentEnabled ? <>
          <InputGroup value={experimentName} onChange={(event) => setExperimentName(event.currentTarget.value)}
            placeholder={i18n.t("agentStudio.evaluation.experimentName")} />
          <small>{i18n.t("agentStudio.evaluation.experimentHelp")}</small>
          <div className="agent-evaluation-suite__experiment-parameters">
            {(functionDefinition?.inputs ?? []).map((input) => {
              const selected = Object.hasOwn(experimentValues, input.id);
              return <div key={input.id} className="agent-evaluation-suite__experiment-parameter">
                <Checkbox checked={selected} label={localizedText(input.label, input.id)} onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setExperimentValues((current) => {
                    const next = { ...current };
                    if (checked) next[input.id] = initialExperimentValues(suite, input.id);
                    else delete next[input.id];
                    return next;
                  });
                }} />
                {selected ? <InputGroup value={experimentValues[input.id] ?? "[]"}
                  aria-label={i18n.t("agentStudio.evaluation.experimentValuesFor", { input: input.id })}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setExperimentValues((current) => ({ ...current, [input.id]: value }));
                  }} placeholder='["option-a", "option-b"]' /> : null}
              </div>;
            })}
          </div>
          <Tag minimal icon="grid-view">{combinationCount === null
            ? i18n.t("agentStudio.evaluation.experimentPreviewInvalid")
            : i18n.t("agentStudio.evaluation.experimentPreview", { count: i18n.number(combinationCount) })}</Tag>
          {experimentError ? <Callout intent="danger">{experimentError}</Callout> : null}
        </> : null}
      </section>

      <section className="agent-evaluation-suite__section">
        <h3>{i18n.t("agentStudio.evaluation.evaluators")}</h3>
        <div className="agent-evaluation-suite__tags">
          {suite.metrics.map((metric) => <Tag key={metric} minimal>{metric}: {i18n.t("agentStudio.evaluation.objectiveValue", {
            value: objectiveDisplay(suite.evaluatorObjectives?.[metric])
          })}</Tag>)}
        </div>
        {(suite.builtInEvaluators ?? []).map((binding) => <Tag key={binding.id} minimal>
          {i18n.t(builtInEvaluatorLabelKey(binding.evaluatorId))}: {binding.actual.path} = {
            binding.expected.kind === "expected"
              ? binding.expected.path
              : JSON.stringify(binding.expected.value)
          }
        </Tag>)}
        {!suite.metrics.length ? <Callout icon="eye-open">{i18n.t("agentStudio.evaluation.noEvaluatorsManualReview")}</Callout> : null}
      </section>

      {suite.resultDataset ? <Callout icon="database" title={i18n.t("agentStudio.evaluation.resultDataset")}>
        {i18n.t("agentStudio.evaluation.resultDatasetConfigured", { resourceId: suite.resultDataset.resourceId })}
      </Callout> : null}

      <section className="agent-evaluation-suite__section">
        <h3>{i18n.t("agentStudio.evaluation.testCases")}</h3>
        {(suite.objectSetCaseSources ?? []).map((source, index) => (
          <Callout key={source.id} icon="cube" title={i18n.t("agentStudio.evaluation.objectSetSourceNumber", {
            number: i18n.number(index + 1)
          })}>
            {i18n.t("agentStudio.evaluation.objectSetConfigured", {
              objectType: source.objectTypeId,
              limit: i18n.number(source.limit)
            })}
            {source.expectedMappings && Object.keys(source.expectedMappings).length ? <small>
              {i18n.t("agentStudio.evaluation.expectedMappingSummary", {
                columns: Object.keys(source.expectedMappings).join(", ")
              })}
            </small> : null}
          </Callout>
        ))}
        <div className="agent-evaluation-suite__cases">
          {(suite.caseDefinitions ?? []).map((testCase) => (
            <article className="agent-evaluation-case" key={testCase.id}>
              <header><strong>{localizedText(testCase.title, testCase.id)}</strong><Tag minimal>{testCase.mode ?? "read_only"}</Tag></header>
              <small>{i18n.t("agentStudio.evaluation.input")}</small>
              <pre>{formatJson(testCase.input)}</pre>
              {testCase.expected ? <>
                <small>{i18n.t("agentStudio.evaluation.expectedValuesJson")}</small>
                <pre>{formatJson(testCase.expected)}</pre>
              </> : null}
              <small>{i18n.t("agentStudio.evaluation.expected")}: {testCase.expectedStatus ?? "completed"}</small>
              {testCase.requiredOutputKeys?.length ? (
                <small>{i18n.t("agentStudio.evaluation.requiredOutputs", { outputs: testCase.requiredOutputKeys.join(", ") })}</small>
              ) : null}
              <Button minimal small icon="play" loading={running}
                onClick={() => run([testCase.id])}>
                {i18n.t("agentStudio.evaluation.runCase")}
              </Button>
            </article>
          ))}
        </div>
      </section>

      {result ? (
        <section className="agent-evaluation-suite__section">
          <h3>{i18n.t("agentStudio.evaluation.results")}</h3>
          <Callout intent={result.evalRun.status === "passing" ? "success" : "warning"}
            title={i18n.t("agentStudio.evaluation.result", { status: result.evalRun.status })}>
            {i18n.t("agentStudio.evaluation.resultSummary", {
              passed: i18n.number(result.evalRun.summary.passed),
              total: i18n.number(result.evalRun.summary.total)
            })}
          </Callout>
          {result.experiment ? <div className="agent-evaluation-suite__experiment-results">
            <strong>{result.experiment.name}</strong>
            <small>{i18n.t("agentStudio.evaluation.experimentRunSummary", {
              runs: i18n.number(result.experiment.runs.length)
            })}</small>
            {result.experiment.runs.map((run) => <Tag key={run.evalRunId} minimal
              intent={run.status === "passing" ? "success" : "warning"}>
              #{run.experiment?.combinationIndex}: {run.summary.passed}/{run.summary.total} · {JSON.stringify(
                run.experiment?.parameters ?? {}
              )}
            </Tag>)}
          </div> : null}
          {(result.evalRun.caseSources ?? []).map((source) => <Tag key={source.sourceId} minimal icon="cube">
            {i18n.t("agentStudio.evaluation.objectSetRunSummary", {
              objectType: source.objectTypeId,
              cases: i18n.number(source.generatedCases)
            })}
          </Tag>)}
          {result.resultDatasetWrite ? <Tag minimal icon="database">
            {i18n.t("agentStudio.evaluation.resultDatasetWritten", {
              rows: i18n.number(result.resultDatasetWrite.rowCount),
              fileName: result.resultDatasetWrite.fileName
            })}
          </Tag> : null}
          <div className="agent-evaluation-suite__metric-results">
            {Object.entries(result.evalRun.summary.metrics).map(([metric, summary]) => (
              <span key={metric}><code>{metric}</code>{i18n.t("agentStudio.evaluation.metricSummary", {
                passed: i18n.number(summary.passed), total: i18n.number(summary.total)
              })}</span>
            ))}
          </div>
          <div className="agent-evaluation-suite__cases">
            {result.evalRun.cases.map((caseRun) => (
              <EvaluationCaseResult key={evalCaseRunId(caseRun)} caseRun={caseRun} suite={suite}
                selected={evalCaseRunId(caseRun) === selectedCaseRunId}
                onDebug={() => setSelectedCaseRunId(evalCaseRunId(caseRun))} />
            ))}
          </div>
          {selectedCase && selectedRun ? <EvaluationDebugger caseRun={selectedCase} run={selectedRun} /> : null}
        </section>
      ) : null}
    </article>
  );
}

function EvaluationCaseResult({ caseRun, suite, selected, onDebug }: {
  caseRun: LogicEvalCaseRunRecord;
  suite: LogicEvalSuiteDefinition;
  selected: boolean;
  onDebug: () => void;
}) {
  const i18n = useI18n();
  return (
    <article className={`agent-evaluation-case agent-evaluation-case--${caseRun.status}${selected ? " is-selected" : ""}`}>
      <header>
        <span><Icon icon={caseRun.status === "passed" ? "tick-circle" : "warning-sign"} /><strong>{caseRun.title}</strong></span>
        <Tag minimal intent={caseRun.status === "passed" ? "success" : "warning"}>
          {caseStatusLabel(i18n, caseRun.status)}
        </Tag>
      </header>
      <small>{i18n.t("agentStudio.evaluation.duration", { duration: i18n.number(caseRun.durationMs) })}</small>
      {caseRun.iteration ? <Tag minimal>#{i18n.number(caseRun.iteration)}</Tag> : null}
      <div className="agent-evaluation-suite__tags">
        {Object.entries(caseRun.metrics).map(([metric, passed]) => (
          <Tag key={metric} minimal intent={passed ? "success" : "danger"}>{i18n.t("agentStudio.evaluation.metricResult", {
            metric,
            actual: String(caseRun.metricValues?.[metric] ?? passed),
            expected: objectiveDisplay(suite.evaluatorObjectives?.[metric]),
            result: i18n.t(passed ? "agentStudio.evaluation.status.passed" : "agentStudio.evaluation.status.failed")
          })}</Tag>
        ))}
      </div>
      {caseRun.problems.map((problem, index) => <small key={`${problem.code}-${index}`}>{problem.code}: {problem.message}</small>)}
      <Button minimal small icon="code" onClick={onDebug}>{i18n.t("agentStudio.evaluation.debugger")}</Button>
    </article>
  );
}

function objectiveDisplay(objective: LogicEvalEvaluatorObjective | undefined): string {
  if (!objective) return "true";
  if (objective.kind === "boolean") return String(objective.expected);
  return `${objective.operator} ${objective.target}${objective.tolerance !== undefined
    ? ` ± ${objective.tolerance}`
    : ""}`;
}

function EvaluationDebugger({ caseRun, run }: { caseRun: LogicEvalCaseRunRecord; run: LogicFunctionRunRecord }) {
  const i18n = useI18n();
  return (
    <section className="agent-evaluation-debugger" aria-label={`${i18n.t("agentStudio.evaluation.debugger")}: ${caseRun.title}`}>
      <h3><Icon icon="code" />{i18n.t("agentStudio.evaluation.debugger")}</h3>
      <label>{i18n.t("agentStudio.evaluation.functionInput")}<pre>{formatJson(run.input)}</pre></label>
      <label>{i18n.t("agentStudio.evaluation.functionOutput")}<pre>{formatJson(run.outputs)}</pre></label>
      <h4>{i18n.t("agentStudio.evaluation.trace")}</h4>
      {run.trace.length ? (
        <ol>{run.trace.map((event) => <li key={event.id}><strong>{event.label}</strong><span>{event.status ?? event.kind}</span></li>)}</ol>
      ) : <small>{i18n.t("agentStudio.evaluation.noTrace")}</small>}
    </section>
  );
}

function localizedText(value: LocalizedText, fallback: string): string {
  return typeof value === "string" ? value : value.default || fallback;
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function evalCaseRunId(caseRun: LogicEvalCaseRunRecord): string {
  return caseRun.caseRunId ?? `${caseRun.caseId}:iteration-${caseRun.iteration ?? 1}`;
}

function caseStatusLabel(i18n: ReturnType<typeof useI18n>, status: LogicEvalCaseRunRecord["status"]): string {
  if (status === "passed") return i18n.t("agentStudio.evaluation.status.passed");
  if (status === "blocked") return i18n.t("agentStudio.evaluation.status.blocked");
  return i18n.t("agentStudio.evaluation.status.failed");
}

function initialExperimentValues(suite: LogicEvalSuiteDefinition, inputId: string): string {
  const values: unknown[] = [];
  const seen = new Set<string>();
  for (const testCase of suite.caseDefinitions ?? []) {
    if (!Object.hasOwn(testCase.input, inputId)) continue;
    const value = testCase.input[inputId];
    const serialized = JSON.stringify(value);
    if (serialized === undefined || seen.has(serialized)) continue;
    seen.add(serialized);
    values.push(value);
    if (values.length === 2) break;
  }
  return JSON.stringify(values.length ? values : [null]);
}

function experimentCombinationCount(values: Record<string, string>): number | null {
  const entries = Object.values(values);
  if (!entries.length) return 0;
  let count = 1;
  for (const value of entries) {
    try {
      const parsed = JSON.parse(value);
      if (!Array.isArray(parsed) || !parsed.length) return null;
      count *= parsed.length;
    } catch {
      return null;
    }
  }
  return count;
}

function experimentRequest(
  nameValue: string,
  values: Record<string, string>,
  i18n: ReturnType<typeof useI18n>
): LogicEvalExperimentRequest {
  const name = nameValue.trim();
  if (!name) throw new Error(i18n.t("agentStudio.evaluation.experimentNameRequired"));
  const entries = Object.entries(values);
  if (!entries.length) throw new Error(i18n.t("agentStudio.evaluation.experimentParameterRequired"));
  const parameters = Object.fromEntries(entries.map(([inputId, value]) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(i18n.t("agentStudio.evaluation.experimentValuesInvalid", { input: inputId }));
    }
    if (!Array.isArray(parsed) || !parsed.length) {
      throw new Error(i18n.t("agentStudio.evaluation.experimentValuesRequired", { input: inputId }));
    }
    return [inputId, parsed];
  }));
  const combinations = Object.values(parameters).reduce((count, options) => count * options.length, 1);
  if (combinations > 25) {
    throw new Error(i18n.t("agentStudio.evaluation.experimentTooLarge", { count: i18n.number(combinations) }));
  }
  return { name, parameters };
}
