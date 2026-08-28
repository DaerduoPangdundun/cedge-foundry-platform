import { useRef, useState } from "react";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentListCursor,
  PlatformAgentListResponse
} from "#shared/agents";
import type { PlatformApplicationsResponse } from "#shared/applications";

import { apiGet } from "../../../shared/api";
import {
  agentLibraryQuery,
  agentProjectQuery
} from "../model/agentStudioModel";
import {
  runtimeAgentBindingFromDraft,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import type { AgentHomeRow } from "../model/types";
import { rowFromAgent } from "../lib/utils";

type UseAgentLibraryOptions = {
  currentProjectId: string | null;
  projectRequiredMessage: string;
  registryUnavailableMessage: string;
  requestScopeStillCurrent: (projectId: string | null, resourceId?: string) => boolean;
  setAgentNotice: (message: string | null) => void;
};

export function useAgentLibrary({
  currentProjectId,
  projectRequiredMessage,
  registryUnavailableMessage,
  requestScopeStillCurrent,
  setAgentNotice
}: UseAgentLibraryOptions) {
  const [agentRowsForView, setAgentRowsForView] = useState<AgentHomeRow[]>([]);
  const [nextAgentCursor, setNextAgentCursor] = useState<PlatformAgentListCursor | null>(null);
  const [loadingAgents, setLoadingAgents] = useState(false);
  const [loadingMoreAgents, setLoadingMoreAgents] = useState(false);
  const [publishedApps, setPublishedApps] = useState<PlatformApplicationsResponse | null>(null);
  const agentsRequestRef = useRef(0);
  const publishedAppsRequestRef = useRef(0);

  function invalidateAgentLibrary() {
    agentsRequestRef.current += 1;
    publishedAppsRequestRef.current += 1;
  }

  function resetAgentLibrary() {
    invalidateAgentLibrary();
    setAgentRowsForView([]);
    setNextAgentCursor(null);
    setLoadingAgents(false);
    setLoadingMoreAgents(false);
    setPublishedApps(null);
  }

  function updateAgentRow(agentId: string, row: AgentHomeRow | null) {
    if (!row) return;
    setAgentRowsForView((rows) => rows.map((current) =>
      current.agentId === agentId ? row : current
    ));
  }

  function updateAgentDraftRow(agent: PlatformAgentDraftRecord) {
    updateAgentRow(agent.agentId, rowFromAgent(agent));
  }

  async function loadAgents() {
    const requestId = agentsRequestRef.current + 1;
    agentsRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    if (!currentProjectId) {
      setAgentRowsForView([]);
      setNextAgentCursor(null);
      setAgentNotice(projectRequiredMessage);
      return;
    }
    setLoadingAgents(true);
    try {
      const response = await apiGet<PlatformAgentListResponse>(
        `/api/agents?${agentLibraryQuery(currentProjectId, 25)}`
      );
      if (requestId !== agentsRequestRef.current || !requestScopeStillCurrent(requestProjectId)) return;
      const rows = response.items
        .map((agent) => {
          const agentBinding = runtimeAgentBindingFromDraft(agent);
          if (!agentBinding || agentBinding.projectId !== currentProjectId) return null;
          return rowFromAgent(agent);
        })
        .filter((row): row is AgentHomeRow => Boolean(row));
      setAgentRowsForView(rows);
      setNextAgentCursor(response.page.nextCursor);
      setAgentNotice(null);
    } catch (error) {
      if (requestId !== agentsRequestRef.current || !requestScopeStillCurrent(requestProjectId)) return;
      setAgentRowsForView([]);
      setNextAgentCursor(null);
      setAgentNotice(error instanceof Error ? error.message : registryUnavailableMessage);
    } finally {
      if (requestId === agentsRequestRef.current) setLoadingAgents(false);
    }
  }

  async function loadMoreAgents() {
    if (!currentProjectId || !nextAgentCursor || loadingMoreAgents) return;
    const requestId = agentsRequestRef.current + 1;
    agentsRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    const requestCursor = nextAgentCursor;
    setLoadingMoreAgents(true);
    try {
      const response = await apiGet<PlatformAgentListResponse>(
        `/api/agents?${agentLibraryQuery(currentProjectId, 25, requestCursor)}`
      );
      if (requestId !== agentsRequestRef.current || !requestScopeStillCurrent(requestProjectId)) return;
      if (
        response.page.nextCursor
        && response.page.nextCursor.updatedAt === requestCursor.updatedAt
        && response.page.nextCursor.agentId === requestCursor.agentId
      ) {
        throw new Error(registryUnavailableMessage);
      }
      const rows = response.items
        .map((agent) => {
          const agentBinding = runtimeAgentBindingFromDraft(agent);
          if (!agentBinding || agentBinding.projectId !== currentProjectId) return null;
          return rowFromAgent(agent);
        })
        .filter((row): row is AgentHomeRow => Boolean(row));
      setAgentRowsForView((current) => {
        const byAgentId = new Map(current.map((row) => [row.agentId, row]));
        for (const row of rows) byAgentId.set(row.agentId, row);
        return Array.from(byAgentId.values());
      });
      setNextAgentCursor(response.page.nextCursor);
      setAgentNotice(null);
    } catch (error) {
      if (requestId !== agentsRequestRef.current || !requestScopeStillCurrent(requestProjectId)) return;
      setAgentNotice(error instanceof Error ? error.message : registryUnavailableMessage);
    } finally {
      if (requestId === agentsRequestRef.current) setLoadingMoreAgents(false);
    }
  }

  async function loadPublishedApps(binding?: RuntimeAgentResourceBinding | null): Promise<PlatformApplicationsResponse | null> {
    const requestId = publishedAppsRequestRef.current + 1;
    publishedAppsRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    const requestResourceId = binding?.resourceId;
    if (!currentProjectId) {
      setPublishedApps(null);
      return null;
    }
    try {
      const response = await apiGet<PlatformApplicationsResponse>(
        `/api/apps?producer=agent&${agentProjectQuery(currentProjectId, 25, binding)}`
      );
      if (requestId !== publishedAppsRequestRef.current || !requestScopeStillCurrent(requestProjectId, requestResourceId)) return null;
      setPublishedApps(response);
      return response;
    } catch {
      if (requestId !== publishedAppsRequestRef.current || !requestScopeStillCurrent(requestProjectId, requestResourceId)) return null;
      setPublishedApps(null);
      return null;
    }
  }

  return {
    agentRowsForView,
    hasMoreAgents: Boolean(nextAgentCursor),
    loadingAgents,
    loadingMoreAgents,
    publishedApps,
    loadAgents,
    loadMoreAgents,
    loadPublishedApps,
    resetAgentLibrary,
    invalidateAgentLibrary,
    updateAgentDraftRow
  };
}
