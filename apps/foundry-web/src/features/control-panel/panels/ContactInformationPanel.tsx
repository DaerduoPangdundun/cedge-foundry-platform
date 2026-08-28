import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPatch } from "../../../shared/api";
import { mergeKeyedItems } from "../../../shared/mergeKeyedItems";
import { useI18n } from "../../../i18n/context";
import type {
  PlatformAuthSessionResponse,
  PlatformAuthUpdateUserRequest,
  PlatformAuthUser,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse
} from "../../../shared/types";
import { AUTH_USERS_MANAGE_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteUserDirectory, userDirectoryPath } from "../shared/authDirectories";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertPlatformUser } from "../shared/utils";

type ContactFilter = "all" | PlatformAuthUser["status"] | "missingEmail" | "external";
function contactSearchText(user: PlatformAuthUser): string {
  return [
    user.username,
    user.displayName,
    user.email,
    user.realmId,
    user.organizationId,
    user.defaultSpaceId,
    user.locale,
    ...user.roles,
    ...user.groups,
    ...user.permissions,
    ...(user.externalIdentities ?? []).map((identity) => `${identity.sourceId} ${identity.subject} ${identity.email ?? ""}`)
  ].filter(Boolean).join(" ").toLowerCase();
}

export function ControlPanelContactInformation({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, AUTH_USERS_MANAGE_PERMISSION);
  const [users, setUsers] = useState<PlatformAuthUser[]>([]);
  const [summary, setSummary] = useState<PlatformAuthUsersResponse["summary"]>({ active: 0, disabled: 0, total: 0, withEmail: 0, withExternalIdentity: 0 });
  const [nextCursor, setNextCursor] = useState<NonNullable<PlatformAuthUsersResponse["page"]["nextCursor"]> | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ContactFilter>("all");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editContact, setEditContact] = useState({
    displayName: "",
    email: "",
    locale: "",
    status: "active" as PlatformAuthUser["status"]
  });

  const selectedUser = users.find((user) => user.userId === selectedUserId) ?? users[0] ?? null;
  const filteredUsers = useMemo(() => filterContacts(users, filter, query), [filter, query, users]);
  const activeUsers = summary.active;
  const missingEmailUsers = summary.total - summary.withEmail;
  const externalUsers = summary.withExternalIdentity;

  function updateEditContact(patch: Partial<typeof editContact>) {
    setEditContact((current) => ({ ...current, ...patch }));
  }

  async function loadContacts(signal?: AbortSignal) {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<PlatformAuthUsersResponse>(
        userDirectoryPath(),
        signal ? { signal } : undefined
      );
      if (signal?.aborted) return;
      setUsers(response.items);
      setSummary(response.summary);
      setNextCursor(response.page.nextCursor ?? null);
      setSelectedUserId((current) =>
        current && response.items.some((user) => user.userId === current) ? current : response.items[0]?.userId ?? null
      );
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.contact.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadContacts(controller.signal);
    return () => controller.abort();
  }, [canManage]);

  async function loadMoreContacts() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = await apiGet<PlatformAuthUsersResponse>(userDirectoryPath(nextCursor));
      setUsers((current) => mergeKeyedItems(current, response.items, (user) => user.userId));
      setSummary(response.summary);
      setNextCursor(response.page.nextCursor ?? null);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.contact.loadFailed")));
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    if (!selectedUser) {
      setEditContact({ displayName: "", email: "", locale: "", status: "active" });
      return;
    }
    setEditContact({
      displayName: selectedUser.displayName,
      email: selectedUser.email ?? "",
      locale: selectedUser.locale ?? "",
      status: selectedUser.status
    });
  }, [selectedUser?.userId]);

  async function saveSelectedContact() {
    if (!selectedUser) return;
    const displayName = editContact.displayName.trim();
    if (!displayName) {
      setError(i18n.t("aipControl.contact.displayNameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    const body: PlatformAuthUpdateUserRequest = {
      expectedUpdatedAt: selectedUser.updatedAt,
      displayName,
      email: editContact.email.trim() || undefined,
      locale: editContact.locale.trim() || undefined,
      status: editContact.status,
      roles: selectedUser.roles,
      groups: selectedUser.groups,
      permissions: selectedUser.permissions
    };
    try {
      const response = await apiPatch<PlatformAuthUserResponse>(`/api/auth/users/${encodeURIComponent(selectedUser.userId)}`, body);
      setUsers((current) => upsertPlatformUser(current, response.user));
      setSummary((current) => ({
        ...current,
        active: Math.max(0, current.active - Number(selectedUser.status === "active") + Number(response.user.status === "active")),
        disabled: Math.max(0, current.disabled - Number(selectedUser.status === "disabled") + Number(response.user.status === "disabled")),
        withEmail: Math.max(0, current.withEmail - Number(Boolean(selectedUser.email)) + Number(Boolean(response.user.email)))
      }));
      setMessage(i18n.t("aipControl.contact.saved"));
    } catch (saveError) {
      setError(serviceAccountErrorMessage(saveError, i18n.t("aipControl.contact.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function exportContactsCsv() {
    setExporting(true);
    setError(null);
    try {
      const allUsers = await loadCompleteUserDirectory();
      const blob = new Blob([buildContactDirectoryCsv(filterContacts(allUsers, filter, query))], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `control-panel-contact-directory-${dateSlug(new Date())}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("aipControl.contact.loadFailed")));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.contact.title")}</h1>
            <p>{i18n.t("aipControl.contact.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canManage} onClick={() => void loadContacts()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.contact.permissionTitle")}>
            {i18n.t("aipControl.contact.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.contact.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("aipControl.contact.messageTitle")}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.contact.metrics")}>
          <div><strong>{summary.total}</strong><span>{i18n.t("aipControl.contact.users")}</span></div>
          <div><strong>{activeUsers}</strong><span>{i18n.t("aipControl.contact.activeUsers")}</span></div>
          <div><strong>{missingEmailUsers}</strong><span>{i18n.t("aipControl.contact.missingEmail")}</span></div>
          <div><strong>{externalUsers}</strong><span>{i18n.t("aipControl.contact.externalLinked")}</span></div>
        </section>

        <Card className="aip-control-contact-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-contact-search">
            <InputGroup
              id="control-panel-contact-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.contact.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.contact.filter")} labelFor="control-panel-contact-filter">
            <HTMLSelect id="control-panel-contact-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ContactFilter)}>
              <option value="all">{i18n.t("common.all")} ({summary.total})</option>
              <option value="active">{i18n.t("aipControl.contact.active")} ({activeUsers})</option>
              <option value="disabled">{i18n.t("aipControl.contact.disabled")} ({summary.disabled})</option>
              <option value="missingEmail">{i18n.t("aipControl.contact.missingEmail")} ({missingEmailUsers})</option>
              <option value="external">{i18n.t("aipControl.contact.externalLinked")} ({externalUsers})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!summary.total} loading={exporting} onClick={() => void exportContactsCsv()}>
            {i18n.t("aipControl.contact.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.contact.directory")}</h2>
            <span>{i18n.t("aipControl.contact.visibleCount", { count: filteredUsers.length })}</span>
          </header>
          <div className="aip-control-contact-workspace">
            <div className="aip-control-contact-list">
              {loading ? (
                <div className="aip-control-contact-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
              ) : filteredUsers.length ? filteredUsers.map((user) => (
                <Card
                  className={`aip-control-contact-row${selectedUser?.userId === user.userId ? " is-selected" : ""}`}
                  interactive
                  key={user.userId}
                  onClick={() => setSelectedUserId(user.userId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    setSelectedUserId(user.userId);
                  }}
                >
                  <span className="control-panel-task-card-icon"><Icon icon={user.email ? "envelope" : "warning-sign"} /></span>
                  <span>
                    <strong>{user.displayName}</strong>
                    <em>{user.email ?? i18n.t("aipControl.contact.noEmail")}</em>
                    <small>{user.username}</small>
                  </span>
                  <Tag minimal intent={user.status === "active" ? Intent.SUCCESS : Intent.WARNING}>
                    {user.status === "active" ? i18n.t("aipControl.contact.active") : i18n.t("aipControl.contact.disabled")}
                  </Tag>
                </Card>
              )) : (
                <NonIdealState icon="search" title={i18n.t("aipControl.contact.empty")} description={i18n.t("aipControl.contact.emptyDescription")} />
              )}
              {nextCursor ? (
                <Button fill minimal icon="chevron-down" loading={loadingMore} onClick={() => void loadMoreContacts()}>
                  {i18n.t("controlPanel.sessions.showMore", { count: Math.max(0, summary.total - users.length) })}
                </Button>
              ) : null}
            </div>

            {selectedUser ? (
              <div className="aip-control-contact-detail">
                <header>
                  <div>
                    <h3>{selectedUser.displayName}</h3>
                    <span>{selectedUser.userId}</span>
                  </div>
                  <Button intent={Intent.PRIMARY} loading={saving} onClick={() => void saveSelectedContact()}>
                    {i18n.t("common.save")}
                  </Button>
                </header>
                <dl className="aip-control-contact-detail-grid">
                  <div><dt>{i18n.t("aipControl.contact.username")}</dt><dd>{selectedUser.username}</dd></div>
                  <div><dt>{i18n.t("aipControl.contact.realm")}</dt><dd>{selectedUser.realmId ?? i18n.t("common.notAvailable")}</dd></div>
                  <div><dt>{i18n.t("aipControl.contact.organization")}</dt><dd>{selectedUser.organizationId ?? i18n.t("common.notAvailable")}</dd></div>
                  <div><dt>{i18n.t("aipControl.contact.lastLogin")}</dt><dd>{compactDateTimeLabel(selectedUser.lastLoginAt)}</dd></div>
                </dl>
                <div className="aip-control-contact-form">
                  <FormGroup label={i18n.t("aipControl.contact.displayName")} labelFor="control-panel-contact-display-name">
                    <InputGroup id="control-panel-contact-display-name" value={editContact.displayName} onChange={(event) => updateEditContact({ displayName: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.contact.email")} labelFor="control-panel-contact-email">
                    <InputGroup id="control-panel-contact-email" type="email" value={editContact.email} onChange={(event) => updateEditContact({ email: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.contact.locale")} labelFor="control-panel-contact-locale">
                    <InputGroup id="control-panel-contact-locale" placeholder="zh-CN" value={editContact.locale} onChange={(event) => updateEditContact({ locale: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.contact.status")} labelFor="control-panel-contact-status">
                    <HTMLSelect id="control-panel-contact-status" fill value={editContact.status} onChange={(event) => updateEditContact({ status: event.currentTarget.value as PlatformAuthUser["status"] })}>
                      <option value="active">{i18n.t("aipControl.contact.active")}</option>
                      <option value="disabled">{i18n.t("aipControl.contact.disabled")}</option>
                    </HTMLSelect>
                  </FormGroup>
                </div>
                <div className="aip-control-contact-tag-sections">
                  <ContactTags title={i18n.t("aipControl.contact.roles")} values={selectedUser.roles} empty={i18n.t("common.notAvailable")} />
                  <ContactTags title={i18n.t("aipControl.contact.groups")} values={selectedUser.groups} empty={i18n.t("common.notAvailable")} />
                  <ContactTags title={i18n.t("aipControl.contact.externalIdentities")} values={(selectedUser.externalIdentities ?? []).map((identity) => identity.email ?? identity.subject)} empty={i18n.t("aipControl.contact.noExternalIdentities")} />
                </div>
              </div>
            ) : (
              <NonIdealState icon="person" title={i18n.t("aipControl.contact.noSelection")} />
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function filterContacts(users: PlatformAuthUser[], filter: ContactFilter, query: string): PlatformAuthUser[] {
  const normalizedQuery = query.trim().toLowerCase();
  return users.filter((user) => {
    if (filter === "active" && user.status !== "active") return false;
    if (filter === "disabled" && user.status !== "disabled") return false;
    if (filter === "missingEmail" && user.email) return false;
    if (filter === "external" && !user.externalIdentities?.length) return false;
    return !normalizedQuery || contactSearchText(user).includes(normalizedQuery);
  });
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildContactDirectoryCsv(users: PlatformAuthUser[]): string {
  const rows = [
    ["user_id", "username", "display_name", "email", "locale", "status", "realm", "organization_id", "default_space_id", "roles", "groups", "permissions", "external_identities", "last_login_at", "updated_at"],
    ...users.map((user) => [
      user.userId,
      user.username,
      user.displayName,
      user.email ?? "",
      user.locale ?? "",
      user.status,
      user.realmId ?? "",
      user.organizationId ?? "",
      user.defaultSpaceId ?? "",
      user.roles.join("; "),
      user.groups.join("; "),
      user.permissions.join("; "),
      (user.externalIdentities ?? []).map((identity) => `${identity.sourceId}:${identity.email ?? identity.subject}`).join("; "),
      user.lastLoginAt ?? "",
      user.updatedAt ?? ""
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function ContactTags({ empty, title, values }: { empty: string; title: string; values: string[] }) {
  return (
    <section>
      <strong>{title}</strong>
      {values.length ? <div>{values.map((value) => <Tag key={value} minimal>{value}</Tag>)}</div> : <p>{empty}</p>}
    </section>
  );
}
