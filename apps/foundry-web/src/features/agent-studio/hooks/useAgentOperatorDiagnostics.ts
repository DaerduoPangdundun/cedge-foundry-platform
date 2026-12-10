import { useCallback, useEffect, useRef, useState } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { I18nApi } from "../../../i18n";
import {
  agentStudioOperatorDiagnostics,
  type AgentStudioOperatorDiagnostics
} from "../model/agentRuntimeDiagnostics";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import {
  getAgentProviderUsageSnapshot,
  listAgentJobs,
  listAgentProviderUsageAlerts,
  listAgentRuntimeDynamicNodeQueue
} from "../services/agentStudioPersistence";

export function useAgentOperatorDiagnostics({
  activeAgent,
  currentProjectId,
  currentRuntimeAgentBinding,
  i18n,
  lastTestRunId,
  liveRuntimeResourceId,
  requestScopeStillCurrent,
  studioMode
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  currentProjectId: string | null;
  currentRuntimeAgentBinding: (
    agent?: PlatformAgentDraftRecord | null
  ) => RuntimeAgentResourceBinding | null;
  i18n: I18nApi;
  lastTestRunId?: string;
  liveRuntimeResourceId?: string;
  requestScopeStillCurrent: (projectId: string | null, resourceId?: string) => boolean;
  studioMode: "home" | "wizard" | "editor";
}) {
  const [operatorDiagnostics, setOperatorDiagnostics] = useState<AgentStudioOperatorDiagnostics | null>(null);
  const [operatorDiagnosticsError, setOperatorDiagnosticsError] = useState<string | null>(null);
  const [loadingOperatorDiagnostics, setLoadingOperatorDiagnostics] = useState(false);
  const requestRef = useRef(0);

  const loadOperatorDiagnostics = useCallback(async () => {
    const agent = activeAgent;
    const binding = currentRuntimeAgentBinding(agent);
    if (!agent || !binding) {
      setOperatorDiagnostics(null);
      setOperatorDiagnosticsError(null);
      return;
    }
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoadingOperatorDiagnostics(true);
    setOperatorDiagnosticsError(null);
    try {
      const [jobs, providerUsage, providerAlerts, runtimeDynamicNodeQueue, attentionJobs] = await Promise.all([
        listAgentJobs({ agentId: agent.agentId, binding }),
        getAgentProviderUsageSnapshot({ agentId: agent.agentId, binding }),
        listAgentProviderUsageAlerts({ agentId: agent.agentId, binding }),
        listAgentRuntimeDynamicNodeQueue({ binding }),
        listAgentJobs({ agentId: agent.agentId, binding, status: "failed", limit: 100 })
      ]);
      if (
        requestId !== requestRef.current
        || !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      ) return;
      setOperatorDiagnostics(agentStudioOperatorDiagnostics({
        attentionJobs,
        jobs,
        providerUsage,
        providerAlerts,
        runtimeDynamicNodeQueue
      }));
    } catch (error) {
      if (
        requestId !== requestRef.current
        || !requestScopeStillCurrent(binding.projectId, binding.resourceId)
      ) return;
      setOperatorDiagnostics(null);
      setOperatorDiagnosticsError(
        error instanceof Error
          ? error.message
          : i18n.t("agentStudio.operatorDiagnosticsLoadFailed")
      );
    } finally {
      if (requestId === requestRef.current) setLoadingOperatorDiagnostics(false);
    }
  }, [
    activeAgent,
    currentProjectId,
    i18n,
    liveRuntimeResourceId,
    requestScopeStillCurrent
  ]);

  useEffect(() => {
    if (studioMode !== "editor") {
      setOperatorDiagnostics(null);
      setOperatorDiagnosticsError(null);
      setLoadingOperatorDiagnostics(false);
      requestRef.current += 1;
      return;
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (!document.hidden) await loadOperatorDiagnostics();
      if (!disposed) timer = setTimeout(() => { void refresh(); }, 30_000);
    };
    void refresh();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      requestRef.current += 1;
    };
  }, [studioMode, activeAgent?.agentId, liveRuntimeResourceId, lastTestRunId, loadOperatorDiagnostics]);

  return {
    loadingOperatorDiagnostics,
    loadOperatorDiagnostics,
    operatorDiagnostics,
    operatorDiagnosticsError
  };
}
