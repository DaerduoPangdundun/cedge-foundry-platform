import { useCallback, useEffect, useRef, useState } from "react";
import type { I18nApi } from "../../i18n/core";
import { API_AUTH_REQUIRED_EVENT, apiGet, apiPost } from "../../shared/api";
import type { PlatformAuthSessionResponse } from "../../shared/types";

export function useWorkspaceAuth(options: {
  i18n: I18nApi;
  onAuthRequired?: () => void;
}) {
  const [authSession, setAuthSessionInternal] = useState<PlatformAuthSessionResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const i18nRef = useRef(options.i18n);
  const onAuthRequiredRef = useRef(options.onAuthRequired);

  useEffect(() => {
    i18nRef.current = options.i18n;
  }, [options.i18n]);

  useEffect(() => {
    onAuthRequiredRef.current = options.onAuthRequired;
  }, [options.onAuthRequired]);

  const loadAuthSession = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      setAuthSessionInternal(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : i18nRef.current.t("foundryAuth.error.sessionLoadFailed"));
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const setAuthSession = useCallback((session: PlatformAuthSessionResponse) => {
    setAuthSessionInternal(session);
    setAuthError(null);
  }, []);

  const logout = useCallback(async () => {
    await apiPost("/api/auth/logout");
    setAuthSessionInternal(null);
    await loadAuthSession();
  }, [loadAuthSession]);

  useEffect(() => {
    void loadAuthSession();
  }, [loadAuthSession]);

  useEffect(() => {
    function handleAuthRequired() {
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

  return {
    authError,
    authLoading,
    authSession,
    loadAuthSession,
    logout,
    setAuthSession
  };
}
