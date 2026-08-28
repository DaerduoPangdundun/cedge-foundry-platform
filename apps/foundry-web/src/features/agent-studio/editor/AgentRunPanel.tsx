import { Button, Icon } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ToolResultRecord } from "#shared";
import type {
  PlatformAgentGovernanceSettings,
  PlatformAgentRunFeedbackRating,
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentRuntimeSessionResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import { RobotAvatar } from "../components/RobotAvatar";
import type { AgentRunProgressEvent, AgentRunTranscriptDraft } from "../model/types";
import { AgentRunAnswer } from "./AgentRunAnswer";
import { AgentRunCadPreview } from "./AgentRunCadPreview";
import type { CadPreviewArtifact } from "./AgentRunToolResultModel";
import { AgentRunToolCallList } from "./AgentRunToolCallList";
import { AgentRuntimeSessionPanel } from "./AgentRuntimeSessionPanel";
import type { VegaChartArtifact } from "./AgentRunVegaChartPreview";
import "./AgentRunReasoningDrawer.css";

import {
  agentProgressIcon,
  agentProgressMeta,
  agentRunTimelineEvents,
  automaticRetrievalEmbeddingSourceLabel,
  automaticRetrievalModeLabel,
  automaticRetrievalRunSummary,
  automaticRetrievalStatusLabel,
  automaticRetrievalSummaryText,
  compactAgentToolCallItems,
  compactDuration,
  platformAwarenessSummary,
  resumeCheckpointSummary,
  runElapsedMs,
  runStatusKind,
  runStatusLabelKey,
  runtimeKnowledgeSourceTypeLabel,
  runtimeKnowledgeSources,
  shortJsonPreview,
  stringValue,
  toolCadPreviewArtifact,
  toolChartArtifact,
  traceEventFallbackTitle,
  traceEventIcon,
  traceEventMeta,
  traceEventModelContent,
  traceEventTaskPlan,
  traceEventToolCalls,
  type AgentRunPreview
} from "./AgentRunPanelModel";

const AgentRunVegaChartPreview = lazy(() =>
  import("./AgentRunVegaChartPreview").then((module) => ({
    default: module.AgentRunVegaChartPreview
  }))
);

export function AgentRunPanel({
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
  onResolveToolResult,
  onResolveRuntimeSession,
  onSubmitRunFeedback
}: {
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
  onResolveToolResult: (resultId: string) => Promise<ToolResultRecord | null>;
  onResolveRuntimeSession?: (runId: string) => Promise<PlatformAgentRuntimeSessionResponse | null>;
  onSubmitRunFeedback: (rating: PlatformAgentRunFeedbackRating) => void;
}) {
  const i18n = useI18n();
  const [runClockNowMs, setRunClockNowMs] = useState(() => Date.now());
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [runtimeSession, setRuntimeSession] = useState<PlatformAgentRuntimeSessionResponse | null>(null);
  const [runtimeSessionError, setRuntimeSessionError] = useState<string | null>(null);
  const [loadingRuntimeSession, setLoadingRuntimeSession] = useState(false);
  const [runtimeSessionLoadAttempt, setRuntimeSessionLoadAttempt] = useState(0);
  const resolveRuntimeSessionRef = useRef(onResolveRuntimeSession);
  resolveRuntimeSessionRef.current = onResolveRuntimeSession;
  useEffect(() => {
    setRuntimeSession(null);
    setRuntimeSessionError(null);
    setLoadingRuntimeSession(false);
    setRuntimeSessionLoadAttempt(0);
  }, [lastTestRun?.runId]);
  useEffect(() => {
    if (!reasoningOpen || !lastTestRun || runtimeSession || loadingRuntimeSession || runtimeSessionError) return;
    const resolver = resolveRuntimeSessionRef.current;
    if (!resolver) return;
    let active = true;
    setLoadingRuntimeSession(true);
    void resolver(lastTestRun.runId)
      .then((response) => {
        if (!active) return;
        if (response) setRuntimeSession(response);
        else setRuntimeSessionError(i18n.t("agentStudio.runtimeSessionUnavailable"));
      })
      .catch((error) => {
        if (!active) return;
        setRuntimeSessionError(error instanceof Error ? error.message : i18n.t("agentStudio.runtimeSessionUnavailable"));
      })
      .finally(() => {
        if (active) setLoadingRuntimeSession(false);
      });
    return () => {
      active = false;
    };
  }, [reasoningOpen, lastTestRun?.runId, runtimeSessionLoadAttempt]);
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
  const inlineCadPreviews = lastTestRun
    ? lastTestRun.toolCalls
        .map(toolCadPreviewArtifact)
        .filter((preview): preview is CadPreviewArtifact => preview !== null)
    : [];
  const [resolvedCadPreviews, setResolvedCadPreviews] = useState<CadPreviewArtifact[]>([]);
  const resolveToolResultRef = useRef(onResolveToolResult);
  resolveToolResultRef.current = onResolveToolResult;
  useEffect(() => {
    setResolvedCadPreviews([]);
    const unresolvedCalls = (lastTestRun?.toolCalls ?? []).filter(
      (call) => call.name === "agent.cad" && !toolCadPreviewArtifact(call) && Boolean(call.resultRef?.resultId)
    );
    if (!unresolvedCalls.length) return undefined;
    let cancelled = false;
    void Promise.all(
      unresolvedCalls.map(async (call) => {
        const resultId = call.resultRef?.resultId;
        if (!resultId) return null;
        const record = await resolveToolResultRef.current(resultId);
        return record ? toolCadPreviewArtifact({ ...call, resultPreview: record.result }) : null;
      })
    ).then((previews) => {
      if (cancelled) return;
      setResolvedCadPreviews(previews.filter((preview): preview is CadPreviewArtifact => preview !== null));
    });
    return () => {
      cancelled = true;
    };
  }, [lastTestRun]);
  const answerCadPreviews = [...inlineCadPreviews, ...resolvedCadPreviews];
  const timelineEvents = agentRunTimelineEvents(lastTestRun);
  const resumeSummary = resumeCheckpointSummary(lastTestRun);
  const knowledgeSources = runtimeKnowledgeSources(lastTestRun);
  const platformAwareness = platformAwarenessSummary(lastTestRun);
  const automaticRetrieval = automaticRetrievalRunSummary(lastTestRun);
  const toolResultJson = selectedToolResult ? JSON.stringify(selectedToolResult.result, null, 2) : "";
  const runDetailsMeta = [
    timelineEvents.length
      ? i18n.t("agentStudio.runTimelineSummary", {
          count: i18n.number(timelineEvents.length)
        })
      : "",
    lastTestRun
      ? i18n.t("agentStudio.runHistoryTools", {
          count: i18n.number(lastTestRun.toolCalls.length)
        })
      : pendingRun?.phase === "failed"
        ? ""
        : pendingRunNote
  ]
    .filter(Boolean)
    .join(" / ");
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
      <div className="agent-studio-editor__user-message">{transcriptInput}</div>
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
          <button
            aria-label={i18n.t("agentStudio.closeDetailsPanel")}
            className="agent-studio-editor__run-details-backdrop"
            type="button"
            onClick={() => setReasoningOpen(false)}
          />
          <div className="agent-studio-editor__run-details-body">
            <header className="agent-studio-editor__run-details-header">
              <span>
                <Icon icon="timeline-events" />
                <strong>{i18n.t("agentStudio.viewReasoning")}</strong>
              </span>
              <Button
                aria-label={i18n.t("agentStudio.closeDetailsPanel")}
                icon="cross"
                minimal
                small
                onClick={() => setReasoningOpen(false)}
              />
            </header>
            {loadingRuntimeSession ? (
              <div className="agent-runtime-session__state" role="status">
                <Icon icon="refresh" />
                <span>{i18n.t("agentStudio.runtimeSessionLoading")}</span>
              </div>
            ) : runtimeSessionError ? (
              <div className="agent-runtime-session__state is-error" role="alert">
                <Icon icon="warning-sign" />
                <span>{runtimeSessionError}</span>
                <Button
                  minimal
                  small
                  text={i18n.t("agentStudio.runtimeSessionRetry")}
                  onClick={() => {
                    setRuntimeSessionError(null);
                    setRuntimeSessionLoadAttempt((attempt) => attempt + 1);
                  }}
                />
              </div>
            ) : runtimeSession ? (
              <AgentRuntimeSessionPanel response={runtimeSession} />
            ) : null}
            {pendingRun && pendingRun.phase !== "failed" ? (
              <div className={`agent-studio-editor__run-activity phase-${pendingRun.phase}`}>
                <Icon icon={pendingRunIcon as never} />
                <span>
                  <strong>{pendingRunNote}</strong>
                  {pendingRunDetail ? <small>{pendingRunDetail}</small> : null}
                </span>
                <span className="agent-studio-editor__pending-dot" />
              </div>
            ) : null}
            {lastTestRun && knowledgeSources.length ? (
              <div className="agent-studio-editor__documentation-evidence">
                <Icon icon="tick-circle" />
                <strong>{i18n.t("agentStudio.documentationContextUsed")}</strong>
                <span>
                  {i18n.t("agentStudio.documentationContextUsedSummary", {
                    count: knowledgeSources.length
                  })}
                </span>
              </div>
            ) : null}
            {automaticRetrieval ? (
              <div className="agent-studio-editor__automatic-retrieval">
                <Icon icon="search" />
                <div>
                  <strong>{i18n.t("agentStudio.automaticRetrievalRuntime")}</strong>
                  <span>{automaticRetrievalSummaryText(automaticRetrieval, i18n)}</span>
                  <div className="agent-studio-editor__automatic-retrieval-contexts">
                    {automaticRetrieval.contexts.map((context) => {
                      const metaParts = [
                        context.retrieval
                          ? automaticRetrievalModeLabel(context.retrieval, i18n)
                          : automaticRetrievalStatusLabel(context.status, i18n),
                        context.resultCount !== null
                          ? i18n.t("agentStudio.automaticRetrievalChunkCount", {
                              count: i18n.number(context.resultCount)
                            })
                          : "",
                        context.requestedLimit !== null
                          ? i18n.t("agentStudio.automaticRetrievalLimit", {
                              limit: i18n.number(context.requestedLimit)
                            })
                          : "",
                        context.embeddingModelId || context.embeddingModel
                          ? i18n.t("agentStudio.automaticRetrievalEmbeddingModel", {
                              model: context.embeddingModelId || context.embeddingModel
                            })
                          : context.embeddingStatus
                            ? i18n.t("agentStudio.automaticRetrievalEmbeddingStatus", {
                                status: context.embeddingStatus
                              })
                            : "",
                        context.embeddingEndpointSource
                          ? i18n.t("agentStudio.automaticRetrievalEmbeddingSource", {
                              source: automaticRetrievalEmbeddingSourceLabel(context.embeddingEndpointSource, i18n)
                            })
                          : "",
                        context.embeddingProvider
                          ? i18n.t("agentStudio.automaticRetrievalEmbeddingProvider", {
                              provider: context.embeddingProvider
                            })
                          : "",
                        context.functionId
                          ? i18n.t("agentStudio.automaticRetrievalFunction", {
                              functionId: context.functionId,
                              version: context.functionVersion || ""
                            })
                          : ""
                      ].filter(Boolean);
                      const issue =
                        context.error || context.reason || context.embeddingError
                          ? i18n.t("agentStudio.automaticRetrievalIssue", {
                              status: automaticRetrievalStatusLabel(context.status, i18n),
                              detail: context.error || context.reason || context.embeddingError
                            })
                          : "";
                      return (
                        <article key={context.key}>
                          <strong>{context.title}</strong>
                          <small>{metaParts.join(" / ")}</small>
                          <div>
                            {context.datasetId ? (
                              <code>
                                {i18n.t("agentStudio.automaticRetrievalDataset", { dataset: context.datasetId })}
                              </code>
                            ) : null}
                            {context.indexId ? (
                              <code>{i18n.t("agentStudio.automaticRetrievalIndex", { index: context.indexId })}</code>
                            ) : null}
                            {context.projectId ? (
                              <code>
                                {i18n.t("agentStudio.automaticRetrievalProject", { project: context.projectId })}
                              </code>
                            ) : null}
                          </div>
                          {issue ? <em>{issue}</em> : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
            {platformAwareness ? (
              <div className="agent-studio-editor__platform-awareness">
                <Icon icon="data-lineage" />
                <div>
                  <strong>{i18n.t("agentStudio.platformAwarenessLoaded")}</strong>
                  <span>
                    {i18n.t("agentStudio.platformAwarenessLoadedSummary", {
                      projects: i18n.number(platformAwareness.accountProjectCount),
                      resources: i18n.number(platformAwareness.resourceCount)
                    })}
                  </span>
                  <div className="agent-studio-editor__platform-awareness-tags">
                    {platformAwareness.projectLabel ? (
                      <code>
                        {i18n.t("agentStudio.platformAwarenessProject", {
                          project: platformAwareness.projectLabel
                        })}
                      </code>
                    ) : null}
                    {platformAwareness.globalIndexKinds.length ? (
                      <small>
                        {i18n.t("agentStudio.platformAwarenessIndexKinds", {
                          kinds: platformAwareness.globalIndexKinds.join(", ")
                        })}
                      </small>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
            {resumeSummary ? (
              <div className="agent-studio-editor__resume-checkpoints">
                <Icon icon="history" />
                <strong>{i18n.t("agentStudio.resumeCheckpoint")}</strong>
                <span>{resumeSummary.resumeNodeId}</span>
                {resumeSummary.reusedNodeCount ? (
                  <small>
                    {i18n.t("agentStudio.reusedNodeCount", {
                      count: resumeSummary.reusedNodeCount
                    })}
                  </small>
                ) : null}
                {resumeSummary.checkpointLabels.map((label) => (
                  <code key={label}>{label}</code>
                ))}
              </div>
            ) : null}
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
            {timelineEvents.length ? (
              <div className="agent-studio-editor__run-timeline" aria-label={i18n.t("agentStudio.runTimeline")}>
                <header>
                  <Icon icon="timeline-events" />
                  <strong>{i18n.t("agentStudio.runTimeline")}</strong>
                  <span>
                    {i18n.t("agentStudio.runTimelineSummary", {
                      count: i18n.number(timelineEvents.length)
                    })}
                  </span>
                </header>
                {timelineEvents.map((event, index) => {
                  const model = traceEventModelContent(event);
                  const taskPlan = traceEventTaskPlan(event);
                  const toolCalls = traceEventToolCalls(event);
                  const meta = traceEventMeta(event, i18n);
                  return (
                    <details
                      className={["agent-studio-editor__run-timeline-event", event.status].filter(Boolean).join(" ")}
                      key={event.id || `${lastTestRun?.runId ?? "run"}-${event.type}-${index}`}
                    >
                      <summary>
                        <Icon icon={traceEventIcon(event) as never} />
                        <span>
                          <strong>{event.title || traceEventFallbackTitle(event, i18n)}</strong>
                          {meta ? <small>{meta}</small> : null}
                        </span>
                        <Icon className="agent-studio-editor__step-caret" icon="caret-down" size={11} />
                      </summary>
                      <div className="agent-studio-editor__run-timeline-body">
                        {event.type === "task_plan" ? (
                          <section>
                            <h4>Plan</h4>
                            {taskPlan.summary ? <p>{taskPlan.summary}</p> : null}
                            <div className="agent-studio-editor__resume-checkpoints compact">
                              {taskPlan.kind ? <code>{taskPlan.kind}</code> : null}
                              {taskPlan.evidenceScope ? <code>{taskPlan.evidenceScope}</code> : null}
                            </div>
                            {taskPlan.candidateTools.length ? (
                              <div className="agent-studio-editor__run-timeline-tools">
                                {taskPlan.candidateTools.map((tool, toolIndex) => (
                                  <article key={`${event.id}-candidate-${toolIndex}`}>
                                    <strong>
                                      {stringValue(tool.providerName) ||
                                        stringValue(tool.toolName) ||
                                        i18n.t("agentStudio.tool")}
                                    </strong>
                                    <small>{stringValue(tool.toolName)}</small>
                                    <p>{stringValue(tool.reason)}</p>
                                  </article>
                                ))}
                              </div>
                            ) : null}
                            {taskPlan.steps.length ? (
                              <ol>
                                {taskPlan.steps.map((step, stepIndex) => (
                                  <li key={`${event.id}-step-${stepIndex}`}>{step}</li>
                                ))}
                              </ol>
                            ) : null}
                            {taskPlan.stopCriteria.length ? (
                              <ul>
                                {taskPlan.stopCriteria.map((criterion, criterionIndex) => (
                                  <li key={`${event.id}-stop-${criterionIndex}`}>{criterion}</li>
                                ))}
                              </ul>
                            ) : null}
                          </section>
                        ) : null}
                        {model.content ? (
                          <section>
                            <h4>{i18n.t("agentStudio.trace.modelContent")}</h4>
                            <pre>{model.content}</pre>
                          </section>
                        ) : event.type === "model_turn" ? (
                          <section>
                            <h4>{i18n.t("agentStudio.trace.modelContent")}</h4>
                            <p>{i18n.t("agentStudio.trace.noModelContent")}</p>
                          </section>
                        ) : null}
                        {model.reasoningContent ? (
                          <section>
                            <h4>{i18n.t("agentStudio.trace.reasoningContent")}</h4>
                            <pre>{model.reasoningContent}</pre>
                          </section>
                        ) : null}
                        {model.finishReason ? (
                          <small>
                            {i18n.t("agentStudio.trace.finishReason", {
                              reason: model.finishReason
                            })}
                          </small>
                        ) : null}
                        {toolCalls.length ? (
                          <section>
                            <h4>{i18n.t("agentStudio.trace.requestedTools")}</h4>
                            <div className="agent-studio-editor__run-timeline-tools">
                              {toolCalls.map((call, callIndex) => (
                                <article key={`${event.id}-tool-${callIndex}`}>
                                  <strong>{stringValue(call.name) || i18n.t("agentStudio.tool")}</strong>
                                  <code>{shortJsonPreview(call.arguments)}</code>
                                </article>
                              ))}
                            </div>
                          </section>
                        ) : null}
                        {event.error ? <p className="agent-studio-editor__run-timeline-error">{event.error}</p> : null}
                      </div>
                    </details>
                  );
                })}
              </div>
            ) : null}
            {knowledgeSources.length ? (
              <div className="agent-studio-editor__notepad-sources">
                <Icon icon="document" />
                <strong>{i18n.t("agentStudio.runtimeKnowledgeSources")}</strong>
                {knowledgeSources.map((source) => (
                  <span key={source.sourceId}>
                    <small>{runtimeKnowledgeSourceTypeLabel(source.sourceType, i18n)}</small> {source.title}
                    {source.resourceId ? <code>{source.resourceId}</code> : null}
                  </span>
                ))}
              </div>
            ) : null}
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
        {streamedProgressEvents.length ? (
          <ol className="agent-studio-editor__run-live-events">
            {streamedProgressEvents.map((event, index) => (
              <li key={`${event.phase}-${event.status}-${event.toolCallId ?? event.turn ?? index}-${index}`}>
                <Icon icon={agentProgressIcon(event) as never} size={12} />
                <span>{event.message}</span>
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
        {answerCadPreviews.length ? (
          <div className="agent-studio-editor__answer-artifacts">
            {answerCadPreviews.map((preview, index) => (
              <AgentRunCadPreview
                key={`${lastTestRun?.runId ?? "run"}-cad-${preview.drawingSourceSha256 || index}`}
                preview={preview}
              />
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
                  <dd>{selectedToolResult.tool.name}</dd>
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
