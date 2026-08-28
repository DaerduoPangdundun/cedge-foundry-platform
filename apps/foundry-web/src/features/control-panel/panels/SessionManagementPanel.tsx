import { Alert, Button, ButtonGroup, Callout, Intent, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiDelete, apiGet } from "../../../shared/api";
import type {
  PlatformAuthAdminSessionListCursor,
  PlatformAuthAdminSessionListSummary,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthSessionRecord,
  PlatformAuthSessionResponse,
  PlatformAuthSessionRevokeResponse
} from "../../../shared/types";
import {
  AUTH_SESSIONS_MANAGE_PERMISSION,
  sessionHasPlatformPermission
} from "../shared/access";
import {
  adminSessionsPath,
  loadCompleteAdminSessionDirectory
} from "../shared/authDirectories";
import {
  compactDateTimeLabel,
  serviceAccountErrorMessage,
  sessionAgentLabel
} from "../shared/utils";
import {
  buildSessionRegistryCsv,
  mergeSessionPages,
  orderedSessionRecords,
  SESSION_MANAGEMENT_PAGE_SIZE,
  type SessionManagementView
} from "./sessionManagementModel";

export function ControlPanelSessionManagement({
  authSession
}: {
  authSession: PlatformAuthSessionResponse | null;
}) {
  const i18n = useI18n();
  const canManageSessions = sessionHasPlatformPermission(authSession, AUTH_SESSIONS_MANAGE_PERMISSION);
  const [sessions, setSessions] = useState<PlatformAuthSessionRecord[]>([]);
  const [summary, setSummary] = useState<PlatformAuthAdminSessionListSummary>({ active: 0, inactive: 0, total: 0 });
  const [nextCursor, setNextCursor] = useState<PlatformAuthAdminSessionListCursor | null>(null);
  const [view, setView] = useState<SessionManagementView>("active");
  const [visibleCount, setVisibleCount] = useState(SESSION_MANAGEMENT_PAGE_SIZE);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<PlatformAuthSessionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const visibleSessions = orderedSessionRecords(sessions, view);
  const displayedSessions = visibleSessions.slice(0, visibleCount);
  const remainingCount = Math.max(0, (view === "active" ? summary.active : summary.total) - displayedSessions.length);

  async function loadSessions(
    options: { append?: boolean; cursor?: PlatformAuthAdminSessionListCursor; targetView?: SessionManagementView } = {},
    signal?: AbortSignal
  ) {
    setError(null);
    if (!canManageSessions) {
      setSessions([]);
      setLoading(false);
      return;
    }
    const append = options.append === true;
    const targetView = options.targetView ?? view;
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const response = await apiGet<PlatformAuthAdminSessionsResponse>(
        adminSessionsPath(targetView, options.cursor),
        signal ? { signal } : undefined
      );
      if (signal?.aborted) return;
      setSessions((current) => append ? mergeSessionPages(current, response.items) : response.items);
      setSummary(response.summary);
      setNextCursor(response.page.nextCursor ?? null);
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.sessions.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setVisibleCount(SESSION_MANAGEMENT_PAGE_SIZE);
    setNextCursor(null);
    void loadSessions({ targetView: view }, controller.signal);
    return () => controller.abort();
  }, [canManageSessions, view]);

  async function revokeSession() {
    if (!revokeTarget) return;
    setRevokingSessionId(revokeTarget.sessionId);
    setError(null);
    setMessage(null);
    try {
      const response = await apiDelete<PlatformAuthSessionRevokeResponse>(
        `/api/auth/admin/sessions/${encodeURIComponent(revokeTarget.sessionId)}`
      );
      setSessions((current) => current.map((item) =>
        item.sessionId === response.session.sessionId ? response.session : item
      ));
      if (revokeTarget.active) {
        setSummary((current) => ({
          ...current,
          active: Math.max(0, current.active - 1),
          inactive: current.inactive + 1
        }));
      }
      setMessage(revokeTarget.current
        ? i18n.t("controlPanel.sessions.currentRevoked")
        : i18n.t("controlPanel.sessions.revoked"));
      setRevokeTarget(null);
    } catch (revokeError) {
      setError(serviceAccountErrorMessage(revokeError, i18n.t("controlPanel.sessions.revokeFailed")));
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function exportSessions() {
    setExporting(true);
    setError(null);
    try {
      const allSessions = await loadCompleteAdminSessionDirectory();
      downloadSessionsCsv(allSessions);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.sessions.loadFailed")));
    } finally {
      setExporting(false);
    }
  }

  function downloadSessionsCsv(exportedSessions: PlatformAuthSessionRecord[]) {
    const blob = new Blob([buildSessionRegistryCsv(exportedSessions)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-sessions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function showMoreSessions() {
    if (displayedSessions.length < visibleSessions.length) {
      setVisibleCount((count) => count + SESSION_MANAGEMENT_PAGE_SIZE);
      return;
    }
    if (nextCursor) {
      void loadSessions({ append: true, cursor: nextCursor, targetView: view });
      setVisibleCount((count) => count + SESSION_MANAGEMENT_PAGE_SIZE);
    }
  }

  return (
    <>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.sessions.revoke")}
        icon="disable"
        intent={Intent.DANGER}
        isOpen={Boolean(revokeTarget)}
        loading={Boolean(revokingSessionId)}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void revokeSession()}
      >
        <p>{i18n.t("controlPanel.sessions.revokeConfirm", {
          name: revokeTarget?.user?.displayName ?? revokeTarget?.user?.username ?? revokeTarget?.userId ?? ""
        })}</p>
      </Alert>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.sessions.title")}</h1>
            <p>{i18n.t("controlPanel.sessions.subtitle")}</p>
          </div>
          <div className="control-panel-authentication-header-actions">
            <Button icon="download" disabled={!summary.total} loading={exporting} onClick={() => void exportSessions()}>
              {i18n.t("controlPanel.sessions.download")}
            </Button>
            <Button icon="refresh" loading={loading} onClick={() => void loadSessions()}>
              {i18n.t("controlPanel.sessions.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canManageSessions ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.sessions.permissionTitle")}>
            {i18n.t("controlPanel.sessions.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.sessions.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("controlPanel.sessions.messageTitle")}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.sessions.metrics")}>
          <div><strong>{summary.active}</strong><span>{i18n.t("controlPanel.sessions.active")}</span></div>
          <div><strong>{summary.inactive}</strong><span>{i18n.t("controlPanel.sessions.inactive")}</span></div>
          <div><strong>{summary.total}</strong><span>{i18n.t("controlPanel.sessions.total")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.sessions.directory")}</h2>
            <span>{loading ? i18n.t("common.loading") : i18n.t("controlPanel.sessions.directoryHint")}</span>
          </header>
          {canManageSessions ? (
            <div className="control-panel-auth-session-toolbar">
              <ButtonGroup minimal>
                <Button active={view === "active"} icon="endorsed" onClick={() => setView("active")}>
                  {i18n.t("controlPanel.sessions.viewActive")} ({summary.active})
                </Button>
                <Button active={view === "all"} icon="history" onClick={() => setView("all")}>
                  {i18n.t("controlPanel.sessions.viewAll")} ({summary.total})
                </Button>
              </ButtonGroup>
            </div>
          ) : null}
          {canManageSessions ? (
            <div className="control-panel-auth-session-list">
              {displayedSessions.length ? displayedSessions.map((session) => (
                <div className="control-panel-auth-session-row" key={session.sessionId}>
                  <span>
                    <strong>{session.user?.displayName ?? session.user?.username ?? session.userId}</strong>
                    <em>{sessionAgentLabel(session.userAgent, i18n)}</em>
                  </span>
                  <span>
                    <small>{i18n.t("controlPanel.sessions.lastSeen")}</small>
                    <strong>{compactDateTimeLabel(session.lastSeenAt)}</strong>
                  </span>
                  <span>
                    <small>{i18n.t("controlPanel.sessions.expires")}</small>
                    <strong>{compactDateTimeLabel(session.expiresAt)}</strong>
                  </span>
                  <Tag minimal intent={session.active ? "success" : "warning"}>
                    {session.current
                      ? i18n.t("controlPanel.sessions.current")
                      : session.active
                        ? i18n.t("controlPanel.sessions.activeShort")
                        : i18n.t("controlPanel.sessions.inactiveShort")}
                  </Tag>
                  <Button
                    disabled={!session.active || revokingSessionId === session.sessionId}
                    intent="danger"
                    loading={revokingSessionId === session.sessionId}
                    minimal
                    small
                    onClick={() => setRevokeTarget(session)}
                  >
                    {i18n.t("controlPanel.sessions.revoke")}
                  </Button>
                </div>
              )) : (
                <p className="control-panel-home-empty">
                  {i18n.t(view === "active" ? "controlPanel.sessions.emptyActive" : "controlPanel.sessions.emptyAll")}
                </p>
              )}
            </div>
          ) : null}
          {canManageSessions && (displayedSessions.length < visibleSessions.length || nextCursor) ? (
            <div className="control-panel-auth-session-more">
              <Button
                icon="chevron-down"
                loading={loadingMore}
                minimal
                onClick={showMoreSessions}
              >
                {i18n.t("controlPanel.sessions.showMore", {
                  count: remainingCount
                })}
              </Button>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
