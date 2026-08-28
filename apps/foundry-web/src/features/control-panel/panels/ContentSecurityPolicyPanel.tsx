import { Button, Callout, Card, Collapse, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tab, Tabs, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  DataConnectionRegistryResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type ContentPolicyFilter = "all" | "blocked" | "needsReview" | "approved" | "external";
type ContentPolicySection = "posture" | "surfaces";
type DataConnectionSource = DataConnectionRegistryResponse["sources"][number];
type DataConnectionSourceType = NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number];
type DataConnectionWebhook = DataConnectionRegistryResponse["webhooks"][number];

type ContentPolicyRow = {
  id: string;
  description: string;
  evidence: string[];
  icon: IconName;
  kind: "source" | "webhook" | "runtime" | "module" | "approval";
  owner: string;
  reviewState: "approved" | "needsReview" | "blocked";
  searchText: string;
  status: string;
  tags: string[];
  title: string;
  updatedAt?: string;
};

const externalRuntimes = new Set(["external_http", "postgres_client", "redis_client", "s3_client"]);
const policyRequirementPattern = /egress|network|agent|allowlist|credential|secret|webhook|external|writeback/i;

export function ControlPanelContentSecurityPolicy({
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
  const [modules, setModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [capabilities, setCapabilities] = useState<RuntimeBusinessCapability[]>([]);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ContentPolicyFilter>("all");
  const [section, setSection] = useState<ContentPolicySection>("posture");
  const [showCredentialDetails, setShowCredentialDetails] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creatingApprovalKey, setCreatingApprovalKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadPolicyPosture() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [registryResponse, modulesResponse, capabilitiesResponse, approvalsResponse] = await Promise.all([
        loadProjectDataConnectionRegistry(projectId),
        apiGet<ControlPanelModulesResponse>("/api/control-panel/modules"),
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "content-security-policy" })
      ]);
      setRegistry(registryResponse);
      setModules(modulesResponse.modules);
      setCapabilities(capabilitiesResponse.businessCapabilities ?? []);
      setApprovals(approvalsResponse.items);
      setPendingApprovalCount(approvalsResponse.summary.byStatus.pending);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.csp.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPolicyPosture();
  }, [canRead, projectId]);

  const sourceTypes = registry?.sourceTypes ?? [];
  const dataSourceRows = useMemo(() => (registry?.sources ?? []).map((source) =>
    sourcePolicyRow(source, sourceTypeFor(source, sourceTypes), registry, i18n)
  ), [i18n, registry, sourceTypes]);
  const webhookRows = useMemo(() => (registry?.webhooks ?? []).map((webhook) =>
    webhookPolicyRow(webhook, i18n)
  ), [i18n, registry?.webhooks]);
  const runtimeRows = useMemo(() => capabilities
    .filter((capability) => capability.status !== "ready" || capability.gaps.length || capability.nextActions.length)
    .map((capability) => runtimePolicyRow(capability, i18n.locale, i18n)), [capabilities, i18n]);
  const moduleRows = useMemo(() => modules
    .filter((module) => module.category === "governance" || module.category === "plugins" || module.status !== "ready")
    .map((module) => modulePolicyRow(module, i18n)), [i18n, modules]);
  const approvalRows = useMemo(() => approvals
    .filter((approval) => approval.status === "pending" || policyRequirementPattern.test(`${approval.moduleId} ${approval.title} ${approval.summary ?? ""}`))
    .map((approval) => approvalPolicyRow(approval, i18n)), [approvals, i18n]);

  const policyRows = useMemo(() => [
    ...dataSourceRows,
    ...webhookRows,
    ...runtimeRows,
    ...moduleRows,
    ...approvalRows
  ].sort((left, right) => reviewRank(left.reviewState) - reviewRank(right.reviewState) || left.title.localeCompare(right.title)), [
    approvalRows,
    dataSourceRows,
    moduleRows,
    runtimeRows,
    webhookRows
  ]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return policyRows.filter((row) => {
      if (filter === "blocked" && row.reviewState !== "blocked") return false;
      if (filter === "needsReview" && row.reviewState !== "needsReview") return false;
      if (filter === "approved" && row.reviewState !== "approved") return false;
      if (filter === "external" && !row.tags.some((tag) => /external|egress|webhook|agent|network|endpoint/i.test(tag))) return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, policyRows, query]);

  const blockedCount = policyRows.filter((row) => row.reviewState === "blocked").length;
  const reviewCount = policyRows.filter((row) => row.reviewState === "needsReview").length;
  const approvedCount = policyRows.filter((row) => row.reviewState === "approved").length;
  const externalCount = policyRows.filter((row) => row.tags.some((tag) => /external|egress|webhook|agent|network|endpoint/i.test(tag))).length;
  const credentialBoundaryDetails = credentialBoundaryStatements(registry?.governance.credentialStorage);

  const filterOptions: Array<{ id: ContentPolicyFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.csp.filter.all"), count: policyRows.length },
    { id: "blocked", label: i18n.t("aipControl.csp.filter.blocked"), count: blockedCount },
    { id: "needsReview", label: i18n.t("aipControl.csp.filter.needsReview"), count: reviewCount },
    { id: "approved", label: i18n.t("aipControl.csp.filter.approved"), count: approvedCount },
    { id: "external", label: i18n.t("aipControl.csp.filter.external"), count: externalCount }
  ];

  const pendingApprovalsByPolicyId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.policyRowId)
    .filter((policyRowId): policyRowId is string => typeof policyRowId === "string")), [approvals]);

  async function requestPolicyApproval(row: ContentPolicyRow) {
    if (!canRead || row.reviewState === "approved" || pendingApprovalsByPolicyId.has(row.id)) return;
    setCreatingApprovalKey(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "content-security-policy",
        title: i18n.t("aipControl.csp.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.csp.approvalNotes", { state: reviewLabel(row.reviewState, i18n) })],
        payload: {
          policyRowId: row.id,
          policyKind: row.kind,
          reviewState: row.reviewState,
          status: row.status,
          owner: row.owner,
          evidence: row.evidence,
          tags: row.tags,
          title: row.title
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.csp.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.csp.approvalRequestFailed")));
    } finally {
      setCreatingApprovalKey(null);
    }
  }

  function downloadContentSecurityPolicyCsv() {
    const csv = buildContentSecurityPolicyCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `content-security-policy-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.csp.title")}</h1>
            <p>{i18n.t("aipControl.csp.subtitle")}</p>
          </div>
          <div className="aip-control-csp-actions">
            <Button icon="folder-open" onClick={onOpenDataConnection}>
              {i18n.t("aipControl.csp.openDataConnection")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadPolicyPosture()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.csp.permissionTitle")}>
            {i18n.t("aipControl.csp.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.csp.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <Tabs
          className="aip-control-csp-tabs"
          id="content-security-policy-sections"
          selectedTabId={section}
          onChange={(tabId) => setSection(tabId as ContentPolicySection)}
        >
          <Tab id="posture" title={i18n.t("aipControl.csp.posture")} />
          <Tab id="surfaces" title={`${i18n.t("aipControl.csp.policyQueue")} (${policyRows.length})`} />
        </Tabs>

        {section === "posture" ? (
          <div className="aip-control-csp-tab-panel" role="tabpanel" aria-label={i18n.t("aipControl.csp.posture")}>
            <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.csp.metrics")}>
              <div><strong>{policyRows.length}</strong><span>{i18n.t("aipControl.csp.policySurfaces")}</span></div>
              <div><strong>{reviewCount}</strong><span>{i18n.t("aipControl.csp.needsReview")}</span></div>
              <div><strong>{blockedCount}</strong><span>{i18n.t("status.blocked")}</span></div>
              <div><strong>{approvedCount}</strong><span>{i18n.t("aipControl.csp.approved")}</span></div>
            </section>

            {blockedCount ? (
              <Callout
                className="aip-control-csp-attention"
                icon={null}
                intent={Intent.DANGER}
                title={i18n.t("aipControl.csp.blockedAttentionTitle", { count: blockedCount })}
              >
                <span>{i18n.t("aipControl.csp.blockedAttentionDescription")}</span>
                <Button
                  minimal
                  intent={Intent.DANGER}
                  rightIcon="arrow-right"
                  onClick={() => {
                    setFilter("blocked");
                    setSection("surfaces");
                  }}
                >
                  {i18n.t("aipControl.csp.reviewBlocked")}
                </Button>
              </Callout>
            ) : null}

            <section className="control-panel-home-panel">
              <header>
                <div>
                  <h2>{i18n.t("aipControl.csp.posture")}</h2>
                  <p>{i18n.t("aipControl.csp.postureDescription")}</p>
                </div>
                <span>{registry?.generatedAt ? compactDateTimeLabel(registry.generatedAt) : i18n.t("common.notAvailable")}</span>
              </header>
              <div className="aip-control-csp-posture-grid">
                <PostureCard icon="globe-network" label={i18n.t("aipControl.csp.externalSurfaces")} value={externalCount} intent={Intent.PRIMARY} />
                <PostureCard icon="shield" label={i18n.t("aipControl.csp.reviewCoverage")} value={`${approvedCount}/${policyRows.length}`} intent={reviewCount || blockedCount ? Intent.WARNING : Intent.SUCCESS} />
                <PostureCard icon="database" label={i18n.t("aipControl.csp.configMode")} value={configurationModeLabel(registry?.configuration.mode, i18n)} intent={registry?.configuration.validation.ok ? Intent.SUCCESS : Intent.WARNING} />
                <PostureCard icon="history" label={i18n.t("aipControl.csp.auditMode")} value={registry?.governance.audit.length ?? 0} intent={Intent.NONE} />
                <PostureCard icon="endorsed" label={i18n.t("aipControl.csp.pendingApprovals")} value={pendingApprovalCount} intent={pendingApprovalCount ? Intent.WARNING : Intent.SUCCESS} />
              </div>
              <Card className="aip-control-csp-credential-boundary">
                <Icon icon="key" intent={Intent.SUCCESS} />
                <div>
                  <div className="aip-control-csp-credential-heading">
                    <strong>{i18n.t("aipControl.csp.credentialBoundary")}</strong>
                    <Tag minimal intent={Intent.SUCCESS}>{i18n.t("aipControl.csp.credentialBoundaryState")}</Tag>
                  </div>
                  <p>{i18n.t("aipControl.csp.credentialBoundaryDescription")}</p>
                  <Collapse isOpen={showCredentialDetails}>
                    {credentialBoundaryDetails.length ? (
                      <ul className="aip-control-csp-credential-details">
                        {credentialBoundaryDetails.map((detail) => <li key={detail}>{detail}</li>)}
                      </ul>
                    ) : (
                      <p className="aip-control-csp-credential-details">{i18n.t("common.notAvailable")}</p>
                    )}
                  </Collapse>
                </div>
                <Button
                  minimal
                  icon={showCredentialDetails ? "chevron-up" : "chevron-down"}
                  aria-expanded={showCredentialDetails}
                  onClick={() => setShowCredentialDetails((current) => !current)}
                >
                  {showCredentialDetails ? i18n.t("aipControl.csp.hideCredentialDetails") : i18n.t("aipControl.csp.showCredentialDetails")}
                </Button>
              </Card>
            </section>
          </div>
        ) : (
          <div className="aip-control-csp-tab-panel" role="tabpanel" aria-label={i18n.t("aipControl.csp.policyQueue")}>
            <Card className="aip-control-csp-toolbar">
              <FormGroup label={i18n.t("common.search")} labelFor="control-panel-csp-search">
                <InputGroup
                  id="control-panel-csp-search"
                  leftIcon="search"
                  placeholder={i18n.t("aipControl.csp.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                />
              </FormGroup>
              <FormGroup label={i18n.t("aipControl.csp.filterLabel")} labelFor="control-panel-csp-filter">
                <HTMLSelect id="control-panel-csp-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ContentPolicyFilter)}>
                  {filterOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              <Button icon="download" disabled={!visibleRows.length} onClick={downloadContentSecurityPolicyCsv}>
                {i18n.t("aipControl.csp.download")}
              </Button>
            </Card>

            <section className="control-panel-home-panel">
              <header>
                <h2>{i18n.t("aipControl.csp.policyQueue")}</h2>
                <span>{i18n.t("aipControl.csp.visibleCount", { count: visibleRows.length })}</span>
              </header>
              {loading ? (
                <div className="aip-control-csp-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
              ) : visibleRows.length ? (
                <div className="aip-control-csp-list">
                  {visibleRows.map((row) => {
                    const hasPendingApproval = pendingApprovalsByPolicyId.has(row.id);
                    const canRequestApproval = row.reviewState !== "approved" && row.kind !== "approval";
                    return (
                      <Card className="aip-control-csp-row" key={row.id}>
                        <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                        <span>
                          <strong>{row.title}</strong>
                          <em>{row.description}</em>
                          <small>{row.owner} / {row.status}</small>
                        </span>
                        <Tag minimal intent={reviewIntent(row.reviewState)}>{reviewLabel(row.reviewState, i18n)}</Tag>
                        <div className="aip-control-csp-evidence">
                          {row.evidence.slice(0, 3).map((item) => <Tag key={item} minimal>{item}</Tag>)}
                          {row.tags.slice(0, 3).map((tag) => <Tag key={tag} minimal intent={Intent.PRIMARY}>{tag}</Tag>)}
                        </div>
                        {canRequestApproval ? (
                          <Button
                            className="aip-control-csp-row-action"
                            icon={hasPendingApproval ? "time" : "endorsed"}
                            minimal={hasPendingApproval}
                            disabled={hasPendingApproval || !canRead}
                            loading={creatingApprovalKey === row.id}
                            onClick={() => void requestPolicyApproval(row)}
                          >
                            {hasPendingApproval ? i18n.t("aipControl.csp.approvalPending") : i18n.t("aipControl.csp.requestApproval")}
                          </Button>
                        ) : null}
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <NonIdealState icon="shield" title={i18n.t("aipControl.csp.empty")} description={i18n.t("aipControl.csp.emptyDescription")} />
              )}
            </section>
          </div>
        )}
      </div>
    </>
  );
}

function sourceTypeFor(source: DataConnectionSource, sourceTypes: DataConnectionSourceType[]): DataConnectionSourceType | undefined {
  return sourceTypes.find((type) =>
    type.id === source.kind
    || type.id === source.id
    || source.id.includes(type.id)
    || type.name.toLowerCase() === source.system.toLowerCase()
  );
}

function sourceRequiresContentPolicy(source: DataConnectionSource, sourceType: DataConnectionSourceType | undefined): boolean {
  return Boolean(source.endpoint)
    || source.agentIds.length > 0
    || source.webhookIds.length > 0
    || externalRuntimes.has(source.runtime)
    || policyRequirementPattern.test([
      source.description,
      source.authMode,
      source.runtime,
      source.system,
      ...(sourceType?.setupRequirements ?? [])
    ].join(" "));
}

function sourcePolicyRow(
  source: DataConnectionSource,
  sourceType: DataConnectionSourceType | undefined,
  registry: DataConnectionRegistryResponse | null,
  i18n: ReturnType<typeof useI18n>
): ContentPolicyRow {
  const requiresPolicy = sourceRequiresContentPolicy(source, sourceType);
  const approvedByConfig = registry?.configuration.review?.approvedAt || registry?.configuration.validation.ok;
  const reviewState = source.status === "blocked"
    ? "blocked"
    : requiresPolicy && !approvedByConfig ? "needsReview" : "approved";
  const endpointHost = endpointHostLabel(source.endpoint);
  const evidence = [
    source.runtime,
    source.authMode,
    endpointHost,
    ...source.agentIds,
    ...source.webhookIds,
    ...(sourceType?.setupRequirements ?? [])
  ].filter((item): item is string => Boolean(item));
  return {
    id: `source-${source.id}`,
    description: source.endpoint || source.description,
    evidence,
    icon: source.agentIds.length ? "console" : "globe-network",
    kind: "source",
    owner: source.owner,
    reviewState,
    searchText: `${source.id} ${source.name} ${source.system} ${source.runtime} ${source.status} ${source.owner} ${source.endpoint ?? ""} ${evidence.join(" ")}`,
    status: source.status,
    tags: [source.system, source.runtime, ...(requiresPolicy ? ["external", "egress"] : [])],
    title: source.name
  };
}

function webhookPolicyRow(webhook: DataConnectionWebhook, i18n: ReturnType<typeof useI18n>): ContentPolicyRow {
  const reviewState = webhook.status === "blocked" ? "blocked" : webhook.guardrails.length ? "approved" : "needsReview";
  return {
    id: `webhook-${webhook.id}`,
    description: webhook.description,
    evidence: [webhook.endpointPolicy, webhook.direction, ...webhook.guardrails],
    icon: "exchange",
    kind: "webhook",
    owner: i18n.t("aipControl.csp.dataConnection"),
    reviewState,
    searchText: `${webhook.id} ${webhook.name} ${webhook.direction} ${webhook.status} ${webhook.endpointPolicy} ${webhook.actionTypes.join(" ")} ${webhook.guardrails.join(" ")}`,
    status: webhook.status,
    tags: ["webhook", webhook.direction, webhook.endpointPolicy],
    title: webhook.name
  };
}

function runtimePolicyRow(capability: RuntimeBusinessCapability, locale: string, i18n: ReturnType<typeof useI18n>): ContentPolicyRow {
  const title = localizedText(capability.title, locale) ?? capability.id;
  const summary = localizedText(capability.summary, locale) ?? capability.id;
  const reviewState = capability.status === "blocked" ? "blocked" : capability.status === "ready" ? "approved" : "needsReview";
  return {
    id: `runtime-${capability.id}`,
    description: summary,
    evidence: [...capability.gaps, ...capability.nextActions].slice(0, 6),
    icon: "applications",
    kind: "runtime",
    owner: capability.domain || i18n.t("aipControl.csp.runtime"),
    reviewState,
    searchText: `${capability.id} ${title} ${summary} ${capability.status} ${capability.domain} ${capability.dataSources.join(" ")} ${capability.tools.join(" ")} ${capability.gaps.join(" ")}`,
    status: capability.status,
    tags: [capability.domain, capability.status, ...capability.dataSources.slice(0, 2)],
    title
  };
}

function modulePolicyRow(module: ControlPanelModuleDescriptor, i18n: ReturnType<typeof useI18n>): ContentPolicyRow {
  const reviewState = module.status === "disabled" ? "blocked" : module.status === "preview" ? "needsReview" : "approved";
  return {
    id: `module-${module.moduleId}`,
    description: module.description,
    evidence: [module.route, ...module.capabilityIds, ...module.tags],
    icon: "control",
    kind: "module",
    owner: module.category,
    reviewState,
    searchText: `${module.moduleId} ${module.title} ${module.description} ${module.category} ${module.status} ${module.route} ${module.tags.join(" ")}`,
    status: module.status,
    tags: [module.category, module.status],
    title: module.title || i18n.t("aipControl.csp.module")
  };
}

function approvalPolicyRow(approval: ControlPanelApprovalRecord, i18n: ReturnType<typeof useI18n>): ContentPolicyRow {
  const reviewState = approval.status === "pending" ? "needsReview" : approval.status === "rejected" ? "blocked" : "approved";
  return {
    id: `approval-${approval.approvalId}`,
    description: approval.summary || approval.moduleId,
    evidence: [approval.moduleId, ...(approval.notes ?? [])],
    icon: "endorsed",
    kind: "approval",
    owner: approval.requestedBy || i18n.t("status.unknown"),
    reviewState,
    searchText: `${approval.approvalId} ${approval.moduleId} ${approval.title} ${approval.status} ${approval.summary ?? ""} ${(approval.notes ?? []).join(" ")}`,
    status: approval.status,
    tags: ["approval", approval.moduleId],
    title: approval.title
  };
}

function endpointHostLabel(endpoint: string | undefined): string | undefined {
  if (!endpoint) return undefined;
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

function reviewRank(state: ContentPolicyRow["reviewState"]): number {
  if (state === "blocked") return 0;
  if (state === "needsReview") return 1;
  return 2;
}

function buildContentSecurityPolicyCsv(rows: ContentPolicyRow[]): string {
  const header = ["id", "title", "kind", "reviewState", "status", "owner", "description", "updatedAt", "evidence", "tags"];
  const lines = rows.map((row) => [
    row.id,
    row.title,
    row.kind,
    row.reviewState,
    row.status,
    row.owner,
    row.description,
    row.updatedAt ?? "",
    row.evidence.join("; "),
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

function reviewIntent(state: ContentPolicyRow["reviewState"]): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "needsReview") return Intent.WARNING;
  return Intent.SUCCESS;
}

function reviewLabel(state: ContentPolicyRow["reviewState"], i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.csp.state.blocked");
  if (state === "needsReview") return i18n.t("aipControl.csp.state.needsReview");
  return i18n.t("aipControl.csp.state.approved");
}

export function credentialBoundaryStatements(value: string | undefined): string[] {
  if (!value) return [];
  const segments = value
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => Boolean(statement) && statement.toLowerCase() !== "none");
  return segments.reduce<string[]>((statements, segment) => {
    if (/^[a-z]/.test(segment) && statements.length) {
      statements[statements.length - 1] = `${statements[statements.length - 1]}; ${segment}`;
    } else {
      statements.push(segment);
    }
    return statements;
  }, []);
}

function configurationModeLabel(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (!value) return i18n.t("common.notAvailable");
  if (value === "configured_overlay") return i18n.t("aipControl.csp.configuredOverlay");
  return value.replace(/[_-]+/g, " ").replace(/^./, (character) => character.toUpperCase());
}

function PostureCard({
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
    <Card className={`aip-control-csp-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}
