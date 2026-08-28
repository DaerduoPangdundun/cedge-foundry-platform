import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelApprovalRecord,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthSessionRecord,
  PlatformAuthSessionResponse,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthUser,
  PlatformAuthUsersResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, normalizeServiceAccountsForUi, serviceAccountErrorMessage, sessionAgentLabel } from "../shared/utils";

type ActivityFilter = "all" | "users" | "sessions" | "serviceAccounts" | "approvals" | "security";

type ActivityRow = {
  id: string;
  at: string | undefined;
  icon: IconName;
  intent: Intent;
  kind: Exclude<ActivityFilter, "all">;
  meta: string;
  searchText: string;
  subtitle: string;
  title: string;
};

const securityEventMarkers = ["deleted", "revoked", "rejected", "failed", "disabled"];

export function ControlPanelUserActivityMetrics({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [users, setUsers] = useState<PlatformAuthUser[]>([]);
  const [userSummary, setUserSummary] = useState<PlatformAuthUsersResponse["summary"]>({ active: 0, disabled: 0, total: 0, withEmail: 0, withExternalIdentity: 0 });
  const [sessions, setSessions] = useState<PlatformAuthSessionRecord[]>([]);
  const [activeSessionCount, setActiveSessionCount] = useState(0);
  const [auditEvents, setAuditEvents] = useState<PlatformAuthAuditEvent[]>([]);
  const [auditEventTotal, setAuditEventTotal] = useState(0);
  const [serviceAccounts, setServiceAccounts] = useState<PlatformAuthServiceAccount[]>([]);
  const [serviceAccountSummary, setServiceAccountSummary] = useState<PlatformAuthServiceAccountsResponse["summary"] | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadActivityMetrics() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [usersResponse, sessionsResponse, eventsResponse, serviceAccountsResponse, approvalsResponse] = await Promise.all([
        apiGet<PlatformAuthUsersResponse>("/api/auth/users?limit=100"),
        apiGet<PlatformAuthAdminSessionsResponse>("/api/auth/admin/sessions?limit=100&status=all"),
        apiGet<PlatformAuthAuditEventsResponse>("/api/auth/events?limit=100"),
        apiGet<PlatformAuthServiceAccountsResponse>("/api/auth/service-accounts"),
        loadCompleteControlPanelApprovalDirectory({ status: "pending" })
      ]);
      setUsers(usersResponse.items);
      setUserSummary(usersResponse.summary);
      setSessions(sessionsResponse.items);
      setActiveSessionCount(sessionsResponse.summary.active);
      setAuditEvents(eventsResponse.items);
      setAuditEventTotal(eventsResponse.summary.total);
      setServiceAccounts(normalizeServiceAccountsForUi(serviceAccountsResponse.items));
      setServiceAccountSummary(serviceAccountsResponse.summary);
      setApprovals(approvalsResponse.items);
      setPendingApprovalCount(approvalsResponse.summary.byStatus.pending);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.activity.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadActivityMetrics();
  }, [canRead]);

  const activeUsers = userSummary.active;
  const disabledUsers = userSummary.disabled;
  const activeSessions = activeSessionCount;
  const currentSessions = sessions.filter((session) => session.current).length;
  const pendingApprovals = pendingApprovalCount;
  const activeServiceAccounts = serviceAccountSummary?.active ?? 0;
  const enabledApiKeys = serviceAccountSummary?.apiKeys.active ?? 0;
  const securityEvents = auditEvents.filter((event) => isSecurityEvent(event));
  const latestActivityAt = [
    ...users.map((user) => user.lastLoginAt ?? user.updatedAt),
    ...sessions.map((session) => session.lastSeenAt),
    ...auditEvents.map((event) => event.createdAt),
    ...serviceAccounts.map((account) => account.updatedAt),
    ...approvals.map((approval) => approval.updatedAt)
  ].filter(Boolean).sort((left, right) => Date.parse(right) - Date.parse(left))[0];

  const activityRows = useMemo(() => {
    const rows: ActivityRow[] = [
      ...sessions.map((session) => sessionActivityRow(session, i18n)),
      ...auditEvents.map((event) => auditActivityRow(event, i18n)),
      ...approvals.map((approval) => approvalActivityRow(approval, i18n)),
      ...serviceAccounts.map((account) => serviceAccountActivityRow(account, i18n)),
      ...users.map((user) => userActivityRow(user, i18n))
    ];
    return rows
      .sort((left, right) => Date.parse(right.at ?? "") - Date.parse(left.at ?? ""))
      .slice(0, 150);
  }, [auditEvents, approvals, i18n, serviceAccounts, sessions, users]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return activityRows.filter((row) => {
      if (filter !== "all" && row.kind !== filter) return false;
      if (!normalizedQuery) return true;
      return row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [activityRows, filter, query]);

  const filterOptions: Array<{ id: ActivityFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("controlPanel.activity.filter.all"), count: activityRows.length },
    { id: "users", label: i18n.t("controlPanel.activity.filter.users"), count: activityRows.filter((row) => row.kind === "users").length },
    { id: "sessions", label: i18n.t("controlPanel.activity.filter.sessions"), count: activityRows.filter((row) => row.kind === "sessions").length },
    { id: "serviceAccounts", label: i18n.t("controlPanel.activity.filter.serviceAccounts"), count: activityRows.filter((row) => row.kind === "serviceAccounts").length },
    { id: "approvals", label: i18n.t("controlPanel.activity.filter.approvals"), count: activityRows.filter((row) => row.kind === "approvals").length },
    { id: "security", label: i18n.t("controlPanel.activity.filter.security"), count: activityRows.filter((row) => row.kind === "security").length }
  ];

  function exportActivityCsv() {
    const blob = new Blob([buildActivityRowsCsv(visibleRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-user-activity-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.activity.title")}</h1>
            <p>{i18n.t("controlPanel.activity.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} onClick={() => void loadActivityMetrics()} disabled={!canRead}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.activity.permissionTitle")}>
            {i18n.t("controlPanel.activity.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.activity.errorTitle")}>{error}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.activity.metrics")}>
          <div><strong>{activeUsers}</strong><span>{i18n.t("controlPanel.activity.activeUsers")}</span></div>
          <div><strong>{activeSessions}</strong><span>{i18n.t("controlPanel.activity.activeSessions")}</span></div>
          <div><strong>{auditEventTotal}</strong><span>{i18n.t("controlPanel.activity.auditEvents")}</span></div>
          <div><strong>{pendingApprovals}</strong><span>{i18n.t("controlPanel.activity.pendingApprovals")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.activity.health")}</h2>
            <span>{latestActivityAt ? i18n.t("controlPanel.activity.latestActivity", { time: compactDateTimeLabel(latestActivityAt) }) : i18n.t("controlPanel.activity.noLatestActivity")}</span>
          </header>
          <div className="control-panel-activity-health-grid">
            <ActivityHealthCard icon="people" label={i18n.t("controlPanel.activity.disabledUsers")} value={disabledUsers} intent={disabledUsers ? Intent.WARNING : Intent.SUCCESS} />
            <ActivityHealthCard icon="id-number" label={i18n.t("controlPanel.activity.serviceAccountCoverage")} value={`${activeServiceAccounts}/${serviceAccountSummary?.total ?? 0}`} intent={activeServiceAccounts ? Intent.SUCCESS : Intent.NONE} />
            <ActivityHealthCard icon="key" label={i18n.t("controlPanel.activity.activeApiKeys")} value={enabledApiKeys} intent={enabledApiKeys ? Intent.SUCCESS : Intent.NONE} />
            <ActivityHealthCard icon="shield" label={i18n.t("controlPanel.activity.securityEvents")} value={securityEvents.length} intent={securityEvents.length ? Intent.WARNING : Intent.SUCCESS} />
            <ActivityHealthCard icon="desktop" label={i18n.t("controlPanel.activity.currentSessions")} value={currentSessions} intent={currentSessions ? Intent.PRIMARY : Intent.NONE} />
            <ActivityHealthCard icon="time" label={i18n.t("controlPanel.activity.totalSignals")} value={activityRows.length} intent={Intent.NONE} />
          </div>
        </section>

        <Card className="control-panel-activity-toolbar">
          <FormGroup label={i18n.t("controlPanel.activity.search")} labelFor="control-panel-activity-search">
            <InputGroup
              id="control-panel-activity-search"
              leftIcon="search"
              placeholder={i18n.t("controlPanel.activity.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("controlPanel.activity.filterLabel")} labelFor="control-panel-activity-filter">
            <HTMLSelect
              id="control-panel-activity-filter"
              fill
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as ActivityFilter)}
            >
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={exportActivityCsv}>
            {i18n.t("controlPanel.activity.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.activity.timeline")}</h2>
            <span>{i18n.t("controlPanel.activity.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="control-panel-activity-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="control-panel-activity-list">
              {visibleRows.map((row) => (
                <Card className="control-panel-activity-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.subtitle}</em>
                    <small>{row.meta}</small>
                  </span>
                  <Tag minimal intent={row.intent}>{compactDateTimeLabel(row.at)}</Tag>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="timeline-line-chart" title={i18n.t("controlPanel.activity.empty")} description={i18n.t("controlPanel.activity.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildActivityRowsCsv(rows: ActivityRow[]): string {
  const csvRows = [
    ["id", "kind", "title", "subtitle", "meta", "at"],
    ...rows.map((row) => [
      row.id,
      row.kind,
      row.title,
      row.subtitle,
      row.meta,
      row.at ?? ""
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function ActivityHealthCard({
  icon,
  intent,
  label,
  value
}: {
  icon: IconName;
  intent: Intent;
  label: string;
  value: number | string;
}) {
  return (
    <Card className={`control-panel-activity-health-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function isSecurityEvent(event: PlatformAuthAuditEvent): boolean {
  return securityEventMarkers.some((marker) => event.eventType.includes(marker));
}

function eventLabel(eventType: string, i18n: ReturnType<typeof useI18n>): string {
  const key = `controlPanel.audit.event.${eventType}` as Parameters<typeof i18n.t>[0];
  const translated = i18n.t(key);
  return translated === key ? eventType : translated;
}

function activityIntentFromStatus(status: string | undefined): Intent {
  if (status === "active" || status === "approved") return Intent.SUCCESS;
  if (status === "pending") return Intent.WARNING;
  if (status === "disabled" || status === "rejected") return Intent.DANGER;
  return Intent.NONE;
}

function sessionActivityRow(session: PlatformAuthSessionRecord, i18n: ReturnType<typeof useI18n>): ActivityRow {
  const userLabel = session.user?.displayName || session.user?.username || session.userId;
  const statusLabel = session.revokedAt
    ? i18n.t("controlPanel.activity.revokedSession")
    : session.active ? i18n.t("controlPanel.activity.activeSession") : i18n.t("controlPanel.activity.expiredSession");
  return {
    id: `session-${session.sessionId}`,
    at: session.lastSeenAt,
    icon: session.credentialSource === "api_key" ? "key" : "desktop",
    intent: session.revokedAt ? Intent.DANGER : session.active ? Intent.SUCCESS : Intent.NONE,
    kind: session.revokedAt ? "security" : "sessions",
    meta: `${statusLabel} / ${sessionAgentLabel(session.userAgent, i18n)}`,
    searchText: `${session.sessionId} ${session.userId} ${userLabel} ${session.ipAddress ?? ""} ${session.userAgent ?? ""} ${session.credentialSource}`,
    subtitle: session.ipAddress ? `${userLabel} / ${session.ipAddress}` : userLabel,
    title: i18n.t("controlPanel.activity.sessionSeen")
  };
}

function auditActivityRow(event: PlatformAuthAuditEvent, i18n: ReturnType<typeof useI18n>): ActivityRow {
  const security = isSecurityEvent(event);
  return {
    id: `audit-${event.eventId}`,
    at: event.createdAt,
    icon: security ? "shield" : "timeline-events",
    intent: security ? Intent.WARNING : Intent.PRIMARY,
    kind: security ? "security" : "users",
    meta: event.eventType,
    searchText: `${event.eventType} ${event.actorUserId ?? ""} ${event.userId ?? ""} ${event.sessionId ?? ""} ${JSON.stringify(event.payload)}`,
    subtitle: event.actorUserId || event.userId || i18n.t("status.unknown"),
    title: eventLabel(event.eventType, i18n)
  };
}

function approvalActivityRow(approval: ControlPanelApprovalRecord, i18n: ReturnType<typeof useI18n>): ActivityRow {
  return {
    id: `approval-${approval.approvalId}`,
    at: approval.updatedAt,
    icon: approval.status === "pending" ? "time" : approval.status === "approved" ? "tick-circle" : "disable",
    intent: activityIntentFromStatus(approval.status),
    kind: approval.status === "rejected" ? "security" : "approvals",
    meta: approval.status,
    searchText: `${approval.title} ${approval.moduleId} ${approval.status} ${approval.requestedBy ?? ""} ${approval.reviewedBy ?? ""} ${approval.summary ?? ""}`,
    subtitle: approval.summary || approval.moduleId,
    title: i18n.t("controlPanel.activity.approvalSignal", { title: approval.title })
  };
}

function serviceAccountActivityRow(account: PlatformAuthServiceAccount, i18n: ReturnType<typeof useI18n>): ActivityRow {
  return {
    id: `service-account-${account.serviceAccountId}`,
    at: account.updatedAt,
    icon: "id-number",
    intent: activityIntentFromStatus(account.status),
    kind: account.status === "disabled" ? "security" : "serviceAccounts",
    meta: i18n.t("controlPanel.activity.apiKeyCount", { count: account.apiKeySummary.total }),
    searchText: `${account.name} ${account.displayName} ${account.userId} ${account.roles.join(" ")} ${account.groups.join(" ")} ${account.permissions.join(" ")}`,
    subtitle: account.name,
    title: account.displayName
  };
}

function userActivityRow(user: PlatformAuthUser, i18n: ReturnType<typeof useI18n>): ActivityRow {
  return {
    id: `user-${user.userId}`,
    at: user.lastLoginAt ?? user.updatedAt,
    icon: user.status === "active" ? "person" : "disable",
    intent: activityIntentFromStatus(user.status),
    kind: user.status === "active" ? "users" : "security",
    meta: user.lastLoginAt ? i18n.t("controlPanel.activity.lastLogin") : i18n.t("controlPanel.activity.updatedUser"),
    searchText: `${user.username} ${user.displayName} ${user.email ?? ""} ${user.roles.join(" ")} ${user.groups.join(" ")} ${user.permissions.join(" ")}`,
    subtitle: user.email || user.username,
    title: user.displayName
  };
}
