import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  DataConnectionRegistryResponse,
  PlatformAuthSessionResponse,
  SectionId
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type DataConnectionControlFilter = "all" | "blocked" | "partial" | "ready" | "writeback" | "agent" | "webhook";

type DataConnectionControlRow = {
  id: string;
  detail: string;
  icon: IconName;
  kind: "source" | "sync" | "agent" | "webhook" | "configuration" | "gap";
  skipApproval?: boolean;
  owner: string;
  searchText: string;
  status: string;
  tags: string[];
  title: string;
  updatedAt?: string;
};

function statusIntent(status: string): Intent {
  if (status === "ready" || status === "completed") return Intent.SUCCESS;
  if (status === "blocked") return Intent.DANGER;
  if (status === "partial" || status === "queued") return Intent.WARNING;
  return Intent.NONE;
}

function rowRank(row: DataConnectionControlRow): number {
  if (row.status === "blocked") return 0;
  if (row.status === "partial") return 1;
  if (row.kind === "configuration") return 2;
  return 3;
}

export function ControlPanelDataConnectionGovernance({
  authSession,
  projectId,
  onNavigate
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
  onNavigate: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [registry, setRegistry] = useState<DataConnectionRegistryResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DataConnectionControlFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadRegistry = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [registryResponse, approvalsResponse] = await Promise.all([
        loadProjectDataConnectionRegistry(projectId),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "data-connection" })
      ]);
      setRegistry(registryResponse);
      setApprovals(approvalsResponse.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.dataConnection.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [canRead, i18n, projectId]);

  useEffect(() => {
    void loadRegistry();
  }, [loadRegistry]);

  const rows = useMemo<DataConnectionControlRow[]>(() => {
    if (!registry) return [];
    const sourceRows = registry.sources.map((source): DataConnectionControlRow => ({
      detail: source.endpoint ?? source.description,
      icon: source.agentIds.length ? "console" : "database",
      id: `source-${source.id}`,
      kind: "source",
      skipApproval: source.runtime === "postgres_client",
      owner: source.owner,
      searchText: [
        source.id,
        source.name,
        source.kind,
        source.status,
        source.runtime,
        source.system,
        source.owner,
        source.endpoint,
        source.description,
        ...source.capabilities,
        ...source.syncIds,
        ...source.agentIds,
        ...source.webhookIds,
        ...source.health.diagnostics
      ].filter(Boolean).join(" "),
      status: source.status,
      tags: [source.runtime, source.system, source.authMode, ...source.capabilities.slice(0, 3)],
      title: source.name
    }));
    const syncRows = registry.syncs.map((sync): DataConnectionControlRow => ({
      detail: sync.target,
      icon: "data-lineage",
      id: `sync-${sync.id}`,
      kind: "sync",
      owner: sync.sourceId,
      searchText: [sync.id, sync.name, sync.sourceId, sync.mode, sync.status, sync.target, sync.description, sync.schedule, ...sync.tools, ...sync.blockers].join(" "),
      status: sync.status,
      tags: [sync.mode, sync.schedule, ...sync.tools.slice(0, 3)],
      title: sync.name,
      updatedAt: sync.lastRunAt
    }));
    const agentRows = registry.agents.map((agent): DataConnectionControlRow => ({
      detail: agent.host,
      icon: "console",
      id: `agent-${agent.id}`,
      kind: "agent",
      owner: agent.sourceId,
      searchText: [agent.id, agent.name, agent.sourceId, agent.runtime, agent.status, agent.host, ...agent.capabilities, ...agent.diagnostics].join(" "),
      status: agent.status,
      tags: [agent.runtime, ...agent.capabilities.slice(0, 3)],
      title: agent.name
    }));
    const webhookRows = registry.webhooks.map((webhook): DataConnectionControlRow => ({
      detail: webhook.endpointPolicy,
      icon: "exchange",
      id: `webhook-${webhook.id}`,
      kind: "webhook",
      owner: webhook.sourceId,
      searchText: [webhook.id, webhook.name, webhook.sourceId, webhook.direction, webhook.status, webhook.endpointPolicy, webhook.description, ...webhook.actionTypes, ...webhook.guardrails].join(" "),
      status: webhook.status,
      tags: [webhook.direction, ...webhook.guardrails.slice(0, 3)],
      title: webhook.name
    }));
    const configurationRows: DataConnectionControlRow[] = [
      {
        detail: registry.configuration.validation.errors.concat(registry.configuration.validation.warnings).join(" / ") || registry.configuration.mode,
        icon: "cog",
        id: "configuration",
        kind: "configuration",
        owner: registry.configuration.review?.owner ?? i18n.t("common.notAvailable"),
        searchText: [registry.configuration.mode, registry.configuration.root, ...registry.configuration.validation.errors, ...registry.configuration.validation.warnings].join(" "),
        status: registry.configuration.validation.ok ? "ready" : "blocked",
        tags: [registry.configuration.mode, registry.configuration.configured ? "configured" : "configuration_required"],
        title: i18n.t("aipControl.dataConnection.configuration")
      },
      ...registry.gaps.map((gap, index): DataConnectionControlRow => ({
        detail: gap,
        icon: "issue",
        id: `gap-${index}`,
        kind: "gap",
        owner: i18n.t("aipControl.dataConnection.governance"),
        searchText: gap,
        status: "partial",
        tags: [i18n.t("aipControl.dataConnection.gap")],
        title: gap
      }))
    ];
    return [...sourceRows, ...syncRows, ...agentRows, ...webhookRows, ...configurationRows]
      .sort((left, right) => rowRank(left) - rowRank(right) || left.title.localeCompare(right.title));
  }, [i18n, registry]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "blocked" && row.status !== "blocked") return false;
      if (filter === "partial" && row.status !== "partial") return false;
      if (filter === "ready" && row.status !== "ready") return false;
      if (filter === "writeback" && !/writeback|proposal|action|webhook/i.test(`${row.searchText} ${row.tags.join(" ")}`)) return false;
      if (filter === "agent" && row.kind !== "agent" && !row.searchText.includes("agent")) return false;
      if (filter === "webhook" && row.kind !== "webhook") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, rows]);

  const blockedCount = rows.filter((row) => row.status === "blocked").length;
  const partialCount = rows.filter((row) => row.status === "partial").length;
  const agentBackedCount = registry?.sources.filter((source) => source.agentIds.length > 0).length ?? 0;
  const writebackCount = rows.filter((row) => /writeback|proposal|action|webhook/i.test(`${row.searchText} ${row.tags.join(" ")}`)).length;
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.dataConnectionGovernanceRowId)
    .filter((dataConnectionGovernanceRowId): dataConnectionGovernanceRowId is string => typeof dataConnectionGovernanceRowId === "string")), [approvals]);

  async function requestDataConnectionApproval(row: DataConnectionControlRow) {
    if (!canRead || row.skipApproval || row.status === "ready" || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "data-connection",
        title: i18n.t("aipControl.dataConnection.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.detail,
        notes: [i18n.t("aipControl.dataConnection.approvalNotes", { status: row.status })],
        payload: {
          dataConnectionGovernanceRowId: row.id,
          rowKind: row.kind,
          owner: row.owner,
          status: row.status,
          tags: row.tags,
          title: row.title,
          updatedAt: row.updatedAt
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.dataConnection.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.dataConnection.approvalRequestFailed")));
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function exportDataConnectionCsv() {
    const blob = new Blob([buildDataConnectionRowsCsv(visibleRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-data-connection-${filter}-${dateSlug(new Date())}.csv`;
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
            <h1>{i18n.t("aipControl.dataConnection.title")}</h1>
            <p>{i18n.t("aipControl.dataConnection.subtitle")}</p>
          </div>
          <div className="aip-control-data-actions">
            <Button icon="folder-open" onClick={() => onNavigate("dataConnection")}>
              {i18n.t("aipControl.dataConnection.openFullPage")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadRegistry()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.dataConnection.permissionTitle")}>
            {i18n.t("aipControl.dataConnection.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.dataConnection.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.dataConnection.metrics")}>
          <div><strong>{registry?.summary.sources ?? 0}</strong><span>{i18n.t("aipControl.dataConnection.sources")}</span></div>
          <div><strong>{registry?.summary.syncs ?? 0}</strong><span>{i18n.t("aipControl.dataConnection.syncs")}</span></div>
          <div><strong>{agentBackedCount}</strong><span>{i18n.t("aipControl.dataConnection.agentBacked")}</span></div>
          <div><strong>{blockedCount}</strong><span>{i18n.t("aipControl.dataConnection.blocked")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.dataConnection.governance")}</h2>
              <p>{i18n.t("aipControl.dataConnection.governanceDescription")}</p>
            </div>
            <span>{registry?.generatedAt ? compactDateTimeLabel(registry.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-data-posture-grid">
            <DataConnectionPostureCard label={i18n.t("aipControl.dataConnection.configuration")} value={registry?.configuration.mode ?? i18n.t("common.notAvailable")} intent={registry?.configuration.validation.ok ? Intent.SUCCESS : Intent.WARNING} />
            <DataConnectionPostureCard label={i18n.t("aipControl.dataConnection.credentialStorage")} value={registry?.governance.credentialStorage ?? i18n.t("common.notAvailable")} />
            <DataConnectionPostureCard label={i18n.t("aipControl.dataConnection.writebackPolicy")} value={registry?.governance.writebackPolicy ?? i18n.t("common.notAvailable")} intent={writebackCount ? Intent.WARNING : Intent.NONE} />
            <DataConnectionPostureCard label={i18n.t("aipControl.dataConnection.auditSignals")} value={String(registry?.governance.audit.length ?? 0)} />
          </div>
        </section>

        <Card className="aip-control-data-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-data-connection-search">
            <InputGroup
              id="control-panel-data-connection-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.dataConnection.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.dataConnection.filter")} labelFor="control-panel-data-connection-filter">
            <HTMLSelect id="control-panel-data-connection-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as DataConnectionControlFilter)}>
              <option value="all">{i18n.t("common.all")} ({rows.length})</option>
              <option value="blocked">{i18n.t("aipControl.dataConnection.blocked")} ({blockedCount})</option>
              <option value="partial">{i18n.t("aipControl.dataConnection.partial")} ({partialCount})</option>
              <option value="ready">{i18n.t("aipControl.dataConnection.ready")} ({rows.filter((row) => row.status === "ready").length})</option>
              <option value="writeback">{i18n.t("aipControl.dataConnection.writeback")} ({writebackCount})</option>
              <option value="agent">{i18n.t("aipControl.dataConnection.agents")} ({registry?.summary.agents ?? 0})</option>
              <option value="webhook">{i18n.t("aipControl.dataConnection.webhooks")} ({registry?.summary.webhooks ?? 0})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={exportDataConnectionCsv}>
            {i18n.t("aipControl.dataConnection.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.dataConnection.queue")}</h2>
              <p>{i18n.t("aipControl.dataConnection.queueDescription")}</p>
            </div>
            <span>{i18n.t("aipControl.dataConnection.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-data-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-data-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = !row.skipApproval && row.status !== "ready";
                return (
                  <Card className="aip-control-data-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.owner}</em>
                    <small>{row.detail || i18n.t("common.notAvailable")}</small>
                  </span>
                  <span className="aip-control-data-tags">
                    <Tag minimal intent={statusIntent(row.status)}>{row.status}</Tag>
                    {row.tags.slice(0, 4).map((tag) => <Tag key={`${row.id}-${tag}`} minimal>{tag}</Tag>)}
                  </span>
                  <small>{row.updatedAt ? compactDateTimeLabel(row.updatedAt) : row.kind}</small>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-data-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestDataConnectionApproval(row)}
                    >
                      {hasPendingApproval
                        ? i18n.t("aipControl.dataConnection.approvalPending")
                        : i18n.t("aipControl.dataConnection.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="database" title={i18n.t("aipControl.dataConnection.empty")} description={i18n.t("aipControl.dataConnection.emptyDescription")} />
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

function buildDataConnectionRowsCsv(rows: DataConnectionControlRow[]): string {
  const csvRows = [
    ["id", "kind", "title", "owner", "status", "detail", "tags", "updated_at"],
    ...rows.map((row) => [
      row.id,
      row.kind,
      row.title,
      row.owner,
      row.status,
      row.detail,
      row.tags.join("; "),
      row.updatedAt ?? ""
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function DataConnectionPostureCard({
  intent = Intent.NONE,
  label,
  value
}: {
  intent?: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className="aip-control-data-posture-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {intent !== Intent.NONE ? <Tag minimal intent={intent}>{value}</Tag> : null}
    </Card>
  );
}
