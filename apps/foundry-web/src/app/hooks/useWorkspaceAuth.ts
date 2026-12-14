import { useCallback, useEffect, useRef, useState } from "react";
import type { I18nApi } from "../../i18n/core";
import { API_AUTH_REQUIRED_EVENT, apiGet, apiPost, invalidateApiSession } from "../../shared/api";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import {createAuthOperationLifetime} from '../../shared/authOperationLifetime';
import { useWorkspaceEdition } from "../../shared/WorkspaceEdition";

export function useWorkspaceAuth(options: {
  i18n: I18nApi;
}) {
  const [authSession, setAuthSessionInternal] = useState<PlatformAuthSessionResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const { observeAccountActivity } = useWorkspaceEdition();
  const activitySessionId = authSession?.authenticated && authSession.session?.credentialSource === "cookie"
    ? authSession.session.sessionId : undefined;
  const i18nRef = useRef(options.i18n);
  const workspaceOwner = useRef<string | null>(null);
  const [workspaceKey, setWorkspaceKey] = useState(0);
  const sessionRequestVersion = useRef(0);
  const refreshingSession = useRef(false);
  const loggingOut = useRef(false);
  const operationOwner = useRef<ReturnType<typeof createAuthOperationLifetime>>();
  if (!operationOwner.current) operationOwner.current = createAuthOperationLifetime();

  useEffect(() => {
    if (activitySessionId) return observeAccountActivity?.(activitySessionId);
  }, [activitySessionId, observeAccountActivity]);

  useEffect(() => {
    i18nRef.current = options.i18n;
  }, [options.i18n]);

  // A profile or grant refresh should leave the current editor mounted. A
  // different account, tenant or session must start with fresh project state.
  const updateWorkspaceOwner = useCallback((auth: PlatformAuthSessionResponse | null) => {
    const owner = auth?.authenticated ? JSON.stringify([
      auth.session?.sessionId, auth.session?.userId, auth.session?.organizationId, auth.session?.spaceId,
      auth.principal?.id, auth.user?.userId, auth.user?.organizationId
    ]) : null;
    if (workspaceOwner.current === owner) return;
    workspaceOwner.current = owner;
    invalidateApiSession();
    setWorkspaceKey(key => key + 1);
  }, []);

  const loadAuthSession = useCallback(async (options: { silent?: boolean } = {}) => {
    if (loggingOut.current) return;
    if (options.silent && refreshingSession.current) return;
    const requestVersion = ++sessionRequestVersion.current;
    refreshingSession.current = true;
    if (!options.silent) {
      setAuthLoading(true);
      setAuthError(null);
    }
    try {
      const session = await apiGet<PlatformAuthSessionResponse>("/api/auth/session");
      if (requestVersion !== sessionRequestVersion.current) return;
      operationOwner.current!.accept(session);
      updateWorkspaceOwner(session);
      setAuthSessionInternal(session);
      setAuthError(null);
    } catch (err) {
      if (requestVersion === sessionRequestVersion.current && !options.silent) {
        setAuthError(err instanceof Error ? err.message : i18nRef.current.t("foundryAuth.error.sessionLoadFailed"));
      }
    } finally {
      if (requestVersion === sessionRequestVersion.current) {
        refreshingSession.current = false;
        setAuthLoading(false);
      }
    }
  }, [updateWorkspaceOwner]);

  const setAuthSession = useCallback((session: PlatformAuthSessionResponse) => {
    operationOwner.current!.accept(session, true);
    updateWorkspaceOwner(session);
    ++sessionRequestVersion.current;
    loggingOut.current = false;
    refreshingSession.current = false;
    setAuthSessionInternal(session);
    setAuthLoading(false);
    setAuthError(null);
  }, [updateWorkspaceOwner]);

  const logout = useCallback(async () => {
    operationOwner.current!.invalidate();
    updateWorkspaceOwner(null);
    const requestVersion = ++sessionRequestVersion.current;
    loggingOut.current = true;
    refreshingSession.current = false;
    setAuthSessionInternal(null);
    setAuthLoading(false);
    try {
      await apiPost("/api/auth/logout");
    } finally {
      if (requestVersion === sessionRequestVersion.current) loggingOut.current = false;
    }
    if (requestVersion !== sessionRequestVersion.current) return;
    await loadAuthSession();
  }, [loadAuthSession, updateWorkspaceOwner]);

  useEffect(() => {
    void loadAuthSession();
  }, [loadAuthSession]);

  useEffect(() => {
    if (!authSession?.authenticated) return;
    function refreshVisibleSession() {
      if (document.visibilityState !== "hidden") void loadAuthSession({ silent: true });
    }
    window.addEventListener("focus", refreshVisibleSession);
    document.addEventListener("visibilitychange", refreshVisibleSession);
    const timer = window.setInterval(refreshVisibleSession, 30_000);
    return () => {
      window.removeEventListener("focus", refreshVisibleSession);
      document.removeEventListener("visibilitychange", refreshVisibleSession);
      window.clearInterval(timer);
    };
  }, [authSession?.authenticated, loadAuthSession]);

  useEffect(() => {
    function handleAuthRequired() {
      operationOwner.current!.invalidate();
      updateWorkspaceOwner(null);
      ++sessionRequestVersion.current;
      loggingOut.current = false;
      refreshingSession.current = false;
      setAuthSessionInternal((current) =>
        current ? { ...current, authenticated: false, user: undefined, principal: undefined, session: undefined } : current
      );
      setAuthLoading(false);
      setAuthError(i18nRef.current.t("foundryAuth.error.sessionExpired"));
    }
    window.addEventListener(API_AUTH_REQUIRED_EVENT, handleAuthRequired);
    return () => window.removeEventListener(API_AUTH_REQUIRED_EVENT, handleAuthRequired);
  }, [updateWorkspaceOwner]);

  useEffect(() => () => operationOwner.current!.invalidate(), []);

  return {
    authError,
    authLoading,
    authSession,
    authOperationLifetime: operationOwner.current.lifetime,
    workspaceKey,
    loadAuthSession,
    logout,
    setAuthSession
  };
}
