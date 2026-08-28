import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthSessionResponse,
  PlatformAuthUser,
  PlatformAuthUsersResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { auditSummaryMatchingCount } from "../shared/audit";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, normalizeServiceAccountsForUi, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type EmailFilter = "all" | "blocked" | "needsReview" | "ready" | "identity" | "automation";

type EmailSignalRow = {
  id: string;
  description: string;
  icon: IconName;
  intent: Intent;
  kind: "coverage" | "identity" | "approval" | "automation" | "audit" | "module";
  owner: string;
  searchText: string;
  state: "ready" | "needsReview" | "blocked";
  tags: string[];
  title: string;
  updatedAt?: string;
};

const notificationEventPattern = /approval|password|reset|login|service_account|api_key|external_user/i;

export function ControlPanelEmailSettings({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [users, setUsers] = useState<PlatformAuthUser[]>([]);
  const [userSummary, setUserSummary] = useState<PlatformAuthUsersResponse["summary"]>({ active: 0, disabled: 0, total: 0, withEmail: 0, withExternalIdentity: 0 });
  const [identitySources, setIdentitySources] = useState<PlatformAuthIdentitySource[]>([]);
  const [serviceAccounts, setServiceAccounts] = useState<PlatformAuthServiceAccount[]>([]);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [auditEvents, setAuditEvents] = useState<PlatformAuthAuditEvent[]>([]);
  const [auditSummary, setAuditSummary] = useState<PlatformAuthAuditEventsResponse["summary"]>({ total: 0, byEventType: {} });
  const [modules, setModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<EmailFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalSignalId, setCreatingApprovalSignalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadEmailSettings() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [usersResponse, identitySourcesResponse, serviceAccountsResponse, approvalsResponse, auditResponse, modulesResponse] = await Promise.all([
        apiGet<PlatformAuthUsersResponse>("/api/auth/users?limit=100"),
        apiGet<PlatformAuthIdentitySourcesResponse>("/api/auth/identity-sources"),
        apiGet<PlatformAuthServiceAccountsResponse>("/api/auth/service-accounts"),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "email-settings" }),
        apiGet<PlatformAuthAuditEventsResponse>("/api/auth/events?limit=100"),
        apiGet<ControlPanelModulesResponse>("/api/control-panel/modules")
      ]);
      setUsers(usersResponse.items);
      setUserSummary(usersResponse.summary);
      setIdentitySources(identitySourcesResponse.items);
      setServiceAccounts(normalizeServiceAccountsForUi(serviceAccountsResponse.items));
      setApprovals(approvalsResponse.items);
      setPendingApprovalCount(approvalsResponse.summary.byStatus.pending);
      setAuditEvents(auditResponse.items);
      setAuditSummary(auditResponse.summary);
      setModules(modulesResponse.modules);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.email.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadEmailSettings();
  }, [canRead]);

  const usersWithEmail = userSummary.withEmail;
  const missingEmailUsers = userSummary.total - usersWithEmail;
  const externalIdentitySources = identitySources.filter((source) => source.type !== "internal").length;
  const configuredEmailDomains = identitySources.flatMap((source) => source.emailDomains ?? []);
  const pendingApprovals = pendingApprovalCount;
  const notificationEvents = auditEvents.filter((event) => notificationEventPattern.test(event.eventType));
  const notificationEventTotal = auditSummaryMatchingCount(auditSummary, (eventType) => notificationEventPattern.test(eventType));
  const serviceAccountsWithoutOwner = serviceAccounts.filter((account) => !account.createdBy && !account.groups.length).length;

  const signalRows = useMemo(() => {
    const rows: EmailSignalRow[] = [
      userCoverageRow(userSummary, i18n),
      missingEmailRow(users, userSummary, i18n),
      ...identitySources.map((source) => identitySourceRow(source, i18n)),
      ...approvals.filter((approval) => approval.status === "pending").map((approval) => approvalNotificationRow(approval, i18n)),
      ...serviceAccounts.map((account) => serviceAccountNotificationRow(account, i18n)),
      ...notificationEvents.slice(0, 30).map((event) => auditNotificationRow(event, i18n)),
      ...modules.filter((module) => module.moduleId.includes("email") || module.moduleId.includes("approval") || module.category === "governance").map((module) => moduleNotificationRow(module, i18n))
    ];
    return rows.sort((left, right) => stateRank(left.state) - stateRank(right.state) || left.title.localeCompare(right.title));
  }, [approvals, identitySources, i18n, modules, notificationEvents, serviceAccounts, userSummary, users]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return signalRows.filter((row) => {
      if (filter === "blocked" && row.state !== "blocked") return false;
      if (filter === "needsReview" && row.state !== "needsReview") return false;
      if (filter === "ready" && row.state !== "ready") return false;
      if (filter === "identity" && row.kind !== "identity" && row.kind !== "coverage") return false;
      if (filter === "automation" && row.kind !== "automation" && row.kind !== "approval") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, signalRows]);

  const blockedCount = signalRows.filter((row) => row.state === "blocked").length;
  const reviewCount = signalRows.filter((row) => row.state === "needsReview").length;
  const readyCount = signalRows.filter((row) => row.state === "ready").length;
  const pendingApprovalsBySignalId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.emailSignalId)
    .filter((emailSignalId): emailSignalId is string => typeof emailSignalId === "string")), [approvals]);
  const filterOptions: Array<{ id: EmailFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.email.filter.all"), count: signalRows.length },
    { id: "blocked", label: i18n.t("aipControl.email.filter.blocked"), count: blockedCount },
    { id: "needsReview", label: i18n.t("aipControl.email.filter.needsReview"), count: reviewCount },
    { id: "ready", label: i18n.t("aipControl.email.filter.ready"), count: readyCount },
    { id: "identity", label: i18n.t("aipControl.email.filter.identity"), count: signalRows.filter((row) => row.kind === "identity" || row.kind === "coverage").length },
    { id: "automation", label: i18n.t("aipControl.email.filter.automation"), count: signalRows.filter((row) => row.kind === "automation" || row.kind === "approval").length }
  ];

  async function requestEmailApproval(row: EmailSignalRow) {
    if (!canRead || row.state === "ready" || row.kind === "approval" || pendingApprovalsBySignalId.has(row.id)) return;
    setCreatingApprovalSignalId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "email-settings",
        title: i18n.t("aipControl.email.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.email.approvalNotes", { state: stateLabel(row.state, i18n) })],
        payload: {
          emailSignalId: row.id,
          signalKind: row.kind,
          state: row.state,
          owner: row.owner,
          tags: row.tags,
          title: row.title
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.email.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.email.approvalRequestFailed")));
    } finally {
      setCreatingApprovalSignalId(null);
    }
  }

  function downloadEmailSettingsCsv() {
    const csv = buildEmailSettingsCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `email-settings-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.email.title")}</h1>
            <p>{i18n.t("aipControl.email.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadEmailSettings()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.email.permissionTitle")}>
            {i18n.t("aipControl.email.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.email.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.email.metrics")}>
          <div><strong>{usersWithEmail}/{userSummary.total}</strong><span>{i18n.t("aipControl.email.contactCoverage")}</span></div>
          <div><strong>{configuredEmailDomains.length}</strong><span>{i18n.t("aipControl.email.emailDomains")}</span></div>
          <div><strong>{pendingApprovals}</strong><span>{i18n.t("aipControl.email.pendingNotices")}</span></div>
          <div><strong>{notificationEventTotal}</strong><span>{i18n.t("aipControl.email.auditSignals")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.email.deliveryPosture")}</h2>
              <p>{i18n.t("aipControl.email.deliveryPostureDescription")}</p>
            </div>
            <span>{auditEvents[0]?.createdAt ? compactDateTimeLabel(auditEvents[0].createdAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-email-posture-grid">
            <EmailPostureCard icon="envelope" label={i18n.t("aipControl.email.missingEmail")} value={missingEmailUsers} intent={missingEmailUsers ? Intent.WARNING : Intent.SUCCESS} />
            <EmailPostureCard icon="id-number" label={i18n.t("aipControl.email.serviceAccountOwnerRisk")} value={serviceAccountsWithoutOwner} intent={serviceAccountsWithoutOwner ? Intent.WARNING : Intent.SUCCESS} />
            <EmailPostureCard icon="key" label={i18n.t("aipControl.email.externalIdentitySources")} value={externalIdentitySources} intent={externalIdentitySources ? Intent.PRIMARY : Intent.NONE} />
            <EmailPostureCard icon="endorsed" label={i18n.t("aipControl.email.pendingApprovals")} value={pendingApprovals} intent={pendingApprovals ? Intent.WARNING : Intent.SUCCESS} />
            <EmailPostureCard icon="history" label={i18n.t("aipControl.email.notificationEvents")} value={notificationEventTotal} intent={Intent.NONE} />
            <EmailPostureCard icon="shield" label={i18n.t("aipControl.email.readySignals")} value={readyCount} intent={reviewCount || blockedCount ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-email-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-email-search">
            <InputGroup
              id="control-panel-email-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.email.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.email.filterLabel")} labelFor="control-panel-email-filter">
            <HTMLSelect id="control-panel-email-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as EmailFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadEmailSettingsCsv}>
            {i18n.t("aipControl.email.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.email.signalQueue")}</h2>
            <span>{i18n.t("aipControl.email.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-email-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-email-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsBySignalId.has(row.id);
                const canRequestApproval = row.state !== "ready" && row.kind !== "approval";
                return (
                  <Card className="aip-control-email-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.description}</em>
                    <small>{row.owner}</small>
                  </span>
                  <Tag minimal intent={row.intent}>{stateLabel(row.state, i18n)}</Tag>
                  <div className="aip-control-email-tags">
                    {row.tags.slice(0, 5).map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
                    {row.updatedAt ? <Tag minimal intent={Intent.PRIMARY}>{compactDateTimeLabel(row.updatedAt)}</Tag> : null}
                  </div>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-email-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalSignalId === row.id}
                      onClick={() => void requestEmailApproval(row)}
                    >
                      {hasPendingApproval ? i18n.t("aipControl.email.approvalPending") : i18n.t("aipControl.email.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="envelope" title={i18n.t("aipControl.email.empty")} description={i18n.t("aipControl.email.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function userCoverageRow(summary: PlatformAuthUsersResponse["summary"], i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const state = summary.total === 0 ? "needsReview" : summary.withEmail === summary.total ? "ready" : "needsReview";
  return {
    id: "coverage-users",
    description: i18n.t("aipControl.email.userCoverageDescription", { withEmail: summary.withEmail, total: summary.total }),
    icon: "people",
    intent: state === "ready" ? Intent.SUCCESS : Intent.WARNING,
    kind: "coverage",
    owner: i18n.t("aipControl.email.directory"),
    searchText: `users email coverage ${summary.withEmail} ${summary.total}`,
    state,
    tags: [i18n.t("aipControl.email.contactCoverage")],
    title: i18n.t("aipControl.email.userCoverage")
  };
}

function missingEmailRow(users: PlatformAuthUser[], summary: PlatformAuthUsersResponse["summary"], i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const missing = users.filter((user) => !user.email);
  const missingCount = summary.total - summary.withEmail;
  return {
    id: "coverage-missing-email",
    description: missingCount ? missing.slice(0, 4).map((user) => user.displayName || user.username).join(", ") : i18n.t("aipControl.email.noMissingEmail"),
    icon: missingCount ? "warning-sign" : "tick-circle",
    intent: missingCount ? Intent.WARNING : Intent.SUCCESS,
    kind: "coverage",
    owner: i18n.t("aipControl.email.directory"),
    searchText: `missing email ${missing.map((user) => `${user.username} ${user.displayName}`).join(" ")}`,
    state: missingCount ? "needsReview" : "ready",
    tags: [i18n.t("aipControl.email.missingEmail")],
    title: i18n.t("aipControl.email.missingEmailUsers")
  };
}

function identitySourceRow(source: PlatformAuthIdentitySource, i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const domains = source.emailDomains ?? [];
  const external = source.type !== "internal";
  const state = external && !domains.length ? "needsReview" : source.status === "disabled" ? "blocked" : "ready";
  return {
    id: `identity-${source.sourceId}`,
    description: domains.length ? domains.join(", ") : i18n.t("aipControl.email.noDomains"),
    icon: external ? "key" : "person",
    intent: stateIntent(state),
    kind: "identity",
    owner: source.realmId ?? source.type,
    searchText: `${source.sourceId} ${source.name} ${source.displayName} ${source.type} ${source.status} ${domains.join(" ")}`,
    state,
    tags: [source.type, source.status, ...domains],
    title: source.displayName
  };
}

function approvalNotificationRow(approval: ControlPanelApprovalRecord, i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  return {
    id: `approval-${approval.approvalId}`,
    description: approval.summary || approval.moduleId,
    icon: "endorsed",
    intent: Intent.WARNING,
    kind: "approval",
    owner: approval.requestedBy || i18n.t("status.unknown"),
    searchText: `${approval.approvalId} ${approval.moduleId} ${approval.title} ${approval.summary ?? ""}`,
    state: "needsReview",
    tags: ["approval", approval.moduleId],
    title: i18n.t("aipControl.email.approvalNotice", { title: approval.title }),
    updatedAt: approval.updatedAt
  };
}

function serviceAccountNotificationRow(account: PlatformAuthServiceAccount, i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const activeKeys = account.apiKeySummary.active;
  const ownerSignals = [account.createdBy, ...account.groups].filter(Boolean);
  const state = account.status === "disabled" ? "blocked" : ownerSignals.length ? "ready" : "needsReview";
  return {
    id: `service-account-${account.serviceAccountId}`,
    description: i18n.t("aipControl.email.serviceAccountDescription", { keys: activeKeys }),
    icon: "id-number",
    intent: stateIntent(state),
    kind: "automation",
    owner: account.createdBy || account.groups[0] || i18n.t("aipControl.email.noOwnerSignal"),
    searchText: `${account.name} ${account.displayName} ${account.status} ${account.createdBy ?? ""} ${account.groups.join(" ")} ${account.permissions.join(" ")}`,
    state,
    tags: ["service-account", account.status, ...account.groups],
    title: account.displayName,
    updatedAt: account.updatedAt
  };
}

function auditNotificationRow(event: PlatformAuthAuditEvent, i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const state = event.eventType.includes("failed") || event.eventType.includes("deleted") || event.eventType.includes("revoked") ? "needsReview" : "ready";
  return {
    id: `audit-${event.eventId}`,
    description: event.actorUserId || event.userId || event.sessionId || i18n.t("status.unknown"),
    icon: "timeline-events",
    intent: stateIntent(state),
    kind: "audit",
    owner: event.actorUserId || i18n.t("controlPanel.audit.actor"),
    searchText: `${event.eventType} ${event.actorUserId ?? ""} ${event.userId ?? ""} ${event.sessionId ?? ""} ${JSON.stringify(event.payload)}`,
    state,
    tags: [event.eventType],
    title: event.eventType,
    updatedAt: event.createdAt
  };
}

function moduleNotificationRow(module: ControlPanelModuleDescriptor, i18n: ReturnType<typeof useI18n>): EmailSignalRow {
  const state = module.status === "disabled" ? "blocked" : module.status === "preview" ? "needsReview" : "ready";
  return {
    id: `module-${module.moduleId}`,
    description: module.description,
    icon: module.moduleId.includes("approval") ? "endorsed" : "control",
    intent: stateIntent(state),
    kind: "module",
    owner: module.category,
    searchText: `${module.moduleId} ${module.title} ${module.description} ${module.category} ${module.status}`,
    state,
    tags: [module.category, module.status, ...module.tags],
    title: module.title || i18n.t("aipControl.email.module")
  };
}

function stateRank(state: EmailSignalRow["state"]): number {
  if (state === "blocked") return 0;
  if (state === "needsReview") return 1;
  return 2;
}

function buildEmailSettingsCsv(rows: EmailSignalRow[]): string {
  const header = ["id", "title", "kind", "state", "owner", "description", "updatedAt", "tags"];
  const lines = rows.map((row) => [
    row.id,
    row.title,
    row.kind,
    row.state,
    row.owner,
    row.description,
    row.updatedAt ?? "",
    row.tags.join("; ")
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function stateIntent(state: EmailSignalRow["state"]): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "needsReview") return Intent.WARNING;
  return Intent.SUCCESS;
}

function stateLabel(state: EmailSignalRow["state"], i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.email.state.blocked");
  if (state === "needsReview") return i18n.t("aipControl.email.state.needsReview");
  return i18n.t("aipControl.email.state.ready");
}

function EmailPostureCard({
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
    <Card className={`aip-control-email-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}
