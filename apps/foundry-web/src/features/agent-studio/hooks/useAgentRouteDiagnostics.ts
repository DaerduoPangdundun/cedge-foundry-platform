import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { I18nApi } from "../../../i18n";
import type { Selection } from "../../../shared/types";
import {
  buildAgentStudioDiagnosticFocus,
  type AgentStudioDiagnosticFocus,
  type AgentStudioDiagnosticProgressActionExecutionPacket,
  type AgentStudioDiagnosticProgressActionRunnerFollowUpPacket,
  type AgentStudioDiagnosticProgressActionRunnerResultPacket,
  type AgentStudioDiagnosticStreamHandoffPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import type { EditorPanelId } from "../model/types";
import {
  agentJobDetailPath,
  agentJobProgressPath,
  agentJobProgressStreamPath,
  agentJobRouteAnchor,
  getAgentDraft,
  getAgentJob,
  getAgentJobProgress
} from "../services/agentStudioPersistence";
import { agentStudioRouteDiagnosticTarget } from "../model/agentStudioRouteDiagnostics";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";

export function useAgentRouteDiagnostics({
  applyAgentDraft,
  currentProjectId,
  i18n,
  onSelect,
  openAgentRequestRef,
  openAgentRequestStillCurrent,
  selection,
  setAgentNotice,
  setDiagnosticFocus,
  setEditorPanel
}: {
  applyAgentDraft: (
    agent: PlatformAgentDraftRecord,
    bindingOverride?: RuntimeAgentResourceBinding | null
  ) => boolean;
  currentProjectId: string | null;
  i18n: I18nApi;
  onSelect: (selection: Selection) => void;
  openAgentRequestRef: MutableRefObject<number>;
  openAgentRequestStillCurrent: (requestId: number, projectId: string | null) => boolean;
  selection: Selection;
  setAgentNotice: Dispatch<SetStateAction<string | null>>;
  setDiagnosticFocus: Dispatch<SetStateAction<AgentStudioDiagnosticFocus | null>>;
  setEditorPanel: Dispatch<SetStateAction<EditorPanelId>>;
}) {
  const consumedRouteDiagnosticRef = useRef<string | null>(null);

  useEffect(() => {
    const target = agentStudioRouteDiagnosticTarget(currentProjectId);
    if (!target) return;
    const key = [
      target.binding.projectId,
      target.binding.resourceId,
      target.agentId,
      target.jobId,
      target.diagnosticView,
      target.progressExecutionPacket?.intent.actionId ?? "",
      target.progressExecutionPacket?.intent.targetPath ?? "",
      target.progressExecutionPacket ? (target.progressExecutionPacket.preflight.ok ? "ok" : "blocked") : "",
      target.progressRunnerResultPacket?.outcome.status ?? "",
      target.progressRunnerResultPacket?.outcome.planKind ?? "",
      target.progressRunnerFollowUpPacket?.followUp.action ?? "",
      target.progressRunnerFollowUpPacket?.followUp.targetPath
        ?? target.progressRunnerFollowUpPacket?.followUp.routeAnchor
        ?? "",
      target.streamHandoffPacket?.continueCursorPath ?? "",
      target.streamHandoffPacket?.cursor ?? ""
    ].join(":");
    if (consumedRouteDiagnosticRef.current === key) return;
    consumedRouteDiagnosticRef.current = key;
    const requestId = openAgentRequestRef.current + 1;
    openAgentRequestRef.current = requestId;
    setAgentNotice(null);
    void (async () => {
      try {
        const draftResponse = await getAgentDraft({ agentId: target.agentId, binding: target.binding });
        if (!openAgentRequestStillCurrent(requestId, target.binding.projectId)) return;
        if (!applyAgentDraft(draftResponse.draft, target.binding)) return;
        const nextSelection = target.diagnosticView === "progress"
          ? await agentRouteProgressSelection(
              target.agentId,
              target.jobId,
              target.binding,
              target.streamHandoffPacket,
              target.progressExecutionPacket,
              target.progressRunnerResultPacket,
              target.progressRunnerFollowUpPacket
            )
          : await agentRouteJobSelection(target.agentId, target.jobId, target.binding);
        if (!openAgentRequestStillCurrent(requestId, target.binding.projectId)) return;
        setEditorPanel("overview");
        setDiagnosticFocus(buildAgentStudioDiagnosticFocus({
          id: target.jobId,
          mode: target.diagnosticView,
          labels: agentDiagnosticFocusTimelineLabels(i18n),
          formatNumber: i18n.number,
          payload: nextSelection.payload,
          source: "route",
          title: target.diagnosticView === "progress"
            ? i18n.t("agentStudio.diagnosticFocusProgressTitle", { id: target.jobId })
            : i18n.t("agentStudio.diagnosticFocusJobTitle", { id: target.jobId }),
          meta: `${target.agentId} / ${target.binding.resourceId}`
        }));
        onSelect(nextSelection);
      } catch (error) {
        if (!openAgentRequestStillCurrent(requestId, target.binding.projectId)) return;
        consumedRouteDiagnosticRef.current = null;
        setAgentNotice(error instanceof Error ? error.message : i18n.t("agentStudio.loadDraftFailed"));
      }
    })();
  }, [
    applyAgentDraft,
    currentProjectId,
    i18n,
    onSelect,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    setAgentNotice,
    setDiagnosticFocus,
    setEditorPanel
  ]);

  useEffect(() => {
    if (!selection || selection.type !== "agentJob") return;
    const payload = recordPayload(selection.payload);
    if (!payload) return;
    const jobId = textPayloadValue(payload, "jobId") ?? selection.id;
    if (!jobId) return;
    const routeTarget = agentStudioRouteDiagnosticTarget(currentProjectId);
    setDiagnosticFocus(buildAgentStudioDiagnosticFocus({
      id: jobId,
      mode: textPayloadValue(payload, "diagnosticProgressPath") ? "progress" : "job",
      labels: agentDiagnosticFocusTimelineLabels(i18n),
      formatNumber: i18n.number,
      payload,
      source: routeTarget?.jobId === jobId ? "route" : "operator",
      title: i18n.t("agentStudio.diagnosticFocusJobTitle", { id: jobId }),
      meta: textPayloadValue(payload, "agentId")
    }));
  }, [currentProjectId, i18n, selection, setDiagnosticFocus]);
}

export async function agentRouteProgressSelection(
  agentId: string,
  jobId: string,
  binding: RuntimeAgentResourceBinding,
  streamHandoffPacket?: AgentStudioDiagnosticStreamHandoffPacket,
  progressExecutionPacket?: AgentStudioDiagnosticProgressActionExecutionPacket,
  progressRunnerResultPacket?: AgentStudioDiagnosticProgressActionRunnerResultPacket,
  progressRunnerFollowUpPacket?: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket
): Promise<NonNullable<Selection>> {
  const response = await getAgentJobProgress({ agentId, binding, jobId });
  return {
    type: "agentJob",
    id: response.jobId,
    displayId: response.jobId,
    payload: agentRouteDiagnosticPayload(agentId, response.jobId, binding, {
      agentId: response.agentId,
      jobId: response.jobId,
      status: response.status,
      progress: response.progress,
      events: response.events,
      contextCompactionReadiness: response.contextCompactionReadiness,
      runtimeContinuation: response.runtimeContinuation,
      runtimeContinuationExecution: response.runtimeContinuationExecution,
      runtimeDynamicSubplan: response.runtimeDynamicSubplan,
      runtimeDynamicNodeQueueItems: response.runtimeDynamicNodeQueueItems,
      diagnosticProgressCursor: response.cursor,
      diagnosticProgressSnapshotRequired: response.snapshotRequired,
      diagnosticProgressRefreshedAt: response.generatedAt,
      ...(progressExecutionPacket
        ? {
            diagnosticProgressExecutionPacket: progressExecutionPacket,
            diagnosticProgressExecutionIntent: progressExecutionPacket.intent,
            diagnosticProgressExecutionPreflight: progressExecutionPacket.preflight
          }
        : {}),
      ...(progressRunnerResultPacket
        ? { diagnosticProgressRunnerResultPacket: progressRunnerResultPacket }
        : {}),
      ...(progressRunnerFollowUpPacket
        ? { diagnosticProgressRunnerFollowUpPacket: progressRunnerFollowUpPacket }
        : {}),
      ...(streamHandoffPacket
        ? {
            diagnosticProgressAutoSubscribe: true,
            diagnosticProgressStreamHandoffCursor: streamHandoffPacket.cursor,
            diagnosticProgressStreamHandoffPath: streamHandoffPacket.continueCursorPath,
            diagnosticProgressSubscriptionPath: streamHandoffPacket.continueCursorPath
          }
        : {})
    })
  };
}

export function agentDiagnosticFocusTimelineLabels(i18n: I18nApi) {
  return {
    stage: i18n.t("agentStudio.diagnosticFocusStage"),
    updated: i18n.t("agentStudio.diagnosticFocusUpdated"),
    latestEvent: i18n.t("agentStudio.diagnosticFocusLatestEvent"),
    eventCount: i18n.t("agentStudio.diagnosticFocusEventCount"),
    replayGap: i18n.t("agentStudio.diagnosticFocusReplayGap"),
    historyCapped: i18n.t("agentStudio.diagnosticFocusHistoryCapped"),
    snapshotRequired: i18n.t("agentStudio.diagnosticFocusSnapshotRequired"),
    runnableNodes: i18n.t("agentStudio.diagnosticFocusRunnableNodes"),
    runningNodes: i18n.t("agentStudio.diagnosticFocusRunningNodes"),
    blockedNodes: i18n.t("agentStudio.diagnosticFocusBlockedNodes"),
    resumeHint: i18n.t("agentStudio.diagnosticFocusResumeHint"),
    resumeRetryable: i18n.t("agentStudio.diagnosticFocusResumeRetryable"),
    resumeNode: i18n.t("agentStudio.diagnosticFocusResumeNode"),
    continuation: i18n.t("agentStudio.diagnosticFocusContinuation"),
    dynamicQueue: i18n.t("agentStudio.diagnosticFocusDynamicQueue"),
    compactionPresent: i18n.t("agentStudio.diagnosticFocusCompactionPresent"),
    compactionUsable: i18n.t("agentStudio.diagnosticFocusCompactionUsable"),
    compactionRenderable: i18n.t("agentStudio.diagnosticFocusCompactionRenderable"),
    compactionStoreBacked: i18n.t("agentStudio.diagnosticFocusCompactionStoreBacked"),
    compactionReferenceOnly: i18n.t("agentStudio.diagnosticFocusCompactionReferenceOnly"),
    compactionReason: i18n.t("agentStudio.diagnosticFocusCompactionReason")
  };
}

async function agentRouteJobSelection(
  agentId: string,
  jobId: string,
  binding: RuntimeAgentResourceBinding
): Promise<NonNullable<Selection>> {
  const response = await getAgentJob({ agentId, binding, jobId });
  const job = recordPayload(response.job) ?? { jobId, agentId };
  return {
    type: "agentJob",
    id: textPayloadValue(job, "jobId") ?? jobId,
    displayId: textPayloadValue(job, "jobId") ?? jobId,
    payload: agentRouteDiagnosticPayload(agentId, textPayloadValue(job, "jobId") ?? jobId, binding, {
      ...job,
      diagnosticRefreshedAt: response.generatedAt
    })
  };
}

function agentRouteDiagnosticPayload(
  agentId: string,
  jobId: string,
  binding: RuntimeAgentResourceBinding,
  payload: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...payload,
    diagnosticRefreshPath: agentJobDetailPath({ agentId, binding, jobId }),
    diagnosticProgressPath: agentJobProgressPath({ agentId, binding, jobId }),
    diagnosticProgressStreamPath: agentJobProgressStreamPath({ agentId, binding, jobId, once: true }),
    diagnosticProgressSubscriptionPath: agentJobProgressStreamPath({ agentId, binding, jobId }),
    diagnosticJobRouteAnchor: agentJobRouteAnchor({ agentId, binding, jobId }),
    diagnosticProgressRouteAnchor: agentJobRouteAnchor({ agentId, binding, jobId, progress: true }),
    diagnosticRefreshKind: "agentJob",
    diagnosticRefreshJobId: jobId
  };
}

function recordPayload(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textPayloadValue(record: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
  }
  return undefined;
}
