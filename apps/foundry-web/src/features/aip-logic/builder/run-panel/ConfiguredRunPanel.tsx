import { Button, Callout, Icon, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { JsonBlock } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import type {
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  OntologyRegistryResponse
} from "../../../../shared/types";
import { statusIntent } from "../../../../shared/utils";
import type { BuilderSideRailItem } from "../shared/BuilderSideRail";
import { LogicEvalSuitePanel } from "../../eval/LogicEvalPanel";
import { formatDate } from "../../shared/logic-format";
import { LogicProblemsPanel } from "../../shared/LogicProblemsPanel";
import {
  formatRunDuration,
  parseRunInput,
  primaryRunInputPreview,
  runInputDraftsFromDefinition,
  valueTypeLabel
} from "../logic-run-utils";
import type { LogicRunOptions } from "../logic-run-utils";
import { LogicRunInputField, usePreviewObjectRecords } from "./LogicRunInputField";
import { LogicEvalToolPanel } from "./LogicEvalToolPanel";
import { configuredRunInputDraftsFromDefinition } from "./LogicRunPanelModel";

export function ConfiguredRunPanel({
  definition,
  evalRuns,
  evalSuites,
  loadingEvalRuns,
  loadingRuns,
  notice,
  ontology,
  outputKey,
  initialInputDrafts,
  running,
  runningEvalSuiteId,
  runs,
  selectedRun,
  selectedRunId,
  onRun,
  onRunEvalSuite,
  onSelectEvalRun,
  onSelectRun,
  onSelectRunById,
  railItem
}: {
  definition: LogicFunctionDefinition;
  evalRuns: LogicEvalRunRecord[];
  evalSuites: LogicEvalSuiteDefinition[];
  loadingEvalRuns: boolean;
  loadingRuns: boolean;
  notice: string | null;
  ontology: OntologyRegistryResponse | null;
  outputKey: string;
  initialInputDrafts?: Record<string, string> | null;
  running: boolean;
  runningEvalSuiteId: string | null;
  runs: LogicFunctionRunRecord[];
  selectedRun: LogicFunctionRunRecord | null;
  selectedRunId: string | null;
  onRun: (options?: LogicRunOptions) => Promise<LogicFunctionRunRecord | null>;
  onRunEvalSuite: (suite: LogicEvalSuiteDefinition) => Promise<LogicEvalRunRecord | null>;
  onSelectEvalRun: (evalRun: LogicEvalRunRecord) => void;
  onSelectRun: (run: LogicFunctionRunRecord) => void;
  onSelectRunById: (runId: string) => Promise<LogicFunctionRunRecord | null>;
  railItem?: BuilderSideRailItem | null;
}) {
  const i18n = useI18n();
  const [runInputDrafts, setRunInputDrafts] = useState<Record<string, string>>(() =>
    configuredRunInputDraftsFromDefinition(definition, initialInputDrafts)
  );
  const [runMode, setRunMode] = useState<LogicExecutionMode>(definition.execution.defaultMode);
  const [dryRun, setDryRun] = useState(false);
  const [runInputError, setRunInputError] = useState<string | null>(null);
  const objectRecordsByInput = usePreviewObjectRecords(definition, ontology);

  useEffect(() => {
    setRunInputDrafts(configuredRunInputDraftsFromDefinition(definition, initialInputDrafts));
    setRunMode(definition.execution.defaultMode);
    setDryRun(false);
    setRunInputError(null);
  }, [definition.id, definition.execution.defaultMode, initialInputDrafts]);

  if (railItem === "evals") {
    return (
      <LogicEvalToolPanel
        evalRuns={evalRuns}
        evalSuites={evalSuites}
        loading={loadingEvalRuns}
        runs={runs}
        selectedRunId={selectedRunId}
        runningEvalSuiteId={runningEvalSuiteId}
        onRunEvalSuite={onRunEvalSuite}
        onSelectEvalRun={onSelectEvalRun}
        onSelectRunById={onSelectRunById}
      />
    );
  }

  async function runConfiguredPreview() {
    const parsed = parseRunInput(definition, runInputDrafts, i18n);
    if (parsed.error) {
      setRunInputError(parsed.error);
      return;
    }
    setRunInputError(null);
    await onRun({
      input: parsed.input,
      mode: runMode,
      dryRun
    });
  }

  function resetRunInputDrafts() {
    setRunInputDrafts(runInputDraftsFromDefinition(definition));
    setRunInputError(null);
  }

  function clearRunInputDrafts() {
    setRunInputDrafts(Object.fromEntries(definition.inputs.map((item) => [item.id, ""])));
    setRunInputError(null);
  }

  return (
    <>
      <header className="logic-builder-panel-heading">
        <div>
          <h2>{i18n.t("logic.run")}</h2>
          <p>{i18n.t("logic.runDescription")}</p>
          <p>{i18n.t("logic.runOntologyNotice")}</p>
        </div>
      </header>

      {notice ? (
        <div
          className={`logic-builder-run-notice ${notice === i18n.t("logic.runFailed") ? "is-error" : "is-success"}`}
        >
          <Icon icon={notice === i18n.t("logic.runFailed") ? "error" : "tick-circle"} />
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="logic-run-section">
        <div className="logic-run-section-heading">
          <h3>{i18n.t("logic.functionInputs")}</h3>
          <div className="logic-run-heading-actions">
            <Button icon="reset" minimal onClick={resetRunInputDrafts} small>{i18n.t("logic.useSampleInput")}</Button>
            <Button minimal onClick={clearRunInputDrafts} small>{i18n.t("logic.clear")}</Button>
          </div>
        </div>
        {definition.inputs.map((item) => (
          <LogicRunInputField
            helperText={`${valueTypeLabel(item.type, i18n)} · ${
              item.required ? i18n.t("logic.required") : i18n.t("logic.optional")
            }`}
            input={item}
            key={item.id}
            objectRecords={objectRecordsByInput[item.id] ?? []}
            objectTypes={ontology?.objectTypes ?? []}
            value={runInputDrafts[item.id] ?? ""}
            onInputDraftChange={(inputId, value) => {
              setRunInputDrafts((current) => ({ ...current, [inputId]: value }));
              setRunInputError(null);
            }}
          />
        ))}
        <div className="logic-run-options">
          <label>
            <span>{i18n.t("logic.executionMode")}</span>
            <select
              disabled={definition.execution.allowedModes.length < 2}
              value={runMode}
              onChange={(event) => setRunMode(event.currentTarget.value as LogicExecutionMode)}
            >
              {definition.execution.allowedModes.map((mode) => (
                <option key={mode} value={mode}>{i18n.status(mode)}</option>
              ))}
            </select>
          </label>
          <label className="logic-run-dry-run">
            <input checked={dryRun} onChange={(event) => setDryRun(event.currentTarget.checked)} type="checkbox" />
            <span>{i18n.t("logic.dryRun")}</span>
          </label>
        </div>
        {runInputError ? (
          <Callout className="logic-run-input-error" intent={Intent.DANGER}>
            {runInputError}
          </Callout>
        ) : null}
      </section>

      <section className="logic-run-section logic-run-output-section">
        <div className="logic-run-section-heading">
          <h3>{i18n.t("logic.functionOutput")}</h3>
          <Tag minimal>(x) {outputKey}</Tag>
        </div>
        <strong>{i18n.t("logic.result")}</strong>
        {selectedRun ? (
          <>
            <span className={selectedRun.status === "completed" ? "logic-run-success" : "logic-run-failure"}>
              <Icon
                icon={selectedRun.status === "completed" ? "tick-circle" : "error"}
                intent={selectedRun.status === "completed" ? Intent.SUCCESS : Intent.DANGER}
              />
              {selectedRun.status === "completed" ? i18n.t("logic.successfullyRan") : i18n.status(selectedRun.status)}
            </span>
            <div className="logic-run-result">
              <JsonBlock data={selectedRun.outputs} />
            </div>
            {selectedRun.problems.length ? <LogicProblemsPanel compact problems={selectedRun.problems} /> : null}
            <small className="logic-debug-duration">{i18n.t("logic.inDuration", { duration: formatRunDuration(selectedRun) })}</small>
          </>
        ) : (
          <div className="logic-run-result empty">
            {loadingRuns ? <Spinner size={16} /> : <pre>{i18n.t("logic.outputPlaceholder")}</pre>}
          </div>
        )}
      </section>

      <div className="logic-run-footer">
        <Button icon="play" intent={Intent.PRIMARY} loading={running} onClick={() => { void runConfiguredPreview(); }}>
          {i18n.t("logic.runShortcut")}
        </Button>
        <Button icon="floppy-disk" minimal />
      </div>

      <section className="logic-run-recent">
        <header>
          <Icon icon="history" />
          <div>
            <strong>{i18n.t("logic.recentRuns")}</strong>
            <small>{i18n.t("logic.completedRuns", { count: i18n.number(runs.length) })}</small>
          </div>
          <Icon icon="chevron-up" />
        </header>
        {runs.slice(0, 4).map((run) => (
          <button
            aria-current={selectedRunId === run.runId ? "true" : undefined}
            className={selectedRunId === run.runId ? "is-active" : undefined}
            key={run.runId}
            onClick={() => onSelectRun(run)}
            type="button"
          >
            <Tag minimal intent={statusIntent(run.status)}>{i18n.status(run.status)}</Tag>
            <span>
              <strong>{formatDate(run.startedAt)}</strong>
              <small>{primaryRunInputPreview(run, definition, i18n)}</small>
            </span>
          </button>
        ))}
      </section>

      <LogicEvalSuitePanel
        evalRuns={evalRuns}
        evalSuites={evalSuites}
        loading={loadingEvalRuns}
        runs={runs}
        selectedRunId={selectedRunId}
        runningEvalSuiteId={runningEvalSuiteId}
        onRunEvalSuite={onRunEvalSuite}
        onSelectEvalRun={onSelectEvalRun}
        onSelectRunById={onSelectRunById}
      />
    </>
  );
}
