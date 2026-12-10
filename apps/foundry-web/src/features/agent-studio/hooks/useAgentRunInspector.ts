import { useRef, useState } from "react";
import type {
  PlatformAgentConversationDeleteResponse,
  PlatformAgentDraftRecord,
  PlatformAgentRunFeedbackRating,
  PlatformAgentRunFeedbackResponse,
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentRunsResponse,
  PlatformAgentRuntimeSessionResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import type { ToolResultRecord, ToolResultResponse } from "#shared";

import { apiDelete, apiGet, apiPost } from "../../../shared/api";
import { agentProjectQuery, agentScopeQuery } from "../model/agentStudioModel";
import { runtimeAgentRequestScope, type RuntimeAgentResourceBinding } from "../model/resourceBinding";

type LastAgentRun = PlatformAgentTestRunResponse | PlatformAgentRunResponse | PlatformAgentRunRecord | null;

type UseAgentRunInspectorOptions = {
  getCurrentBinding: (agent?: PlatformAgentDraftRecord | null) => RuntimeAgentResourceBinding | null;
  requestScopeStillCurrent: (projectId: string | null, resourceId?: string) => boolean;
  projectRequiredMessage: string;
  runHistoryLoadFailedMessage: string;
  toolResultLoadFailedMessage: string;
  feedbackSavedMessage: string;
  feedbackFailedMessage: string;
  setAgentNotice: (message: string | null) => void;
  setLastTestRun: (run: LastAgentRun) => void;
};

export function useAgentRunInspector({
  getCurrentBinding,
  requestScopeStillCurrent,
  projectRequiredMessage,
  runHistoryLoadFailedMessage,
  toolResultLoadFailedMessage,
  feedbackSavedMessage,
  feedbackFailedMessage,
  setAgentNotice,
  setLastTestRun
}: UseAgentRunInspectorOptions) {
  const [runHistory, setRunHistory] = useState<PlatformAgentRunRecord[]>([]);
  const [loadingRunHistory, setLoadingRunHistory] = useState(false);
  const [runHistoryError, setRunHistoryError] = useState<string | null>(null);
  const [submittingRunFeedback, setSubmittingRunFeedback] = useState<PlatformAgentRunFeedbackRating | null>(null);
  const [selectedToolResult, setSelectedToolResult] = useState<ToolResultRecord | null>(null);
  const [selectedToolResultId, setSelectedToolResultId] = useState<string | null>(null);
  const [loadingToolResultId, setLoadingToolResultId] = useState<string | null>(null);
  const [toolResultError, setToolResultError] = useState<string | null>(null);
  const toolResultRequestRef = useRef(0);
  const runHistoryRequestRef = useRef(0);
  const toolResultCacheRef = useRef(new Map<string, ToolResultRecord>());
  const toolResultPromiseRef = useRef(new Map<string, Promise<ToolResultRecord | null>>());
  const runtimeSessionCacheRef = useRef(new Map<string, PlatformAgentRuntimeSessionResponse>());
  const runtimeSessionPromiseRef = useRef(
    new Map<string, Promise<PlatformAgentRuntimeSessionResponse | null>>()
  );

  async function resolveRuntimeSession(
    agentId: string,
    runId: string
  ): Promise<PlatformAgentRuntimeSessionResponse | null> {
    const binding = getCurrentBinding();
    if (!binding) throw new Error(projectRequiredMessage);
    const cacheKey = `${binding.projectId}:${binding.resourceId}:${agentId}:${runId}`;
    const cached = runtimeSessionCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const pending = runtimeSessionPromiseRef.current.get(cacheKey);
    if (pending) return pending;

    const request = apiGet<PlatformAgentRuntimeSessionResponse>(
      `/api/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}/runtime-session?${agentScopeQuery(binding.projectId, binding)}`
    )
      .then((response) => {
        if (!requestScopeStillCurrent(binding.projectId, binding.resourceId)) return null;
        runtimeSessionCacheRef.current.set(cacheKey, response);
        return response;
      })
      .finally(() => {
        runtimeSessionPromiseRef.current.delete(cacheKey);
      });
    runtimeSessionPromiseRef.current.set(cacheKey, request);
    return request;
  }

  async function resolveToolResult(resultId: string): Promise<ToolResultRecord | null> {
    if (!resultId) return null;
    const binding = getCurrentBinding();
    if (!binding) return null;
    const cacheKey = `${binding.projectId}:${binding.resourceId}:${resultId}`;
    const cached = toolResultCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const pending = toolResultPromiseRef.current.get(cacheKey);
    if (pending) return pending;

    const request = apiGet<ToolResultResponse>(
      `/api/tool-results/${encodeURIComponent(resultId)}?${agentScopeQuery(binding.projectId, binding)}`
    )
      .then((response) => {
        if (!requestScopeStillCurrent(binding.projectId, binding.resourceId)) return null;
        toolResultCacheRef.current.set(cacheKey, response.record);
        return response.record;
      })
      .catch(() => null)
      .finally(() => {
        toolResultPromiseRef.current.delete(cacheKey);
      });
    toolResultPromiseRef.current.set(cacheKey, request);
    return request;
  }

  async function loadAgentRunHistory(
    agentId: string,
    binding: RuntimeAgentResourceBinding
  ): Promise<PlatformAgentRunRecord[]> {
    const requestId = runHistoryRequestRef.current + 1;
    runHistoryRequestRef.current = requestId;
    setLoadingRunHistory(true);
    setRunHistoryError(null);
    try {
      const response = await apiGet<PlatformAgentRunsResponse>(
        `/api/agents/${encodeURIComponent(agentId)}/runs?${agentProjectQuery(binding.projectId, 100, binding)}`
      );
      if (
        requestId !== runHistoryRequestRef.current ||
        !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      )
        return [];
      setRunHistory(response.runs);
      return response.runs;
    } catch (error) {
      if (
        requestId !== runHistoryRequestRef.current ||
        !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      )
        return [];
      setRunHistory([]);
      setRunHistoryError(error instanceof Error ? error.message : runHistoryLoadFailedMessage);
      return [];
    } finally {
      if (requestId === runHistoryRequestRef.current && requestScopeStillCurrent(binding.projectId, binding.resourceId))
        setLoadingRunHistory(false);
    }
  }

  async function openToolResult(resultId: string) {
    if (!resultId) return;
    const binding = getCurrentBinding();
    if (!binding) {
      setToolResultError(projectRequiredMessage);
      return;
    }
    const requestId = toolResultRequestRef.current + 1;
    toolResultRequestRef.current = requestId;
    setSelectedToolResultId(resultId);
    setSelectedToolResult(null);
    setToolResultError(null);
    setLoadingToolResultId(resultId);
    try {
      const response = await apiGet<ToolResultResponse>(
        `/api/tool-results/${encodeURIComponent(resultId)}?${agentScopeQuery(binding.projectId, binding)}`
      );
      if (
        requestId !== toolResultRequestRef.current ||
        !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      )
        return;
      setSelectedToolResult(response.record);
    } catch (error) {
      if (
        requestId !== toolResultRequestRef.current ||
        !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      )
        return;
      setToolResultError(error instanceof Error ? error.message : toolResultLoadFailedMessage);
    } finally {
      if (requestId === toolResultRequestRef.current) setLoadingToolResultId(null);
    }
  }

  async function deleteAgentConversation(
    activeAgent: PlatformAgentDraftRecord,
    conversationId: string
  ): Promise<boolean> {
    const binding = getCurrentBinding(activeAgent);
    if (!binding) {
      setAgentNotice(projectRequiredMessage);
      return false;
    }
    try {
      const result = await apiDelete<PlatformAgentConversationDeleteResponse>(
        `/api/agents/${encodeURIComponent(activeAgent.agentId)}/conversations/${encodeURIComponent(conversationId)}?${agentScopeQuery(binding.projectId, binding)}`
      );
      if (!requestScopeStillCurrent(binding.projectId, binding.resourceId)) return false;
      // In-flight history reads started before deletion must not repopulate the list.
      runHistoryRequestRef.current += 1;
      setLoadingRunHistory(false);
      const deleted = new Set(result.deletedRunIds);
      setRunHistory((runs) => runs.filter((run) => !deleted.has(run.runId)));
      return true;
    } catch (error) {
      if (requestScopeStillCurrent(binding.projectId, binding.resourceId)) {
        setAgentNotice(error instanceof Error ? error.message : "Conversation deletion failed");
      }
      return false;
    }
  }

  function closeToolResult() {
    toolResultRequestRef.current += 1;
    setSelectedToolResult(null);
    setSelectedToolResultId(null);
    setToolResultError(null);
    setLoadingToolResultId(null);
  }

  function resetRunInspector() {
    runHistoryRequestRef.current += 1;
    toolResultCacheRef.current.clear();
    toolResultPromiseRef.current.clear();
    runtimeSessionCacheRef.current.clear();
    runtimeSessionPromiseRef.current.clear();
    setRunHistory([]);
    setRunHistoryError(null);
    setLoadingRunHistory(false);
    clearRunSelection();
  }

  function clearRunSelection() {
    setSubmittingRunFeedback(null);
    closeToolResult();
  }

  async function submitRunFeedback(
    activeAgent: PlatformAgentDraftRecord | null,
    lastTestRun: LastAgentRun,
    rating: PlatformAgentRunFeedbackRating
  ) {
    if (!activeAgent || lastTestRun?.kind !== "agent_run") return;
    const binding = getCurrentBinding(activeAgent);
    if (!binding) {
      setAgentNotice(projectRequiredMessage);
      return;
    }
    const requestProjectId = binding.projectId;
    const requestResourceId = binding.resourceId;
    setSubmittingRunFeedback(rating);
    try {
      const response = await apiPost<PlatformAgentRunFeedbackResponse>(
        `/api/agents/${encodeURIComponent(activeAgent.agentId)}/runs/${encodeURIComponent(lastTestRun.runId)}/feedback?${agentScopeQuery(binding.projectId, binding)}`,
        {
          ...runtimeAgentRequestScope(binding),
          rating
        }
      );
      if (!requestScopeStillCurrent(requestProjectId, requestResourceId)) return;
      setLastTestRun(response.run);
      setRunHistory((runs) => runs.map((run) => (run.runId === response.run.runId ? response.run : run)));
      setAgentNotice(feedbackSavedMessage);
    } catch (error) {
      if (!requestScopeStillCurrent(requestProjectId, requestResourceId)) return;
      setAgentNotice(error instanceof Error ? error.message : feedbackFailedMessage);
    } finally {
      if (requestScopeStillCurrent(requestProjectId, requestResourceId)) setSubmittingRunFeedback(null);
    }
  }

  return {
    runHistory,
    loadingRunHistory,
    runHistoryError,
    submittingRunFeedback,
    selectedToolResult,
    selectedToolResultId,
    loadingToolResultId,
    toolResultError,
    loadAgentRunHistory,
    deleteAgentConversation,
    resolveToolResult,
    resolveRuntimeSession,
    openToolResult,
    closeToolResult,
    clearRunSelection,
    resetRunInspector,
    submitRunFeedback
  };
}
