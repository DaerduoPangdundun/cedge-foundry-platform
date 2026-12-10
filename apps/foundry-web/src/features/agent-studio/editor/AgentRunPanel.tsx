import { Button, Icon } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ToolResultRecord } from "#shared";
import type {
  PlatformAgentGovernanceSettings,
  PlatformAgentRunFeedbackRating
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { AGENT_DETAILS_TOOL_PRESENTATION } from "./agentEditorPresentation";
import { RobotAvatar } from "../components/RobotAvatar";
import type { AgentRunProgressEvent, AgentRunTranscriptDraft } from "../model/types";
import { AgentRunAnswer } from "./AgentRunAnswer";
import { AgentRunToolCallList } from "./AgentRunToolCallList";
import type { VegaChartArtifact } from "./AgentRunVegaChartPreview";
import "./AgentRunReasoningDrawer.css";

import {
  agentProgressIcon,
  agentProgressMeta,
  compactAgentProgressMessage,
  compactAgentToolCallItems,
  compactDuration,
  runElapsedMs,
  runStatusKind,
  runStatusLabelKey,
  toolChartArtifact,
  type AgentRunPreview
} from "./AgentRunPanelModel";

const AgentRunVegaChartPreview = lazy(() =>
  import("./AgentRunVegaChartPreview").then((module) => ({
    default: module.AgentRunVegaChartPreview
  }))
);

export function AgentRunPanel({
  imageUrls,
  agentGovernance,
  agentName,
  agentToolNames,
  lastTestRun,
  loadingToolResultId,
  pendingRun,
  progressEvents,
  selectedToolResult,
  selectedToolResultId,
  submittingRunFeedback,
  toolResultError,
  onCloseToolResult,
  onOpenToolResult,
  onSubmitRunFeedback
}: {
  imageUrls?: string[];
  agentGovernance: PlatformAgentGovernanceSettings;
  agentName: string;
  agentToolNames: string[];
  lastTestRun: AgentRunPreview | null;
  loadingToolResultId: string | null;
  pendingRun: AgentRunTranscriptDraft | null;
  progressEvents: AgentRunProgressEvent[] | null;
  selectedToolResult: ToolResultRecord | null;
  selectedToolResultId: string | null;
  submittingRunFeedback: PlatformAgentRunFeedbackRating | null;
  toolResultError: string | null;
  onCloseToolResult: () => void;
  onOpenToolResult: (resultId: string) => void;
  onSubmitRunFeedback: (rating: PlatformAgentRunFeedbackRating) => void;
}) {
  const i18n = useI18n();
  const [runClockNowMs, setRunClockNowMs] = useState(() => Date.now());
  const [reasoningOpen, setReasoningOpen] = useState(false);
  useEffect(() => {
    if (!pendingRun || pendingRun.phase === "failed") return undefined;
    setRunClockNowMs(Date.now());
    const timer = window.setInterval(() => {
      setRunClockNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingRun?.phase, pendingRun?.startedAtMs]);
  const transcriptInput = lastTestRun?.input ?? pendingRun?.input ?? "";
  const pendingPhaseNote = pendingRun
    ? pendingRun.phase === "reading"
      ? i18n.t("agentStudio.runPhase.reading")
      : pendingRun.phase === "checking_tools"
        ? i18n.t("agentStudio.runPhase.checkingTools")
        : pendingRun.phase === "calling_tools"
          ? i18n.t("agentStudio.runPhase.callingTools")
          : pendingRun.phase === "failed"
            ? (pendingRun.error ?? i18n.t("agentStudio.runPhase.failed"))
            : i18n.t("agentStudio.runPhase.answering")
    : "";
  const pendingActivityMessage = pendingRun?.activityMessage?.trim() ?? "";
  const pendingRunNote = pendingRun
    ? pendingRun.phase === "failed"
      ? (pendingRun.error ?? pendingActivityMessage ?? i18n.t("agentStudio.runPhase.failed"))
      : pendingActivityMessage || pendingPhaseNote
    : "";
  const pendingRunDetail =
    pendingRun?.activityDetail?.trim() ||
    (pendingRun?.phase === "calling_tools" ? i18n.t("agentStudio.runPhase.toolPending") : "");
  const streamedProgressEvents = pendingRun?.progressEvents ?? progressEvents ?? [];
  const toolCallItems = lastTestRun ? compactAgentToolCallItems(lastTestRun.toolCalls) : [];
  const answerCharts = lastTestRun
    ? lastTestRun.toolCalls.map(toolChartArtifact).filter((chart): chart is VegaChartArtifact => chart !== null)
    : [];
  const toolResultJson = selectedToolResult ? JSON.stringify(selectedToolResult.result, null, 2) : "";
  const runDetailsMeta = lastTestRun
    ? i18n.t("agentStudio.runHistoryTools", {
        count: i18n.number(lastTestRun.toolCalls.length)
      })
    : pendingRun?.phase === "failed"
      ? ""
      : pendingPhaseNote;
  const runElapsed = compactDuration(runElapsedMs(lastTestRun, pendingRun, runClockNowMs));
  const runStatus = runStatusKind(lastTestRun, pendingRun);
  const runStatusLabel = i18n.t(runStatusLabelKey(lastTestRun, pendingRun));
  const pendingRunIcon =
    pendingRun?.phase === "checking_tools"
      ? "flows"
      : pendingRun?.phase === "calling_tools"
        ? "build"
        : pendingRun?.phase === "answering"
          ? "chat"
          : "properties";
  const pendingFinalAnswerText = pendingRun
    ? pendingRun.phase === "failed"
      ? pendingRunNote
      : pendingRun.phase === "answering"
        ? i18n.t("agentStudio.runPhase.waitingForAnswer")
        : ""
    : "";

  return (
    <section className="agent-studio-editor__conversation" aria-label={i18n.t("agentStudio.previewResult")}>
      <div className="agent-studio-editor__user-message">
        {imageUrls?.length ? <div className="agent-studio-editor__message-images">{imageUrls.map((url, index) => <img key={index} src={url} alt={`${i18n.t("agentStudio.attachMedia")} ${index + 1}`} />)}</div> : null}
        {transcriptInput}
      </div>
      <div className="agent-studio-editor__agent-run">
        <div className="agent-studio-editor__agent-run-label">
          <RobotAvatar className="compact" />
          <span>{agentName}</span>
        </div>
        <details
          className="agent-studio-editor__run-details"
          open={reasoningOpen}
          onToggle={(event) => setReasoningOpen(event.currentTarget.open)}
        >
          <summary>
            <Icon icon="timeline-events" />
            <span>
              <strong>{i18n.t("agentStudio.viewReasoning")}</strong>
              {runDetailsMeta ? <small>{runDetailsMeta}</small> : null}
            </span>
            {runElapsed ? (
              <em className={`agent-studio-editor__run-status ${runStatus}`}>
                {runStatusLabel} {runElapsed}
              </em>
            ) : null}
            <Icon className="agent-studio-editor__step-caret" icon="caret-down" size={11} />
          </summary>
          <div className="agent-studio-editor__run-details-body">
            <div
              className={`agent-studio-editor__palantir-step compact${pendingRun && pendingRun.phase === "reading" ? " pending" : ""}`}
            >
              <Icon icon="properties" />
              <strong>{i18n.t("agentStudio.readInstructions")}</strong>
              <Icon icon="caret-right" size={11} />
              {pendingRun && pendingRun.phase === "reading" ? (
                <span className="agent-studio-editor__pending-dot" />
              ) : null}
            </div>
            {lastTestRun ? (
              toolCallItems.length ? (
                <AgentRunToolCallList
                  items={toolCallItems}
                  loadingToolResultId={loadingToolResultId}
                  runId={lastTestRun.runId}
                  selectedToolResultId={selectedToolResultId}
                  onOpenToolResult={onOpenToolResult}
                />
              ) : agentToolNames.length ? (
                <small className="agent-studio-editor__run-note">
                  {i18n.t("agentStudio.noToolCallsThisRun", {
                    count: i18n.number(agentToolNames.length)
                  })}
                </small>
              ) : (
                <small className="agent-studio-editor__run-note">{i18n.t("agentStudio.noBoundTools")}</small>
              )
            ) : pendingRun ? (
              pendingRun.phase === "calling_tools" ? (
                <div className="agent-studio-editor__palantir-step tool pending">
                  <div className="agent-studio-editor__palantir-step-title">
                    <Icon icon="build" />
                    <strong>{pendingRunNote}</strong>
                    <Icon icon="caret-down" size={11} />
                    <span className="agent-studio-editor__pending-dot" />
                  </div>
                  {pendingRunDetail ? <p>{pendingRunDetail}</p> : null}
                </div>
              ) : null
            ) : null}
          </div>
        </details>
        {pendingRun && pendingRun.phase !== "failed" ? (
          <div className={`agent-studio-editor__run-activity phase-${pendingRun.phase}`} aria-live="polite">
            <Icon icon={pendingRunIcon as never} />
            <span>
              <strong>{pendingRunNote}</strong>
              {pendingRunDetail ? <small>{pendingRunDetail}</small> : null}
            </span>
            <span className="agent-studio-editor__pending-dot" />
          </div>
        ) : null}
        {pendingRun && pendingRun.phase !== "failed" && streamedProgressEvents.length ? (
          <ol className="agent-studio-editor__run-live-events" aria-live="polite">
            {streamedProgressEvents.map((event, index) => (
              <li key={`${event.phase}-${event.status}-${event.toolCallId ?? event.turn ?? index}-${index}`}>
                <Icon icon={agentProgressIcon(event) as never} size={12} />
                <span title={event.message}>{compactAgentProgressMessage(event.message)}</span>
                <small>{agentProgressMeta(event)}</small>
              </li>
            ))}
          </ol>
        ) : null}
        {lastTestRun ? (
          <AgentRunAnswer
            content={lastTestRun.answer}
            error={lastTestRun.status !== "completed"}
            hideVegaSpecs={answerCharts.length > 0}
          />
        ) : pendingFinalAnswerText ? (
          <AgentRunAnswer content={pendingFinalAnswerText} error={pendingRun?.phase === "failed"} pending />
        ) : null}
        {answerCharts.length ? (
          <div className="agent-studio-editor__answer-artifacts">
            {answerCharts.map((chart, index) => (
              <Suspense
                fallback={<div className="agent-studio-editor__vega-chart" aria-busy="true" />}
                key={`${lastTestRun?.runId ?? "run"}-vega-${index}`}
              >
                <AgentRunVegaChartPreview chart={chart} />
              </Suspense>
            ))}
          </div>
        ) : null}
        {lastTestRun?.kind === "agent_run" && agentGovernance.feedbackEnabled ? (
          <div className="agent-studio-editor__palantir-feedback">
            <Button
              active={lastTestRun.feedback?.rating === "helpful"}
              disabled={Boolean(submittingRunFeedback)}
              icon="tick"
              loading={submittingRunFeedback === "helpful"}
              minimal
              small
              onClick={() => onSubmitRunFeedback("helpful")}
            />
            <Button
              active={lastTestRun.feedback?.rating === "unhelpful"}
              disabled={Boolean(submittingRunFeedback)}
              icon="cross"
              loading={submittingRunFeedback === "unhelpful"}
              minimal
              small
              onClick={() => onSubmitRunFeedback("unhelpful")}
            />
            <Button minimal small icon="double-chevron-up" />
          </div>
        ) : null}
        {selectedToolResultId || toolResultError ? (
          <section className="agent-studio-editor__tool-result-panel">
            <header>
              <span>
                <Icon icon="document-open" />
                <strong>{i18n.t("agentStudio.toolResult")}</strong>
              </span>
              <Button
                minimal
                small
                icon="cross"
                aria-label={i18n.t("agentStudio.closeToolResult")}
                onClick={onCloseToolResult}
              />
            </header>
            {toolResultError ? (
              <p>{toolResultError}</p>
            ) : selectedToolResult ? (
              <>
                <dl>
                  <dt>{i18n.t("agentStudio.tool")}</dt>
                  <dd>{AGENT_DETAILS_TOOL_PRESENTATION[selectedToolResult.tool.name]
                    ? i18n.t(AGENT_DETAILS_TOOL_PRESENTATION[selectedToolResult.tool.name]!.titleKey)
                    : selectedToolResult.tool.name}</dd>
                  <dt>{i18n.t("agentStudio.resultId")}</dt>
                  <dd>{selectedToolResult.resultId}</dd>
                  <dt>{i18n.t("agentStudio.resultBytes")}</dt>
                  <dd>{selectedToolResult.bytes}</dd>
                  <dt>{i18n.t("agentStudio.resultHash")}</dt>
                  <dd>{selectedToolResult.sha256.slice(0, 16)}</dd>
                </dl>
                <pre>{toolResultJson}</pre>
              </>
            ) : (
              <p>{i18n.t("agentStudio.loadingResult")}</p>
            )}
          </section>
        ) : null}
      </div>
    </section>
  );
}
