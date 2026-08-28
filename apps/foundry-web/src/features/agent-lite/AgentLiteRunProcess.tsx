import { Icon, type IconName } from "@blueprintjs/core";
import type { PlatformAgentRunResponse, PlatformAgentTraceEvent } from "#shared/agents";
import type { I18nApi } from "../../i18n/core";
import { useI18n } from "../../i18n/context";
import type { AgentRunStreamProgressEvent } from "./agentLiteSessionClient";

function liteProgressIcon(event: AgentRunStreamProgressEvent): IconName {
  if (event.status === "failed" || event.phase === "runtime_error") return "warning-sign";
  if (event.phase === "tool_call") return "build";
  if (event.phase === "model_turn" || event.phase === "final_answer") return "chat";
  if (event.phase === "schema_context" || event.phase === "long_turn_memory") return "search";
  return "timeline-events";
}

function liteProgressMeta(event: AgentRunStreamProgressEvent, i18n: I18nApi): string {
  return [
    event.toolName ?? "",
    event.turn ? i18n.t("agentStudio.trace.turn", { turn: i18n.number(event.turn) }) : "",
    event.status
  ].filter(Boolean).join(" / ");
}

export function AgentLiteLiveProcess({ events }: { events: AgentRunStreamProgressEvent[] }) {
  const i18n = useI18n();
  return (
    <ol className="agent-lite-live-events" aria-label={i18n.t("agentStudio.lite.liveRunEvents")}>
      {events.map((event, index) => (
        <li key={`${event.phase}-${event.status}-${event.toolCallId ?? event.turn ?? index}-${index}`}>
          <Icon icon={liteProgressIcon(event)} size={12} />
          <span>{event.message}</span>
          <small>{liteProgressMeta(event, i18n)}</small>
        </li>
      ))}
    </ol>
  );
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function objectRows(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.map(recordValue).filter((row) => Object.keys(row).length > 0)
    : [];
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function shortJsonPreview(value: unknown, limit = 900): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.length <= limit ? value : `${value.slice(0, limit)}...`;
  try {
    const json = JSON.stringify(value, null, 2);
    return json.length <= limit ? json : `${json.slice(0, limit)}...`;
  } catch {
    return "";
  }
}

const AGENT_LITE_TIMELINE_EVENT_TYPES = new Set<PlatformAgentTraceEvent["type"]>([
  "task_plan",
  "model_turn",
  "model_tool_call",
  "tool_execution",
  "tool_result",
  "incomplete_run",
  "runtime_error"
]);

function traceMetadata(event: PlatformAgentTraceEvent | undefined): Record<string, unknown> {
  return recordValue(event?.metadata);
}

function traceEventIcon(event: PlatformAgentTraceEvent): IconName {
  if (event.status === "failed" || event.type === "runtime_error" || event.type === "incomplete_run") return "warning-sign";
  if (event.type === "task_plan") return "properties";
  if (event.type === "model_turn") return "chat";
  if (event.type === "model_tool_call") return "send-to";
  if (event.type === "tool_execution") return "build";
  if (event.type === "tool_result") return event.status === "skipped" ? "history" : "tick-circle";
  return "time";
}

function traceEventFallbackTitle(event: PlatformAgentTraceEvent, i18n: I18nApi): string {
  if (event.type === "task_plan") return i18n.t("agentStudio.lite.taskPlan");
  if (event.type === "model_turn") return i18n.t("agentStudio.trace.modelTurn");
  if (event.type === "model_tool_call") return i18n.t("agentStudio.trace.modelToolCall");
  if (event.type === "tool_execution") return i18n.t("agentStudio.trace.toolExecution");
  if (event.type === "tool_result") return i18n.t("agentStudio.trace.toolResult");
  if (event.type === "runtime_error") return i18n.t("agentStudio.trace.runtimeError");
  if (event.type === "incomplete_run") return i18n.t("agentStudio.trace.incompleteRun");
  return event.type;
}

function traceStatusLabel(status: PlatformAgentTraceEvent["status"], i18n: I18nApi): string {
  if (status === "completed") return i18n.t("agentStudio.trace.status.completed");
  if (status === "failed") return i18n.t("agentStudio.trace.status.failed");
  if (status === "skipped") return i18n.t("agentStudio.trace.status.skipped");
  if (status === "incomplete") return i18n.t("agentStudio.trace.status.incomplete");
  if (status === "pending") return i18n.t("agentStudio.trace.status.running");
  return "";
}

function traceEventMeta(event: PlatformAgentTraceEvent, i18n: I18nApi): string {
  const metadata = traceMetadata(event);
  return [
    traceStatusLabel(event.status, i18n),
    numberValue(metadata.turn) !== null ? i18n.t("agentStudio.trace.turn", { turn: i18n.number(numberValue(metadata.turn) ?? 0) }) : "",
    event.toolName || event.providerToolName || stringValue(metadata.toolName),
    numberValue(metadata.toolCallCount) !== null ? i18n.t("agentStudio.trace.toolCalls", { count: i18n.number(numberValue(metadata.toolCallCount) ?? 0) }) : "",
    stringValue(metadata.finishReason) ? i18n.t("agentStudio.trace.finishReason", { reason: stringValue(metadata.finishReason) }) : "",
    event.durationMs ? `${event.durationMs}ms` : ""
  ].filter(Boolean).join(" / ");
}

function traceEventToolCalls(event: PlatformAgentTraceEvent): Array<Record<string, unknown>> {
  return objectRows(recordValue(event.output).toolCalls);
}

function traceEventModelContent(event: PlatformAgentTraceEvent): { content: string; finishReason: string; reasoningContent: string } {
  const output = recordValue(event.output);
  return {
    content: stringValue(output.content),
    finishReason: stringValue(output.finishReason),
    reasoningContent: stringValue(output.reasoningContent)
  };
}

function traceEventTaskPlan(event: PlatformAgentTraceEvent): {
  summary: string;
  kind: string;
  evidenceScope: string;
  steps: string[];
  stopCriteria: string[];
  candidateTools: Array<Record<string, unknown>>;
} {
  const output = recordValue(event.output);
  return {
    summary: stringValue(output.summary),
    kind: stringValue(output.kind),
    evidenceScope: stringValue(output.evidenceScope),
    steps: stringArrayValue(output.steps),
    stopCriteria: stringArrayValue(output.stopCriteria),
    candidateTools: objectRows(output.candidateTools)
  };
}

function runTimelineEvents(run: PlatformAgentRunResponse): PlatformAgentTraceEvent[] {
  return (run.trace ?? []).filter((event) => AGENT_LITE_TIMELINE_EVENT_TYPES.has(event.type));
}

function automaticRetrievalSummary(run: PlatformAgentRunResponse): {
  resultCount: number;
  errorCount: number;
  contexts: Array<{
    key: string;
    title: string;
    status: string;
    retrieval: string;
    resultCount: number | null;
    requestedLimit: number | null;
    projectId: string;
    datasetId: string;
    indexId: string;
    embeddingModel: string;
    reason: string;
    error: string;
  }>;
} | null {
  const readTrace = run.trace?.find((event) => event.type === "read_instructions");
  const metadata = traceMetadata(readTrace);
  const contexts = objectRows(metadata.automaticRetrievalContexts).map((context, index) => ({
    key: stringValue(context.contextId) || `retrieval-${index}`,
    title: stringValue(context.title) || stringValue(context.contextId) || "retrieval",
    status: stringValue(context.status) || "configured",
    retrieval: stringValue(context.retrieval),
    resultCount: numberValue(context.resultCount),
    requestedLimit: numberValue(context.requestedLimit) ?? numberValue(context.limit),
    projectId: stringValue(context.projectId),
    datasetId: stringValue(context.datasetId),
    indexId: stringValue(context.indexId),
    embeddingModel: stringValue(context.embeddingModelId) || stringValue(context.embeddingModel),
    reason: stringValue(context.reason),
    error: stringValue(context.error) || stringValue(context.embeddingError)
  }));
  const configuredCount = numberValue(metadata.automaticRetrievalContextCount) ?? contexts.length;
  if (!configuredCount && !contexts.length) return null;
  return {
    resultCount: numberValue(metadata.automaticRetrievalResultCount) ?? contexts.reduce((sum, context) => sum + (context.resultCount ?? 0), 0),
    errorCount: numberValue(metadata.automaticRetrievalErrorCount) ?? contexts.filter((context) => context.status === "failed" || Boolean(context.error)).length,
    contexts
  };
}

function readInstructionRuntimeMetadata(run: PlatformAgentRunResponse): {
  disabledTools: string[];
  runtimeToolBindings: number | null;
  residentTools: string[];
  sessionTools: string[];
} {
  const metadata = traceMetadata(run.trace?.find((event) => event.type === "read_instructions"));
  return {
    disabledTools: stringArrayValue(metadata.disabledRuntimeToolNames),
    runtimeToolBindings: numberValue(metadata.runtimeToolBindings),
    residentTools: stringArrayValue(metadata.residentToolBindings),
    sessionTools: stringArrayValue(metadata.sessionToolBindings)
  };
}

function timestampMs(value: string | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function runElapsedMs(run: PlatformAgentRunResponse | undefined, startedAtMs: number | undefined, nowMs = Date.now()): number | null {
  if (!run) return startedAtMs ? Math.max(0, nowMs - startedAtMs) : null;
  const eventTimes = (run.trace ?? [])
    .map((event) => timestampMs(event.createdAt))
    .filter((time): time is number => time !== null);
  const generatedAt = timestampMs(run.generatedAt);
  if (eventTimes.length) {
    const start = Math.min(...eventTimes);
    const end = Math.max(...eventTimes, generatedAt ?? 0);
    if (end >= start) return end - start;
  }
  const durationSum = (run.trace ?? []).reduce((sum, event) => sum + (event.durationMs ?? 0), 0);
  return durationSum > 0 ? durationSum : 0;
}

function compactDuration(durationMs: number | null): string {
  if (durationMs === null) return "";
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  if (totalSeconds < 1) return "<1s";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function runStatusKind(status: PlatformAgentRunResponse["status"] | undefined): "completed" | "failed" | "incomplete" | "running" {
  if (!status) return "running";
  if (status === "failed") return "failed";
  if (status === "incomplete") return "incomplete";
  return "completed";
}

export function AgentLiteRunProcess({
  nowMs,
  progressEvents = [],
  run,
  startedAtMs
}: {
  nowMs: number;
  progressEvents?: AgentRunStreamProgressEvent[];
  run?: PlatformAgentRunResponse;
  startedAtMs?: number;
}) {
  const i18n = useI18n();
  const timelineEvents = run ? runTimelineEvents(run) : [];
  const automaticRetrieval = run ? automaticRetrievalSummary(run) : null;
  const runtimeMetadata = run ? readInstructionRuntimeMetadata(run) : {
    disabledTools: [],
    runtimeToolBindings: null,
    residentTools: [],
    sessionTools: []
  };
  const status = runStatusKind(run?.status);
  const elapsed = compactDuration(runElapsedMs(run, startedAtMs, nowMs));
  const runMeta = [
    timelineEvents.length
      ? i18n.t("agentStudio.runTimelineSummary", { count: i18n.number(timelineEvents.length) })
      : progressEvents.length
        ? i18n.t("agentStudio.runTimelineSummary", { count: i18n.number(progressEvents.length) })
        : "",
    i18n.t("agentStudio.runHistoryTools", { count: i18n.number(run?.toolCalls?.length ?? 0) }),
    automaticRetrieval
      ? i18n.t("agentStudio.lite.retrievedCount", { count: i18n.number(automaticRetrieval.resultCount) })
      : ""
  ].filter(Boolean).join(" / ");
  const statusLabel = i18n.t(
    status === "completed"
      ? "agentStudio.runStatus.completed"
      : status === "failed"
        ? "agentStudio.runStatus.failed"
        : status === "incomplete"
          ? "agentStudio.runStatus.incomplete"
          : "agentStudio.runStatus.running"
  );

  return (
    <details className={`agent-studio-editor__run-details agent-lite-run-details${run ? "" : " agent-lite-run-details--summary-only"}`}>
      <summary>
        <Icon icon="timeline-events" />
        <span>
          <strong>{i18n.t("agentStudio.viewReasoning")}</strong>
          {runMeta ? <small>{runMeta}</small> : null}
        </span>
        <em className={`agent-studio-editor__run-status ${status}`}>{statusLabel}{elapsed ? ` ${elapsed}` : ""}</em>
        {run ? <Icon className="agent-studio-editor__step-caret" icon="caret-down" size={11} /> : null}
      </summary>
      {run ? (
        <div className="agent-studio-editor__run-details-body">
        {automaticRetrieval ? (
          <div className="agent-studio-editor__automatic-retrieval">
            <Icon icon="search" />
            <div>
              <strong>{i18n.t("agentStudio.automaticRetrievalRuntime")}</strong>
              <span>{i18n.t("agentStudio.lite.retrievalSummary", {
                errors: i18n.number(automaticRetrieval.errorCount),
                results: i18n.number(automaticRetrieval.resultCount)
              })}</span>
              <div className="agent-studio-editor__automatic-retrieval-contexts">
                {automaticRetrieval.contexts.map((context) => (
                  <article key={context.key}>
                    <strong>{context.title}</strong>
                    <small>{[
                      context.retrieval || context.status,
                      context.resultCount !== null ? i18n.t("agentStudio.automaticRetrievalChunkCount", { count: i18n.number(context.resultCount) }) : "",
                      context.requestedLimit !== null ? i18n.t("agentStudio.automaticRetrievalLimit", { limit: i18n.number(context.requestedLimit) }) : "",
                      context.embeddingModel
                    ].filter(Boolean).join(" / ")}</small>
                    <div>
                      {context.datasetId ? <code>{i18n.t("agentStudio.automaticRetrievalDataset", { dataset: context.datasetId })}</code> : null}
                      {context.indexId ? <code>{i18n.t("agentStudio.automaticRetrievalIndex", { index: context.indexId })}</code> : null}
                      {context.projectId ? <code>{i18n.t("agentStudio.automaticRetrievalProject", { project: context.projectId })}</code> : null}
                    </div>
                    {context.error || context.reason ? <em>{context.error || context.reason}</em> : null}
                  </article>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        <div className="agent-studio-editor__resume-checkpoints agent-lite-runtime-scope">
          <Icon icon="shield" />
          <strong>{i18n.t("agentStudio.lite.runtimeScope")}</strong>
          {runtimeMetadata.runtimeToolBindings !== null ? <span>{i18n.t("agentStudio.lite.runtimeTools", { count: i18n.number(runtimeMetadata.runtimeToolBindings) })}</span> : null}
          {runtimeMetadata.sessionTools.map((toolName) => <code key={`session-${toolName}`}>{toolName}</code>)}
          {runtimeMetadata.residentTools.map((toolName) => <code key={`resident-${toolName}`}>{toolName}</code>)}
          {runtimeMetadata.disabledTools.map((toolName) => <small key={`disabled-${toolName}`}>{i18n.t("agentStudio.lite.disabledTool", { tool: toolName })}</small>)}
        </div>

        <div className="agent-studio-editor__palantir-step compact">
          <Icon icon="properties" />
          <strong>{i18n.t("agentStudio.readInstructions")}</strong>
          <Icon icon="caret-right" size={11} />
        </div>

        {timelineEvents.length ? (
          <div className="agent-studio-editor__run-timeline" aria-label={i18n.t("agentStudio.runTimeline")}>
            <header>
              <Icon icon="timeline-events" />
              <strong>{i18n.t("agentStudio.runTimeline")}</strong>
              <span>{i18n.t("agentStudio.runTimelineSummary", { count: i18n.number(timelineEvents.length) })}</span>
            </header>
            {timelineEvents.map((event, index) => {
              const model = traceEventModelContent(event);
              const taskPlan = traceEventTaskPlan(event);
              const toolCalls = traceEventToolCalls(event);
              const meta = traceEventMeta(event, i18n);
              return (
                <details
                  className={["agent-studio-editor__run-timeline-event", event.status].filter(Boolean).join(" ")}
                  key={event.id || `${run.runId}-${event.type}-${index}`}
                >
                  <summary>
                    <Icon icon={traceEventIcon(event)} />
                    <span>
                      <strong>{event.title || traceEventFallbackTitle(event, i18n)}</strong>
                      {meta ? <small>{meta}</small> : null}
                    </span>
                    <Icon className="agent-studio-editor__step-caret" icon="caret-down" size={11} />
                  </summary>
                  <div className="agent-studio-editor__run-timeline-body">
                    {event.type === "task_plan" ? (
                      <section>
                        <h4>{i18n.t("agentStudio.lite.taskPlan")}</h4>
                        {taskPlan.summary ? <p>{taskPlan.summary}</p> : null}
                        <div className="agent-studio-editor__resume-checkpoints compact">
                          {taskPlan.kind ? <code>{taskPlan.kind}</code> : null}
                          {taskPlan.evidenceScope ? <code>{taskPlan.evidenceScope}</code> : null}
                        </div>
                        {taskPlan.candidateTools.length ? (
                          <div className="agent-studio-editor__run-timeline-tools">
                            {taskPlan.candidateTools.map((tool, toolIndex) => (
                              <article key={`${event.id}-candidate-${toolIndex}`}>
                                <strong>{stringValue(tool.providerName) || stringValue(tool.toolName) || i18n.t("agentStudio.tool")}</strong>
                                <small>{stringValue(tool.toolName)}</small>
                                <p>{stringValue(tool.reason)}</p>
                              </article>
                            ))}
                          </div>
                        ) : null}
                        {taskPlan.steps.length ? (
                          <ol>
                            {taskPlan.steps.map((step, stepIndex) => <li key={`${event.id}-step-${stepIndex}`}>{step}</li>)}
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
                    {model.finishReason ? <small>{i18n.t("agentStudio.trace.finishReason", { reason: model.finishReason })}</small> : null}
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

        {run.toolCalls?.length ? (
          <div className="agent-lite-tool-calls">
            {run.toolCalls.map((call, index) => (
              <details className="agent-studio-editor__palantir-step tool" data-tool-name={call.name} key={`${run.runId}-${call.name}-${index}`}>
                <summary className="agent-studio-editor__palantir-step-title">
                  <Icon icon={call.ok === false ? "warning-sign" : "build"} />
                  <strong>{call.name}</strong>
                  <Icon className="agent-studio-editor__step-caret" icon="caret-down" size={11} />
                </summary>
                <p>{call.resultSummary}</p>
                {call.error ? <small>{call.error}</small> : null}
                {call.resultRef ? <code>{call.resultRef.path}</code> : null}
              </details>
            ))}
          </div>
        ) : null}
        </div>
      ) : null}
    </details>
  );
}

