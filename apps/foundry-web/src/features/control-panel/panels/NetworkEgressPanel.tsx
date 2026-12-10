import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  DataConnectionConnectorAgentsResponse,
  DataConnectionRegistryResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type NetworkEgressFilter = "all" | "needsPolicy" | "agent" | "ready" | "blocked";
type NetworkSource = DataConnectionRegistryResponse["sources"][number];
type NetworkSourceType = NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number];
type NetworkEgressRow = {
  needsPolicy: boolean;
  source: NetworkSource;
  sourceType?: NetworkSourceType;
};

function sourceNeedsNetworkPolicy(source: NetworkSource, sourceType: NetworkSourceType | undefined): boolean {
  const requirements = sourceType?.setupRequirements ?? [];
  return source.agentIds.length > 0
    || source.runtime === "external_http"
    || source.runtime === "postgres_client"
    || source.runtime === "redis_client"
    || source.runtime === "s3_client"
    || requirements.some((requirement) => /egress|network|agent|allowlist/i.test(requirement));
}

function sourceTypeFor(source: NetworkSource, sourceTypes: NetworkSourceType[]): NetworkSourceType | undefined {
  return sourceTypes.find((type) =>
    type.id === source.kind
    || type.id === source.id
    || source.id.includes(type.id)
    || type.name.toLowerCase() === source.system.toLowerCase()
  );
}

function sourceSearchText(source: NetworkSource, sourceType: NetworkSourceType | undefined): string {
  return [
    source.id,
    source.name,
    source.kind,
    source.runtime,
    source.system,
    source.owner,
    source.endpoint,
    source.status,
    sourceType?.name,
    sourceType?.family,
    ...(sourceType?.setupRequirements ?? []),
    ...source.agentIds,
    ...source.syncIds,
    ...source.webhookIds,
    ...source.health.diagnostics
  ].filter(Boolean).join(" ").toLowerCase();
}

function statusIntent(status: NetworkSource["status"]): Intent {
  if (status === "ready") return Intent.SUCCESS;
  if (status === "blocked") return Intent.DANGER;
  return Intent.WARNING;
}

export function ControlPanelNetworkEgress({
  authSession,
  projectId,
  onOpenDataConnection
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
  onOpenDataConnection: () => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [registry, setRegistry] = useState<DataConnectionRegistryResponse | null>(null);
  const [connectorAgents, setConnectorAgents] = useState<DataConnectionConnectorAgentsResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<NetworkEgressFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalSourceId, setCreatingApprovalSourceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const sourceTypes = registry?.sourceTypes ?? [];
  const sourceRows = useMemo(() => (registry?.sources ?? []).map((source) => {
    const sourceType = sourceTypeFor(source, sourceTypes);
    return {
      needsPolicy: sourceNeedsNetworkPolicy(source, sourceType),
      source,
      sourceType
    };
  }), [registry?.sources, sourceTypes]);
  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return sourceRows.filter((row) => {
      if (filter === "needsPolicy" && !row.needsPolicy) return false;
      if (filter === "agent" && !row.source.agentIds.length) return false;
      if (filter === "ready" && row.source.status !== "ready") return false;
      if (filter === "blocked" && row.source.status !== "blocked") return false;
      return !normalizedQuery || sourceSearchText(row.source, row.sourceType).includes(normalizedQuery);
    });
  }, [filter, query, sourceRows]);
  const needsPolicyCount = sourceRows.filter((row) => row.needsPolicy).length;
  const agentBackedCount = connectorAgents?.items.length ?? 0;
  const blockedCount = sourceRows.filter((row) => row.source.status === "blocked").length
    + (connectorAgents?.items.filter((agent) =>
      agent.status === "blocked" || agent.dispatchEgress?.decision === "blocked"
    ).length ?? 0);
  const pendingApprovalsBySourceId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.networkSourceId)
    .filter((networkSourceId): networkSourceId is string => typeof networkSourceId === "string")), [approvals]);

  async function loadNetworkEgress() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [registryResponse, agentsResponse, approvalsResponse] = await Promise.all([
        loadProjectDataConnectionRegistry(projectId),
        apiGet<DataConnectionConnectorAgentsResponse>(connectorAgentsPath(projectId)),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "network-egress" })
      ]);
      setRegistry(registryResponse);
      setConnectorAgents(agentsResponse);
      setApprovals(approvalsResponse.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.networkEgress.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  async function requestEgressApproval(row: NetworkEgressRow) {
    if (!canRead || row.source.runtime === "postgres_client" || pendingApprovalsBySourceId.has(row.source.id)) return;
    setCreatingApprovalSourceId(row.source.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "network-egress",
        title: i18n.t("aipControl.networkEgress.approvalTitle", { name: row.source.name }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.source.endpoint ?? row.source.description,
        notes: [i18n.t("aipControl.networkEgress.approvalNotes")],
        payload: {
          networkSourceId: row.source.id,
          sourceName: row.source.name,
          sourceKind: row.source.kind,
          runtime: row.source.runtime,
          status: row.source.status,
          endpoint: row.source.endpoint,
          needsPolicy: row.needsPolicy,
          agentIds: row.source.agentIds,
          webhookIds: row.source.webhookIds,
          setupRequirements: row.sourceType?.setupRequirements ?? []
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.networkEgress.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.networkEgress.approvalRequestFailed")));
    } finally {
      setCreatingApprovalSourceId(null);
    }
  }

  function downloadNetworkEgressCsv() {
    const csv = buildNetworkEgressCsv(filteredRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `network-egress-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    void loadNetworkEgress();
  }, [canRead, projectId]);

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.networkEgress.title")}</h1>
            <p>{i18n.t("aipControl.networkEgress.subtitle")}</p>
          </div>
          <div className="aip-control-network-actions">
            <Button icon="folder-open" onClick={onOpenDataConnection}>
              {i18n.t("aipControl.networkEgress.openDataConnection")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadNetworkEgress()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.networkEgress.permissionTitle")}>
            {i18n.t("aipControl.networkEgress.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.networkEgress.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.networkEgress.metrics")}>
          <div><strong>{registry?.sources.length ?? 0}</strong><span>{i18n.t("aipControl.networkEgress.sources")}</span></div>
          <div><strong>{needsPolicyCount}</strong><span>{i18n.t("aipControl.networkEgress.needsPolicy")}</span></div>
          <div><strong>{agentBackedCount}</strong><span>{i18n.t("aipControl.networkEgress.agentBacked")}</span></div>
          <div><strong>{blockedCount}</strong><span>{i18n.t("aipControl.networkEgress.blocked")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.networkEgress.governance")}</h2>
              <p>{i18n.t("aipControl.networkEgress.governanceDescription")}</p>
            </div>
            <span>{registry?.generatedAt ? compactDateTimeLabel(registry.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-network-governance-grid">
            <NetworkGovernanceCard label={i18n.t("aipControl.networkEgress.configuration")} value={registry?.configuration.mode ?? i18n.t("common.notAvailable")} />
            <NetworkGovernanceCard label={i18n.t("aipControl.networkEgress.credentialStorage")} value={registry?.governance.credentialStorage ?? i18n.t("common.notAvailable")} />
            <NetworkGovernanceCard label={i18n.t("aipControl.networkEgress.writebackPolicy")} value={registry?.governance.writebackPolicy ?? i18n.t("common.notAvailable")} />
            <NetworkGovernanceCard label={i18n.t("aipControl.networkEgress.validation")} value={registry?.configuration.validation.ok ? i18n.t("common.yes") : i18n.t("common.no")} intent={registry?.configuration.validation.ok ? Intent.SUCCESS : Intent.WARNING} />
          </div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.networkEgress.registeredAgents")}</h2>
              <p>{i18n.t("aipControl.networkEgress.registeredAgentsDescription")}</p>
            </div>
            <span>{i18n.t("aipControl.networkEgress.visibleCount", { count: connectorAgents?.items.length ?? 0 })}</span>
          </header>
          {connectorAgents?.items.length ? (
            <div className="aip-control-network-source-grid">
              {connectorAgents.items.map((agent) => (
                <Card className="aip-control-network-source-card" key={agent.agentId}>
                  <header>
                    <span className="control-panel-task-card-icon"><Icon icon="console" /></span>
                    <div>
                      <h3>{agent.displayName}</h3>
                      <p>{agent.endpoint ?? agent.tunnelId ?? i18n.t("common.notAvailable")}</p>
                    </div>
                    <Tag minimal intent={statusIntent(agent.status)}>{agent.status}</Tag>
                  </header>
                  <div className="aip-control-network-source-meta">
                    <span>{i18n.t("aipControl.networkEgress.topology")}: <strong>{agent.topologyMode}</strong></span>
                    <span>{i18n.t("aipControl.networkEgress.directEgress")}: <strong>{agent.dispatchEgress?.decision ?? i18n.t("common.notAvailable")}</strong></span>
                    <span>{i18n.t("aipControl.networkEgress.leaseExpires")}: <strong>{agent.lease?.expiresAt ? compactDateTimeLabel(agent.lease.expiresAt) : i18n.t("common.notAvailable")}</strong></span>
                  </div>
                  <div className="aip-control-network-source-tags">
                    {agent.connectorIds.map((connectorId) => <Tag key={connectorId} minimal intent={Intent.PRIMARY}>{connectorId}</Tag>)}
                    {agent.dispatchEgress?.rule ? <Tag minimal intent={agent.dispatchEgress.decision === "allowed" ? Intent.SUCCESS : agent.dispatchEgress.decision === "blocked" ? Intent.DANGER : Intent.NONE}>{agent.dispatchEgress.rule}</Tag> : null}
                  </div>
                  {agent.diagnostics.length || agent.dispatchEgress?.diagnostics.length ? (
                    <Callout intent={Intent.WARNING}>
                      {[...agent.diagnostics, ...(agent.dispatchEgress?.diagnostics ?? [])].map((diagnostic) => diagnostic.message).join("; ")}
                    </Callout>
                  ) : null}
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="console" title={i18n.t("aipControl.networkEgress.noRegisteredAgents")} description={i18n.t("aipControl.networkEgress.noRegisteredAgentsDescription")} />
          )}
        </section>

        <Card className="aip-control-network-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-network-search">
            <InputGroup
              id="control-panel-network-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.networkEgress.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.networkEgress.filter")} labelFor="control-panel-network-filter">
            <HTMLSelect id="control-panel-network-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as NetworkEgressFilter)}>
              <option value="all">{i18n.t("common.all")} ({sourceRows.length})</option>
              <option value="needsPolicy">{i18n.t("aipControl.networkEgress.needsPolicy")} ({needsPolicyCount})</option>
              <option value="agent">{i18n.t("aipControl.networkEgress.agentBacked")} ({agentBackedCount})</option>
              <option value="ready">{i18n.t("aipControl.networkEgress.ready")} ({sourceRows.filter((row) => row.source.status === "ready").length})</option>
              <option value="blocked">{i18n.t("aipControl.networkEgress.blocked")} ({blockedCount})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!filteredRows.length} onClick={downloadNetworkEgressCsv}>
            {i18n.t("aipControl.networkEgress.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.networkEgress.sourceCoverage")}</h2>
            <span>{i18n.t("aipControl.networkEgress.visibleCount", { count: filteredRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-network-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : filteredRows.length ? (
            <div className="aip-control-network-source-grid">
              {filteredRows.map((row) => (
                <Card className="aip-control-network-source-card" key={row.source.id}>
                  <header>
                    <span className="control-panel-task-card-icon"><Icon icon={row.source.agentIds.length ? "console" : "globe-network"} /></span>
                    <div>
                      <h3>{row.source.name}</h3>
                      <p>{row.source.endpoint ?? row.source.description}</p>
                    </div>
                    <Tag minimal intent={statusIntent(row.source.status)}>
                      {row.source.status}
                    </Tag>
                  </header>
                  <div className="aip-control-network-source-meta">
                    <span>{i18n.t("aipControl.networkEgress.runtime")}: <strong>{row.source.runtime}</strong></span>
                    <span>{i18n.t("aipControl.networkEgress.system")}: <strong>{row.source.system}</strong></span>
                    <span>{i18n.t("aipControl.networkEgress.policyRequired")}: <strong>{row.needsPolicy ? i18n.t("common.yes") : i18n.t("common.no")}</strong></span>
                  </div>
                  <div className="aip-control-network-source-counts">
                    <NetworkCount label={i18n.t("aipControl.networkEgress.agents")} value={row.source.agentIds.length} />
                    <NetworkCount label={i18n.t("aipControl.networkEgress.syncs")} value={row.source.syncIds.length} />
                    <NetworkCount label={i18n.t("aipControl.networkEgress.webhooks")} value={row.source.webhookIds.length} />
                    <NetworkCount label={i18n.t("aipControl.networkEgress.diagnostics")} value={row.source.health.diagnostics.length} />
                  </div>
                  <div className="aip-control-network-source-tags">
                    {row.sourceType?.setupRequirements.slice(0, 4).map((requirement) => <Tag key={requirement} minimal>{requirement}</Tag>)}
                    {row.source.agentIds.map((agentId) => <Tag key={agentId} minimal intent={Intent.PRIMARY}>{agentId}</Tag>)}
                    {!row.sourceType?.setupRequirements.length && !row.source.agentIds.length ? <Tag minimal>{i18n.t("aipControl.networkEgress.noRequirements")}</Tag> : null}
                  </div>
                  {row.source.runtime !== "postgres_client" && (row.needsPolicy || row.source.status === "blocked") ? (
                    <div className="aip-control-network-source-actions">
                      <Button
                        icon={pendingApprovalsBySourceId.has(row.source.id) ? "time" : "endorsed"}
                        minimal={pendingApprovalsBySourceId.has(row.source.id)}
                        disabled={pendingApprovalsBySourceId.has(row.source.id) || !canRead}
                        loading={creatingApprovalSourceId === row.source.id}
                        onClick={() => void requestEgressApproval(row)}
                      >
                        {pendingApprovalsBySourceId.has(row.source.id)
                          ? i18n.t("aipControl.networkEgress.approvalPending")
                          : i18n.t("aipControl.networkEgress.requestApproval")}
                      </Button>
                    </div>
                  ) : null}
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="globe-network" title={i18n.t("aipControl.networkEgress.empty")} description={i18n.t("aipControl.networkEgress.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function NetworkGovernanceCard({
  intent = Intent.NONE,
  label,
  value
}: {
  intent?: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className="aip-control-network-governance-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {intent !== Intent.NONE ? <Tag minimal intent={intent}>{value}</Tag> : null}
    </Card>
  );
}

function NetworkCount({ label, value }: { label: string; value: number }) {
  return (
    <span>
      <strong>{value}</strong>
      <em>{label}</em>
    </span>
  );
}

function buildNetworkEgressCsv(rows: NetworkEgressRow[]): string {
  const header = ["id", "name", "system", "kind", "runtime", "status", "owner", "endpoint", "needsPolicy", "agents", "syncs", "webhooks", "requirements", "diagnostics"];
  const lines = rows.map((row) => [
    row.source.id,
    row.source.name,
    row.source.system,
    row.source.kind,
    row.source.runtime,
    row.source.status,
    row.source.owner,
    row.source.endpoint ?? "",
    row.needsPolicy ? "yes" : "no",
    row.source.agentIds.join("; "),
    row.source.syncIds.join("; "),
    row.source.webhookIds.join("; "),
    (row.sourceType?.setupRequirements ?? []).join("; "),
    row.source.health.diagnostics.join("; ")
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function connectorAgentsPath(projectId?: string | null): string {
  if (!projectId?.trim()) return "/api/data-connection/agents";
  return `/api/data-connection/agents?projectId=${encodeURIComponent(projectId.trim())}`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
