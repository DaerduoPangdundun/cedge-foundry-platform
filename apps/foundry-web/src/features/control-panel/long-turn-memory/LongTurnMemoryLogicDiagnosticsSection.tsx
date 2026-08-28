import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  logicBlockDisplayName,
  type LogicBlockOption,
  type LogicDiagnosticsPanel,
  type LogicInputKey,
  type LogicPreviewRun
} from "./longTurnMemoryLogicDemoModel";
import type { LogicInputProblem } from "./longTurnMemoryLogicDerivedState";

export function LongTurnMemoryLogicDiagnosticsSection({
  activeLogicInput,
  latestLogicPreviewRun,
  logicDiagnosticsPanel,
  logicInputProblems,
  logicOutputBlock,
  logicPreviewIssueCount,
  logicPreviewJsonOutput,
  logicPreviewOutput,
  logicPreviewOutputValue,
  setActiveLogicInput,
  setLogicDiagnosticsPanel
}: {
  activeLogicInput: LogicInputKey;
  latestLogicPreviewRun: LogicPreviewRun | undefined;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicInputProblems: LogicInputProblem[];
  logicOutputBlock: LogicBlockOption | null;
  logicPreviewIssueCount: number;
  logicPreviewJsonOutput: string;
  logicPreviewOutput: string;
  logicPreviewOutputValue: string;
  setActiveLogicInput: Dispatch<SetStateAction<LogicInputKey>>;
  setLogicDiagnosticsPanel: Dispatch<SetStateAction<LogicDiagnosticsPanel>>;
}) {
  const i18n = useI18n();

  return (
    <>
      <footer className="aip-control-long-turn-logic-statusbar">
        <Button
          className={logicDiagnosticsPanel === "problems" ? "is-active" : undefined}
          minimal
          onClick={() => setLogicDiagnosticsPanel((panel) => (panel === "problems" ? null : "problems"))}
        >
          <Icon icon="issue" />{i18n.t("aipControl.longTurnMemory.problems")} <Tag minimal>{logicPreviewIssueCount}</Tag>
        </Button>
        <Button
          className={logicDiagnosticsPanel === "trace" ? "is-active" : undefined}
          minimal
          onClick={() => setLogicDiagnosticsPanel((panel) => (panel === "trace" ? null : "trace"))}
        >
          <Icon icon="timeline-line-chart" />{i18n.t("aipControl.longTurnMemory.trace")}
        </Button>
      </footer>
      {logicDiagnosticsPanel ? (
        <section className="aip-control-long-turn-logic-diagnostics">
          <header>
            <strong>{i18n.t(`aipControl.longTurnMemory.${logicDiagnosticsPanel}`)}</strong>
            <Button
              icon="cross"
              minimal
              small
              aria-label={i18n.t("aipControl.longTurnMemory.closeDiagnostics")}
              onClick={() => setLogicDiagnosticsPanel(null)}
            />
          </header>
          {logicDiagnosticsPanel === "problems" ? (
            <div className="aip-control-long-turn-logic-diagnostic-list">
              {logicInputProblems.map((problem) => (
                <Button
                  key={problem.inputKey}
                  className={activeLogicInput === problem.inputKey ? "is-active" : undefined}
                  minimal
                  onClick={() => setActiveLogicInput(problem.inputKey)}
                >
                  <Icon icon="warning-sign" />
                  <span>
                    {i18n.t(
                      problem.messageKey === "logicProblemInputUnused"
                        ? "aipControl.longTurnMemory.logicProblemInputUnused"
                        : "aipControl.longTurnMemory.logicProblemTitleUnused",
                      { input: problem.label }
                    )}
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <div className="aip-control-long-turn-logic-trace-list">
              {logicPreviewOutputValue || latestLogicPreviewRun ? (
                <>
                  <article><Tag minimal>1</Tag><span>{i18n.t("aipControl.longTurnMemory.logicTraceExecutionStarted")}</span><Icon icon="duplicate" /></article>
                  <article><Tag icon="tick-circle" intent={Intent.SUCCESS} minimal>2</Tag><span>{logicOutputBlock ? logicBlockDisplayName(logicOutputBlock, i18n) : i18n.t("aipControl.longTurnMemory.logicTraceBuildPayload")}</span><Icon icon="caret-down" /></article>
                  <article className="aip-control-long-turn-logic-trace-output">
                    <Tag icon="tick-circle" intent={Intent.SUCCESS}>{i18n.t("aipControl.longTurnMemory.successfullyRan")}</Tag>
                    <pre>{logicPreviewJsonOutput || logicPreviewOutput}</pre>
                    <small>{i18n.t("aipControl.longTurnMemory.logicPreviewDuration")}</small>
                  </article>
                  <div className="aip-control-long-turn-logic-trace-timeline" aria-label={i18n.t("aipControl.longTurnMemory.trace")}>
                    {[9, 109, 209, 309, 409, 509, 609, 709, 809, 909].map((tick) => (
                      <span key={tick}>{tick}ms</span>
                    ))}
                  </div>
                </>
              ) : (
                <p>{i18n.t("aipControl.longTurnMemory.logicTraceEmpty")}</p>
              )}
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}
