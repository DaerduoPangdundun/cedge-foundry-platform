import { useCallback, useEffect, useRef, useState } from "react";
import type { I18nApi } from "../../i18n/core";
import { API_AUTH_REQUIRED_EVENT, apiGet, apiPost } from "../../shared/api";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import {createAuthOperationLifetime} from '../../shared/authOperationLifetime';
import { useWorkspaceEdition } from "../WorkspaceEdition";

export function useWorkspaceAuth(options: {
  i18n: I18nApi;
  onAuthRequired?: () => void;
}) {
  const [authSession, setAuthSessionInternal] = useState<PlatformAuthSessionResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const { observeAccountActivity } = useWorkspaceEdition();
  const activitySessionId = authSession?.authenticated && authSession.session?.credentialSource === "cookie"
    ? authSession.session.sessionId : undefined;
  const i18nRef = useRef(options.i18n);
  const onAuthRequiredRef = useRef(options.onAuthRequired);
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

  useEffect(() => {
    onAuthRequiredRef.current = options.onAuthRequired;
  }, [options.onAuthRequired]);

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
  }, []);

  const setAuthSession = useCallback((session: PlatformAuthSessionResponse) => {
    operationOwner.current!.accept(session, true);
    ++sessionRequestVersion.current;
    loggingOut.current = false;
    refreshingSession.current = false;
    setAuthSessionInternal(session);
    setAuthLoading(false);
    setAuthError(null);
  }, []);

  const logout = useCallback(async () => {
    operationOwner.current!.invalidate();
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
  }, [loadAuthSession]);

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
      ++sessionRequestVersion.current;
      loggingOut.current = false;
      refreshingSession.current = false;
      setAuthSessionInternal((current) =>
        current ? { ...current, authenticated: false, user: undefined, principal: undefined, session: undefined } : current
      );
      setAuthLoading(false);
      setAuthError(i18nRef.current.t("foundryAuth.error.sessionExpired"));
      onAuthRequiredRef.current?.();
    }
    window.addEventListener(API_AUTH_REQUIRED_EVENT, handleAuthRequired);
    return () => window.removeEventListener(API_AUTH_REQUIRED_EVENT, handleAuthRequired);
  }, []);

  useEffect(() => () => operationOwner.current!.invalidate(), []);

  return {
    authError,
    authLoading,
    authSession,
    authOperationLifetime: operationOwner.current.lifetime,
    loadAuthSession,
    logout,
    setAuthSession
  };
}
