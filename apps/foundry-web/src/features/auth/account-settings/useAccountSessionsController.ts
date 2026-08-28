import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import { apiDelete, apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformAuthAdminSessionListCursor,
  PlatformAuthAdminSessionListSummary,
  PlatformAuthOtherSessionsRevokeResponse,
  PlatformAuthOwnSessionsResponse,
  PlatformAuthSessionRecord,
  PlatformAuthSessionResponse,
  PlatformAuthSessionRevokeResponse
} from "../../../shared/types";
import { accountErrorMessage } from "./accountSettingsModel";

export function useAccountSessionsController({
  enabled,
  i18n,
  onSessionRefresh,
  setError,
  setMessage
}: {
  enabled: boolean;
  i18n: I18nApi;
  onSessionRefresh: (session: PlatformAuthSessionResponse) => void;
  setError: Dispatch<SetStateAction<string | null>>;
  setMessage: Dispatch<SetStateAction<string | null>>;
}) {
  const [authSessions, setAuthSessions] = useState<PlatformAuthSessionRecord[]>([]);
  const [authSessionSummary, setAuthSessionSummary] = useState<PlatformAuthAdminSessionListSummary | null>(null);
  const [authSessionCursor, setAuthSessionCursor] = useState<PlatformAuthAdminSessionListCursor | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokingOtherSessions, setRevokingOtherSessions] = useState(false);
  const loadRequestId = useRef(0);
  const i18nRef = useRef(i18n);
  i18nRef.current = i18n;

  const loadAuthSessions = useCallback(async (cursor?: PlatformAuthAdminSessionListCursor) => {
    const requestId = ++loadRequestId.current;
    setLoadingSessions(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "25", status: "all" });
      if (cursor) {
        query.set("cursorIssuedAt", cursor.issuedAt);
        query.set("cursorSessionId", cursor.sessionId);
      }
      const response = await apiGet<PlatformAuthOwnSessionsResponse>(`/api/auth/me/sessions?${query}`);
      if (requestId !== loadRequestId.current) return;
      setAuthSessions((current) => cursor
        ? [...current, ...response.items.filter((item) => !current.some((existing) => existing.sessionId === item.sessionId))]
        : response.items);
      setAuthSessionSummary(response.summary);
      setAuthSessionCursor(response.page.nextCursor);
    } catch (error) {
      if (requestId === loadRequestId.current) setError(accountErrorMessage(error, i18nRef.current));
    } finally {
      if (requestId === loadRequestId.current) setLoadingSessions(false);
    }
  }, [setError]);

  useEffect(() => {
    if (!enabled) {
      loadRequestId.current += 1;
      setLoadingSessions(false);
      return;
    }
    void loadAuthSessions();
    return () => {
      loadRequestId.current += 1;
    };
  }, [enabled, loadAuthSessions]);

  async function revokeAuthSession(target: PlatformAuthSessionRecord) {
    setRevokingSessionId(target.sessionId);
    beginOperation();
    try {
      const response = await apiDelete<PlatformAuthSessionRevokeResponse>(
        `/api/auth/me/sessions/${encodeURIComponent(target.sessionId)}`
      );
      setAuthSessions((current) => current.map((item) =>
        item.sessionId === response.session.sessionId ? response.session : item
      ));
      if (target.active && !response.session.active) {
        setAuthSessionSummary((current) => current ? {
          ...current,
          active: Math.max(0, current.active - 1),
          inactive: current.inactive + 1
        } : current);
      }
      setMessage(target.current
        ? i18n.t("account.message.currentSessionRevoked")
        : i18n.t("account.message.sessionRevoked"));
      if (target.current) {
        onSessionRefresh(await apiGet<PlatformAuthSessionResponse>("/api/auth/session"));
      }
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function revokeOtherAuthSessions() {
    setRevokingOtherSessions(true);
    beginOperation();
    try {
      const response = await apiPost<PlatformAuthOtherSessionsRevokeResponse>(
        "/api/auth/me/sessions/revoke-others"
      );
      setMessage(i18n.t("account.message.otherSessionsRevoked", { count: response.revokedSessions }));
      await loadAuthSessions();
    } catch (error) {
      setError(accountErrorMessage(error, i18n));
    } finally {
      setRevokingOtherSessions(false);
    }
  }

  function beginOperation() {
    setMessage(null);
    setError(null);
  }

  return {
    authSessions,
    authSessionCursor,
    authSessionSummary,
    loadAuthSessions,
    loadingSessions,
    revokingOtherSessions,
    revokingSessionId,
    revokeAuthSession,
    revokeOtherAuthSessions
  };
}

export type AccountSessionsController = ReturnType<typeof useAccountSessionsController>;
