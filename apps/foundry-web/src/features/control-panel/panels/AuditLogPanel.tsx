import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { mergeKeyedItems } from "../../../shared/mergeKeyedItems";
import { useI18n } from "../../../i18n/context";
import type {
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { AUTH_AUDIT_READ_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import {
  auditEventDirectoryPath,
  loadCompleteAuditEventDirectory
} from "../shared/authDirectories";
import {
  auditEventTypeMatchesFilter,
  auditSummaryCount,
  type AuditEventFilter
} from "../shared/audit";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

export { auditEventTypeMatchesFilter, auditSummaryCount } from "../shared/audit";
export type { AuditEventFilter } from "../shared/audit";

export function ControlPanelAuditLog({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, AUTH_AUDIT_READ_PERMISSION);
  const [events, setEvents] = useState<PlatformAuthAuditEvent[]>([]);
  const [summary, setSummary] = useState<PlatformAuthAuditEventsResponse["summary"]>({ total: 0, byEventType: {} });
  const [page, setPage] = useState<PlatformAuthAuditEventsResponse["page"] | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [filter, setFilter] = useState<AuditEventFilter>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState("50");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return events.filter((event) => {
      if (!auditEventTypeMatchesFilter(event.eventType, filter)) return false;
      if (!normalizedQuery) return true;
      return auditEventSearchText(event).includes(normalizedQuery);
    });
  }, [events, filter, query]);

  const selectedEvent = filteredEvents.find((event) => event.eventId === selectedEventId)
    ?? filteredEvents[0]
    ?? null;
  const serviceAccountEvents = auditSummaryCount(summary, "serviceAccount");
  const authEvents = auditSummaryCount(summary, "auth");
  const userEvents = auditSummaryCount(summary, "user");
  const sessionEvents = auditSummaryCount(summary, "session");

  async function loadAuditEvents(append = false, signal?: AbortSignal) {
    if (!canRead) return;
    append ? setLoadingMore(true) : setLoading(true);
    setError(null);
    try {
      const cursor = append ? page?.nextCursor : undefined;
      const response = await apiGet<PlatformAuthAuditEventsResponse>(
        auditEventDirectoryPath(cursor, Number(limit)),
        signal ? { signal } : undefined
      );
      if (signal?.aborted) return;
      setEvents((current) => append
        ? mergeKeyedItems(current, response.items, (event) => event.eventId)
        : response.items
      );
      setSummary(response.summary);
      setPage(response.page);
      setSelectedEventId((current) => {
        if (append) return current ?? response.items[0]?.eventId ?? null;
        return current && response.items.some((event) => event.eventId === current)
          ? current
          : response.items[0]?.eventId ?? null;
      });
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.audit.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      append ? setLoadingMore(false) : setLoading(false);
    }
  }

  async function exportAuditCsv() {
    setExporting(true);
    setError(null);
    try {
      const allEvents = await loadCompleteAuditEventDirectory();
      const normalizedQuery = query.trim().toLowerCase();
      const exportEvents = allEvents.filter((event) =>
        auditEventTypeMatchesFilter(event.eventType, filter)
        && (!normalizedQuery || auditEventSearchText(event).includes(normalizedQuery))
      );
      const blob = new Blob([buildAuditEventsCsv(exportEvents)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `control-panel-audit-log-${dateSlug(new Date())}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.audit.loadFailed")));
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadAuditEvents(false, controller.signal);
    return () => controller.abort();
  }, [canRead]);

  function eventLabel(eventType: string): string {
    const key = `controlPanel.audit.event.${eventType}` as Parameters<typeof i18n.t>[0];
    const translated = i18n.t(key);
    return translated === key ? eventType : translated;
  }

  function eventIntent(eventType: string): Intent {
    if (eventType.includes("deleted") || eventType.includes("revoked") || eventType.includes("rejected")) return Intent.DANGER;
    if (eventType.includes("created") || eventType.includes("approved") || eventType.includes("login")) return Intent.SUCCESS;
    if (eventType.includes("updated") || eventType.includes("changed")) return Intent.PRIMARY;
    return Intent.NONE;
  }

  const filterOptions: Array<{ id: AuditEventFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("controlPanel.audit.filter.all"), count: summary.total },
    { id: "serviceAccount", label: i18n.t("controlPanel.audit.filter.serviceAccounts"), count: serviceAccountEvents },
    { id: "auth", label: i18n.t("controlPanel.audit.filter.auth"), count: authEvents },
    { id: "user", label: i18n.t("controlPanel.audit.filter.users"), count: userEvents },
    { id: "session", label: i18n.t("controlPanel.audit.filter.sessions"), count: sessionEvents }
  ];

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.audit.title")}</h1>
            <p>{i18n.t("controlPanel.audit.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} onClick={() => void loadAuditEvents(false)} disabled={!canRead}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.audit.permissionTitle")}>
            {i18n.t("controlPanel.audit.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.audit.errorTitle")}>{error}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.audit.metrics")}>
          <div><strong>{summary.total}</strong><span>{i18n.t("controlPanel.audit.total")}</span></div>
          <div><strong>{serviceAccountEvents}</strong><span>{i18n.t("controlPanel.audit.serviceAccounts")}</span></div>
          <div><strong>{authEvents}</strong><span>{i18n.t("controlPanel.audit.authentication")}</span></div>
          <div><strong>{userEvents + sessionEvents}</strong><span>{i18n.t("controlPanel.audit.identity")}</span></div>
        </section>

        <Card className="control-panel-audit-toolbar">
          <FormGroup label={i18n.t("controlPanel.audit.search")} labelFor="control-panel-audit-search">
            <InputGroup
              id="control-panel-audit-search"
              leftIcon="search"
              placeholder={i18n.t("controlPanel.audit.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("controlPanel.audit.filterLabel")} labelFor="control-panel-audit-filter">
            <HTMLSelect
              id="control-panel-audit-filter"
              fill
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as AuditEventFilter)}
            >
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("controlPanel.audit.limit")} labelFor="control-panel-audit-limit">
            <HTMLSelect
              id="control-panel-audit-limit"
              fill
              value={limit}
              onChange={(event) => setLimit(event.currentTarget.value)}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="200">200</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!summary.total} loading={exporting} onClick={() => void exportAuditCsv()}>
            {i18n.t("controlPanel.audit.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.audit.events")}</h2>
            <span>{i18n.t("controlPanel.audit.visibleCount", { count: filteredEvents.length })}</span>
          </header>
          <div className="control-panel-audit-workspace">
            <div className="control-panel-audit-list">
              {loading ? (
                <div className="control-panel-audit-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
              ) : filteredEvents.length ? filteredEvents.map((event) => (
                <Card
                  className={`control-panel-audit-row${selectedEvent?.eventId === event.eventId ? " is-selected" : ""}`}
                  interactive
                  key={event.eventId}
                  onClick={() => setSelectedEventId(event.eventId)}
                >
                  <span className="control-panel-task-card-icon"><Icon icon="timeline-events" /></span>
                  <span>
                    <strong>{eventLabel(event.eventType)}</strong>
                    <em>{event.actorUserId || event.userId || i18n.t("common.notAvailable")}</em>
                    <small>{compactDateTimeLabel(event.createdAt)}</small>
                  </span>
                  <Tag minimal intent={eventIntent(event.eventType)}>{event.eventType}</Tag>
                </Card>
              )) : (
                <NonIdealState icon="timeline-line-chart" title={i18n.t("controlPanel.audit.empty")} description={i18n.t("controlPanel.audit.emptyDescription")} />
              )}
              {page?.nextCursor !== null ? (
                <Button
                  className="control-panel-service-load-more"
                  icon="more"
                  loading={loadingMore}
                  onClick={() => void loadAuditEvents(true)}
                >
                  {i18n.t("controlPanel.audit.loadMore")}
                </Button>
              ) : null}
            </div>

            <div className="control-panel-audit-detail">
              {selectedEvent ? (
                <>
                  <header>
                    <div>
                      <h3>{eventLabel(selectedEvent.eventType)}</h3>
                      <span>{compactDateTimeLabel(selectedEvent.createdAt)}</span>
                    </div>
                    <Tag intent={eventIntent(selectedEvent.eventType)}>{selectedEvent.eventType}</Tag>
                  </header>
                  <dl className="control-panel-audit-detail-grid">
                    <div><dt>{i18n.t("controlPanel.audit.eventId")}</dt><dd>{selectedEvent.eventId}</dd></div>
                    <div><dt>{i18n.t("controlPanel.audit.actor")}</dt><dd>{selectedEvent.actorUserId || i18n.t("common.notAvailable")}</dd></div>
                    <div><dt>{i18n.t("controlPanel.audit.user")}</dt><dd>{selectedEvent.userId || i18n.t("common.notAvailable")}</dd></div>
                    <div><dt>{i18n.t("controlPanel.audit.session")}</dt><dd>{selectedEvent.sessionId || i18n.t("common.notAvailable")}</dd></div>
                    <div><dt>{i18n.t("controlPanel.audit.organization")}</dt><dd>{selectedEvent.organizationId || i18n.t("common.notAvailable")}</dd></div>
                    <div><dt>{i18n.t("controlPanel.audit.space")}</dt><dd>{selectedEvent.spaceId || i18n.t("common.notAvailable")}</dd></div>
                  </dl>
                  <section className="control-panel-audit-payload">
                    <h3>{i18n.t("controlPanel.audit.payload")}</h3>
                    <pre>{JSON.stringify(selectedEvent.payload, null, 2)}</pre>
                  </section>
                </>
              ) : (
                <NonIdealState icon="selection" title={i18n.t("controlPanel.audit.noSelection")} />
              )}
            </div>
          </div>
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

export function buildAuditEventsCsv(events: PlatformAuthAuditEvent[]): string {
  const rows = [
    ["event_id", "event_type", "created_at", "actor_user_id", "user_id", "session_id", "organization_id", "space_id", "payload"],
    ...events.map((event) => [
      event.eventId,
      event.eventType,
      event.createdAt,
      event.actorUserId ?? "",
      event.userId ?? "",
      event.sessionId ?? "",
      event.organizationId ?? "",
      event.spaceId ?? "",
      event.payload ?? {}
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}


function auditEventSearchText(event: PlatformAuthAuditEvent): string {
  return [
    event.eventType,
    event.userId,
    event.actorUserId,
    event.sessionId,
    event.organizationId,
    event.spaceId,
    JSON.stringify(event.payload)
  ].filter(Boolean).join(" ").toLowerCase();
}
