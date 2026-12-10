import type {
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse,
} from "#shared/agents";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import type { AgentRunProgressEvent, AgentRunTranscriptDraft } from "../model/types";
import {
  compactCellValue,
  numberValue,
  objectRows,
  recordValue,
  stringArray,
  stringValue,
  toolResultRows,
  toolSqlQuery
} from "./AgentRunToolResultModel";

export { platformCatalogPreview } from "./AgentRunPlatformCatalogModel";
export {
  compactCellValue,
  longTurnMemoryFrameRows,
  longTurnMemoryFrameUrl,
  resourceFileEvidencePreview,
  shortJsonPreview,
  stringValue,
  toolCadPreviewArtifacts,
  toolChartArtifact,
  toolResultColumns,
  toolResultRows,
  toolSqlQuery
} from "./AgentRunToolResultModel";

export type AgentToolCallPreview = PlatformAgentTestRunResponse["toolCalls"][number];
type AgentTraceEvent = PlatformAgentTestRunResponse["trace"][number];
type IndexedAgentToolCall = { call: AgentToolCallPreview; index: number };
export type AgentToolCallRenderItem =
  | { kind: "call"; call: AgentToolCallPreview; index: number }
  | { kind: "collapsed"; calls: IndexedAgentToolCall[]; key: string };
type AgentTimelineEventType = AgentTraceEvent["type"];
type RuntimeKnowledgeSource = {
  sourceType: "notepad" | "dataset";
  sourceId: string;
  title: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
};
type PlatformAwarenessSummary = {
  accountProjectCount: number;
  resourceCount: number;
  projectLabel: string;
  globalIndexKinds: string[];
};
type AutomaticRetrievalRunContext = {
  key: string;
  title: string;
  functionId: string;
  functionVersion: string;
  status: string;
  retrieval: string;
  resultCount: number | null;
  requestedLimit: number | null;
  projectId: string;
  datasetId: string;
  indexId: string;
  embeddingStatus: string;
  embeddingEndpointSource: string;
  embeddingModel: string;
  embeddingModelId: string;
  embeddingProvider: string;
  embeddingError: string;
  reason: string;
  error: string;
};
type AutomaticRetrievalRunSummary = {
  configuredCount: number;
  resultCount: number;
  errorCount: number;
  contexts: AutomaticRetrievalRunContext[];
  ran: boolean;
};

const agentTimelineEventTypes = new Set<AgentTimelineEventType>([
  "task_plan",
  "model_turn",
  "model_tool_call",
  "tool_execution",
  "tool_result",
  "evidence_pack",
  "output_validation",
  "incomplete_run",
  "runtime_error",
]);

export function compactToolCallResult(call: AgentToolCallPreview): string {
  if (call.ok === false) return call.error ?? call.resultSummary;
  const row = toolResultRows(call)[0];
  if (!row) return call.resultSummary;
  return Object.entries(row)
    .slice(0, 3)
    .map(([key, value]) => `${key}: ${compactCellValue(value)}`)
    .join(", ");
}

export function compactAgentToolCallItems(
  calls: AgentToolCallPreview[],
): AgentToolCallRenderItem[] {
  const lastSqlCallIndexByName = new Map<string, number>();
  calls.forEach((call, index) => {
    if (toolSqlQuery(call)) lastSqlCallIndexByName.set(call.name, index);
  });
  const items: AgentToolCallRenderItem[] = [];
  let collapsed: IndexedAgentToolCall[] = [];
  const flushCollapsed = () => {
    if (!collapsed.length) return;
    items.push({
      kind: "collapsed",
      calls: collapsed,
      key: collapsed.map((item) => `${item.call.name}:${item.index}`).join("|"),
    });
    collapsed = [];
  };
  calls.forEach((call, index) => {
    const lastSqlIndex = lastSqlCallIndexByName.get(call.name);
    const shouldCollapse =
      Boolean(toolSqlQuery(call)) &&
      lastSqlIndex !== undefined &&
      index < lastSqlIndex;
    if (shouldCollapse) {
      collapsed.push({ call, index });
      return;
    }
    flushCollapsed();
    items.push({ kind: "call", call, index });
  });
  flushCollapsed();
  return items;
}

function traceMetadata(
  event: AgentTraceEvent | undefined,
): Record<string, unknown> {
  return recordValue(event?.metadata);
}

export type AgentRunPreview =
  | PlatformAgentTestRunResponse
  | PlatformAgentRunResponse
  | PlatformAgentRunRecord;

export function agentRunTimelineEvents(
  run: AgentRunPreview | null,
): AgentTraceEvent[] {
  return (run?.trace ?? []).filter((event) =>
    agentTimelineEventTypes.has(event.type),
  );
}

export function traceEventIcon(event: AgentTraceEvent): string {
  if (
    event.status === "failed" ||
    event.type === "runtime_error" ||
    event.type === "incomplete_run"
  )
    return "warning-sign";
  if (event.type === "task_plan") return "properties";
  if (event.type === "model_turn") return "chat";
  if (event.type === "model_tool_call") return "send-to";
  if (event.type === "tool_execution") return "build";
  if (event.type === "tool_result")
    return event.status === "skipped" ? "history" : "tick-circle";
  if (event.type === "evidence_pack") return "endorsed";
  if (event.type === "output_validation") return event.status === "completed" ? "endorsed" : "warning-sign";
  return "time";
}

export function traceEventFallbackTitle(
  event: AgentTraceEvent,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (event.type === "task_plan") return "Task plan";
  if (event.type === "model_turn") return i18n.t("agentStudio.trace.modelTurn");
  if (event.type === "model_tool_call")
    return i18n.t("agentStudio.trace.modelToolCall");
  if (event.type === "tool_execution")
    return i18n.t("agentStudio.trace.toolExecution");
  if (event.type === "tool_result")
    return i18n.t("agentStudio.trace.toolResult");
  if (event.type === "evidence_pack") return "Evidence pack";
  if (event.type === "output_validation") return "Output validation";
  if (event.type === "runtime_error")
    return i18n.t("agentStudio.trace.runtimeError");
  if (event.type === "incomplete_run")
    return i18n.t("agentStudio.trace.incompleteRun");
  return event.type;
}

function traceStatusLabel(
  status: AgentTraceEvent["status"],
  i18n: ReturnType<typeof useI18n>,
): string {
  if (status === "completed")
    return i18n.t("agentStudio.trace.status.completed");
  if (status === "failed") return i18n.t("agentStudio.trace.status.failed");
  if (status === "skipped") return i18n.t("agentStudio.trace.status.skipped");
  if (status === "incomplete")
    return i18n.t("agentStudio.trace.status.incomplete");
  return "";
}

export function traceEventMeta(
  event: AgentTraceEvent,
  i18n: ReturnType<typeof useI18n>,
): string {
  const metadata = traceMetadata(event);
  const parts = [
    traceStatusLabel(event.status, i18n),
    numberValue(metadata.turn) !== null
      ? i18n.t("agentStudio.trace.turn", {
          turn: i18n.number(numberValue(metadata.turn) ?? 0),
        })
      : "",
    event.toolName || event.providerToolName || stringValue(metadata.toolName),
    numberValue(metadata.toolCallCount) !== null
      ? i18n.t("agentStudio.trace.toolCalls", {
          count: i18n.number(numberValue(metadata.toolCallCount) ?? 0),
        })
      : "",
    stringValue(metadata.finishReason)
      ? i18n.t("agentStudio.trace.finishReason", {
          reason: stringValue(metadata.finishReason),
        })
      : "",
  ];
  return parts.filter(Boolean).join(" / ");
}

export function traceEventToolCalls(
  event: AgentTraceEvent,
): Array<Record<string, unknown>> {
  const output = recordValue(event.output);
  return objectRows(output.toolCalls);
}

export function traceEventModelContent(event: AgentTraceEvent): {
  content: string;
  reasoningContent: string;
  finishReason: string;
} {
  const output = recordValue(event.output);
  return {
    content: stringValue(output.content),
    reasoningContent: stringValue(output.reasoningContent),
    finishReason: stringValue(output.finishReason),
  };
}

export function traceEventTaskPlan(event: AgentTraceEvent): {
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
    steps: stringArray(output.steps),
    stopCriteria: stringArray(output.stopCriteria),
    candidateTools: objectRows(output.candidateTools),
  };
}

export function agentProgressIcon(event: AgentRunProgressEvent): string {
  if (event.status === "failed" || event.phase === "runtime_error")
    return "warning-sign";
  if (event.phase === "tool_call") return "build";
  if (event.phase === "model_turn" || event.phase === "final_answer")
    return "chat";
  if (event.phase === "schema_context" || event.phase === "long_turn_memory")
    return "search";
  return "timeline-events";
}

export function agentProgressMeta(event: AgentRunProgressEvent): string {
  return [
    event.toolName ?? "",
    event.turn ? `turn ${event.turn}` : "",
    event.status,
  ].filter(Boolean).join(" / ");
}

export function compactAgentProgressMessage(message: string, maxCharacters = 24): string {
  const characters = Array.from(message.trim());
  if (characters.length <= maxCharacters) return characters.join("");
  return `${characters.slice(0, maxCharacters).join("")}…`;
}

function timestampMs(value: string | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export function runElapsedMs(
  run: AgentRunPreview | null,
  pendingRun: AgentRunTranscriptDraft | null,
  nowMs = Date.now(),
): number | null {
  if (pendingRun?.startedAtMs) {
    return Math.max(0, nowMs - pendingRun.startedAtMs);
  }
  if (!run) return null;
  const eventTimes = run.trace
    .map((event) => timestampMs(event.createdAt))
    .filter((time): time is number => time !== null);
  const generatedAt = timestampMs(run.generatedAt);
  if (eventTimes.length) {
    const start = Math.min(...eventTimes);
    const end = Math.max(...eventTimes, generatedAt ?? 0);
    if (end >= start) return end - start;
  }
  const durationSum = run.trace.reduce(
    (sum, event) => sum + (event.durationMs ?? 0),
    0,
  );
  return durationSum > 0 ? durationSum : 0;
}

export function compactDuration(durationMs: number | null): string {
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

export function runStatusLabelKey(
  run: AgentRunPreview | null,
  pendingRun: AgentRunTranscriptDraft | null,
): MessageKey {
  if (pendingRun && pendingRun.phase !== "failed")
    return "agentStudio.runStatus.running";
  if (run?.status === "failed" || pendingRun?.phase === "failed")
    return "agentStudio.runStatus.failed";
  if (run?.status === "incomplete") return "agentStudio.runStatus.incomplete";
  return "agentStudio.runStatus.completed";
}

export function runStatusKind(
  run: AgentRunPreview | null,
  pendingRun: AgentRunTranscriptDraft | null,
): "completed" | "failed" | "incomplete" | "running" {
  if (pendingRun && pendingRun.phase !== "failed") return "running";
  if (run?.status === "failed" || pendingRun?.phase === "failed")
    return "failed";
  if (run?.status === "incomplete") return "incomplete";
  return "completed";
}

export function platformAwarenessSummary(
  run: AgentRunPreview | null,
): PlatformAwarenessSummary | null {
  const readTrace = run?.trace.find(
    (event) => event.type === "read_instructions",
  );
  const metadata = recordValue(traceMetadata(readTrace).platformAwareness);
  if (!Object.keys(metadata).length) return null;
  const projectId = stringValue(metadata.projectId);
  const projectName = stringValue(metadata.projectName);
  const projectLabel =
    projectName && projectId && projectName !== projectId
      ? `${projectName} (${projectId})`
      : projectName || projectId;
  return {
    accountProjectCount: numberValue(metadata.accountProjectCount) ?? 0,
    resourceCount:
      numberValue(metadata.resourceCount) ??
      numberValue(metadata.resourcePreviewCount) ??
      0,
    projectLabel,
    globalIndexKinds: stringArray(metadata.globalIndexKinds),
  };
}

export function automaticRetrievalRunSummary(
  run: AgentRunPreview | null,
): AutomaticRetrievalRunSummary | null {
  const readTrace = run?.trace.find(
    (event) => event.type === "read_instructions",
  );
  const metadata = traceMetadata(readTrace);
  const configuredRows = objectRows(
    metadata.automaticRetrievalContextsConfigured,
  );
  const runtimeRows = objectRows(metadata.automaticRetrievalContexts);
  const configuredCount =
    numberValue(metadata.automaticRetrievalContextCount) ??
    Math.max(configuredRows.length, runtimeRows.length);
  if (!configuredCount && !runtimeRows.length) return null;

  const sourceRows = runtimeRows.length
    ? runtimeRows
    : configuredRows.map((context): Record<string, unknown> => ({
        ...context,
        status: "configured",
      }));
  const contexts = sourceRows.map((context, index) => {
    const title = stringValue(context.title);
    return {
      key: stringValue(context.contextId) || `${title || "retrieval"}-${index}`,
      title: title || stringValue(context.contextId) || "retrieval",
      functionId: stringValue(context.functionId),
      functionVersion: stringValue(context.functionVersion),
      status: stringValue(context.status) || "configured",
      retrieval: stringValue(context.retrieval),
      resultCount: numberValue(context.resultCount),
      requestedLimit:
        numberValue(context.requestedLimit) ?? numberValue(context.limit),
      projectId: stringValue(context.projectId),
      datasetId: stringValue(context.datasetId),
      indexId: stringValue(context.indexId),
      embeddingStatus: stringValue(context.embeddingStatus),
      embeddingEndpointSource: stringValue(context.embeddingEndpointSource),
      embeddingModel: stringValue(context.embeddingModel),
      embeddingModelId: stringValue(context.embeddingModelId),
      embeddingProvider: stringValue(context.embeddingProvider),
      embeddingError: stringValue(context.embeddingError),
      reason: stringValue(context.reason),
      error: stringValue(context.error),
    };
  });
  return {
    configuredCount,
    resultCount:
      numberValue(metadata.automaticRetrievalResultCount) ??
      contexts.reduce((sum, context) => sum + (context.resultCount ?? 0), 0),
    errorCount:
      numberValue(metadata.automaticRetrievalErrorCount) ??
      contexts.filter(
        (context) =>
          context.status === "failed" ||
          context.status === "skipped" ||
          Boolean(context.error),
      ).length,
    contexts,
    ran: runtimeRows.length > 0,
  };
}

export function automaticRetrievalModeLabel(
  retrieval: string,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (retrieval === "vector")
    return i18n.t("agentStudio.automaticRetrievalMode.vector");
  if (retrieval === "keyword")
    return i18n.t("agentStudio.automaticRetrievalMode.keyword");
  return i18n.t("agentStudio.automaticRetrievalMode.unknown");
}

export function automaticRetrievalStatusLabel(
  status: string,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (status === "completed")
    return i18n.t("agentStudio.trace.status.completed");
  if (status === "failed") return i18n.t("agentStudio.trace.status.failed");
  if (status === "skipped") return i18n.t("agentStudio.trace.status.skipped");
  if (status === "configured")
    return i18n.t("agentStudio.automaticRetrievalStatus.configured");
  return status;
}

export function automaticRetrievalEmbeddingSourceLabel(
  source: string,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (source === "aip_control")
    return i18n.t("agentStudio.automaticRetrievalEmbeddingSource.aipControl");
  if (source === "request")
    return i18n.t("agentStudio.automaticRetrievalEmbeddingSource.request");
  if (source === "aip_env")
    return i18n.t("agentStudio.automaticRetrievalEmbeddingSource.aipEnv");
  if (source === "long_turn_env")
    return i18n.t("agentStudio.automaticRetrievalEmbeddingSource.longTurnEnv");
  return source;
}

export function automaticRetrievalSummaryText(
  summary: AutomaticRetrievalRunSummary,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (!summary.ran) {
    return i18n.t("agentStudio.automaticRetrievalRuntimeConfiguredSummary", {
      contexts: i18n.number(summary.configuredCount),
    });
  }
  if (summary.errorCount) {
    return i18n.t("agentStudio.automaticRetrievalRuntimeSummaryWithIssues", {
      contexts: i18n.number(summary.configuredCount),
      chunks: i18n.number(summary.resultCount),
      issues: i18n.number(summary.errorCount),
    });
  }
  return i18n.t("agentStudio.automaticRetrievalRuntimeSummary", {
    contexts: i18n.number(summary.configuredCount),
    chunks: i18n.number(summary.resultCount),
  });
}

export function resumeCheckpointSummary(run: AgentRunPreview | null): {
  resumeNodeId: string;
  reusedNodeCount: number;
  checkpointLabels: string[];
} | null {
  const resumeTrace = run?.trace.find(
    (event) => event.type === "resume_context",
  );
  if (!resumeTrace) return null;
  const metadata = traceMetadata(resumeTrace);
  const reusedNodeIds = stringArray(metadata.reusedNodeIds);
  const checkpointLabels = Array.from(
    new Set(
      (run?.trace ?? [])
        .filter(
          (event) => event.type === "tool_result" && event.status === "skipped",
        )
        .map((event) => event.title)
        .filter(Boolean),
    ),
  );
  return {
    resumeNodeId: stringValue(metadata.resumeNodeId) || "resume",
    reusedNodeCount: reusedNodeIds.length,
    checkpointLabels,
  };
}

export function runtimeKnowledgeSources(
  run: AgentRunPreview | null,
): RuntimeKnowledgeSource[] {
  const readTrace = run?.trace.find(
    (event) => event.type === "read_instructions",
  );
  const sources = traceMetadata(readTrace).knowledgeSources;
  return Array.isArray(sources)
    ? sources.flatMap((value): RuntimeKnowledgeSource[] => {
        const source = recordValue(value);
        const sourceType = stringValue(source.sourceType);
        if (sourceType !== "notepad" && sourceType !== "dataset") return [];
        const sourceId = stringValue(source.sourceId);
        const title = stringValue(source.title) || sourceId;
        if (!sourceId || !title) return [];
        const projectId = stringValue(source.projectId);
        const resourceId = stringValue(source.resourceId);
        const resourceType = stringValue(source.resourceType);
        return [
          {
            sourceType,
            sourceId,
            title,
            ...(projectId ? { projectId } : {}),
            ...(resourceId ? { resourceId } : {}),
            ...(resourceType ? { resourceType } : {}),
          },
        ];
      })
    : [];
}

export function runtimeKnowledgeSourceTypeLabel(
  sourceType: RuntimeKnowledgeSource["sourceType"],
  i18n: ReturnType<typeof useI18n>,
): string {
  return sourceType === "dataset"
    ? i18n.t("agentStudio.knowledgeSourceType.dataset")
    : i18n.t("agentStudio.knowledgeSourceType.notepad");
}
