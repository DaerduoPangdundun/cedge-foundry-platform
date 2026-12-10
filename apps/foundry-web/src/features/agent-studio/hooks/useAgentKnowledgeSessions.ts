import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionIngestJobSummary,
  PlatformAgentSessionProjectFileSelection,
  PlatformAgentSessionRecord
} from "#shared/agents";
import { runtimeAgentBindingFromDraft } from "../model/resourceBinding";
import {
  closeAgentKnowledgeSession,
  closeAgentKnowledgeSessionKeepalive,
  createAgentKnowledgeSession,
  importAgentKnowledgeProjectFiles,
  uploadAgentKnowledgeFiles,
  type AgentKnowledgeSessionScope
} from "../editor/AgentKnowledgeUploadClient";

export interface AgentKnowledgeSessionState {
  conversationId: string;
  scope: AgentKnowledgeSessionScope;
  session: PlatformAgentSessionRecord;
  files: PlatformAgentSessionFileRecord[];
  job: PlatformAgentSessionIngestJobSummary | null;
}

export function useAgentKnowledgeSessions({
  activeAgent,
  activeConversationId
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  activeConversationId: string;
}) {
  const [sessions, setSessions] = useState<Record<string, AgentKnowledgeSessionState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionsRef = useRef(sessions);
  const scopeKeyRef = useRef<string | null>(null);
  const createRequestsRef = useRef(new Map<string, Promise<AgentKnowledgeSessionState>>());

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  const scope = useMemo((): AgentKnowledgeSessionScope | null => {
    const binding = runtimeAgentBindingFromDraft(activeAgent);
    if (!activeAgent || !binding) return null;
    return {
      agentId: activeAgent.agentId,
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: "runtime-agent"
    };
  }, [activeAgent]);

  const active = sessions[activeConversationId] ?? null;
  const scopeKey = scope ? `${scope.agentId}\0${scope.projectId}\0${scope.resourceId}` : null;

  useEffect(() => {
    if (scopeKeyRef.current === null) {
      scopeKeyRef.current = scopeKey;
      return;
    }
    if (scopeKeyRef.current === scopeKey) return;
    for (const current of Object.values(sessionsRef.current)) {
      if (current.session.status === "active") {
        closeAgentKnowledgeSessionKeepalive(current.scope, current.session.sessionId);
      }
    }
    sessionsRef.current = {};
    setSessions({});
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  const ensureSession = useCallback(async (): Promise<AgentKnowledgeSessionState> => {
    if (!scope) throw new Error("Save the agent in a project before adding temporary knowledge.");
    const existing = sessionsRef.current[activeConversationId];
    if (existing?.session.status === "active") return existing;
    const requestKey = `${scope.agentId}\0${activeConversationId}`;
    const pending = createRequestsRef.current.get(requestKey);
    if (pending) return pending;
    const request = createAgentKnowledgeSession(scope, activeConversationId).then((response) => {
      const created: AgentKnowledgeSessionState = {
        conversationId: activeConversationId,
        scope,
        session: response.session,
        files: [],
        job: null
      };
      setSessions((current) => ({ ...current, [activeConversationId]: created }));
      return created;
    }).finally(() => {
      createRequestsRef.current.delete(requestKey);
    });
    createRequestsRef.current.set(requestKey, request);
    return request;
  }, [activeConversationId, scope]);

  const updateFromFilesResponse = useCallback((
    current: AgentKnowledgeSessionState,
    response: Awaited<ReturnType<typeof uploadAgentKnowledgeFiles>>
  ): AgentKnowledgeSessionState => {
    const next = {
      ...current,
      session: response.session,
      files: response.files.filter((file) => file.status !== "deleted"),
      job: response.job ?? null
    };
    setSessions((all) => ({ ...all, [current.conversationId]: next }));
    return next;
  }, []);

  const uploadFiles = useCallback(async (files: File[]): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const current = await ensureSession();
      updateFromFilesResponse(current, await uploadAgentKnowledgeFiles(current.scope, current.session.sessionId, files));
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : String(uploadError));
      throw uploadError;
    } finally {
      setBusy(false);
    }
  }, [ensureSession, updateFromFilesResponse]);

  const importProjectFiles = useCallback(async (files: PlatformAgentSessionProjectFileSelection[]): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const current = await ensureSession();
      updateFromFilesResponse(
        current,
        await importAgentKnowledgeProjectFiles(current.scope, current.session.sessionId, files)
      );
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : String(importError));
      throw importError;
    } finally {
      setBusy(false);
    }
  }, [ensureSession, updateFromFilesResponse]);

  const closeConversationSession = useCallback(async (conversationId: string): Promise<void> => {
    const current = sessionsRef.current[conversationId];
    if (!current) return;
    try {
      await closeAgentKnowledgeSession(current.scope, current.session.sessionId);
      setSessions((all) => {
        const next = { ...all };
        delete next[conversationId];
        return next;
      });
    } catch (closeError) {
      setError(closeError instanceof Error ? closeError.message : String(closeError));
      throw closeError;
    }
  }, []);

  const clearActive = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await closeConversationSession(activeConversationId);
    } finally {
      setBusy(false);
    }
  }, [activeConversationId, closeConversationSession]);

  const closeAllSessions = useCallback(async (): Promise<void> => {
    const currentSessions = Object.values(sessionsRef.current);
    sessionsRef.current = {};
    setSessions({});
    await Promise.allSettled(currentSessions.map((current) =>
      current.session.status === "active"
        ? closeAgentKnowledgeSession(current.scope, current.session.sessionId)
        : Promise.resolve()
    ));
  }, []);

  useEffect(() => {
    const closeAll = () => {
      for (const current of Object.values(sessionsRef.current)) {
        if (current.session.status === "active") {
          closeAgentKnowledgeSessionKeepalive(current.scope, current.session.sessionId);
        }
      }
    };
    window.addEventListener("pagehide", closeAll);
    return () => window.removeEventListener("pagehide", closeAll);
  }, []);

  return {
    active,
    activeSessionId: active?.session.sessionId ?? null,
    busy,
    error,
    uploadFiles,
    importProjectFiles,
    clearActive,
    closeAllSessions,
    closeConversationSession
  };
}
