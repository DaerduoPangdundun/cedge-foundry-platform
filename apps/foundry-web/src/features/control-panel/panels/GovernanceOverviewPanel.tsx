import { Button, Callout, Card, Icon, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  ControlPanelApprovalRecord,
  ControlPanelApprovalsResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  DataConnectionRegistryResponse,
  PlatformAuthAuditEvent,
  PlatformAuthAuditEventsResponse,
  PlatformAuthSessionResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { auditSummaryCount } from "../shared/audit";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

type GovernanceActionId =
  | "approvals"
  | "audit"
  | "organization"
  | "csp"
  | "network"
  | "plugins"
  | "modules";

type GovernanceQueueRow = {
  id: string;
  detail: string;
  icon: IconName;
  intent: Intent;
  kind: string;
  title: string;
  updatedAt?: string;
};

type GovernanceOverviewLoad = {
  approvals: ControlPanelApprovalRecord[];
  approvalSummary: ControlPanelApprovalsResponse["summary"];
  auditEvents: PlatformAuthAuditEvent[];
  auditSummary: PlatformAuthAuditEventsResponse["summary"];
  dataConnection: DataConnectionRegistryResponse | null;
  modules: ControlPanelModuleDescriptor[];
  runtimeCapabilities: RuntimeBusinessCapability[];
};

function sourceNeedsPolicy(source: DataConnectionRegistryResponse["sources"][number]): boolean {
  return source.status === "blocked"
    || source.agentIds.length > 0
    || /external|postgres|redis|s3|http/i.test(source.runtime)
    || Boolean(source.endpoint);
}

function rowIntent(row: GovernanceQueueRow): Intent {
  return row.intent;
}

export function ControlPanelGovernanceOverview({
  authSession,
  projectId,
  onOpenApprovals,
  onOpenAuditLog,
  onOpenContentSecurityPolicy,
  onOpenModuleRegistry,
  onOpenNetworkEgress,
  onOpenOrganizationPermissions,
  onOpenPluginRegistry
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
  onOpenApprovals: () => void;
  onOpenAuditLog: () => void;
  onOpenContentSecurityPolicy: () => void;
  onOpenModuleRegistry: () => void;
  onOpenNetworkEgress: () => void;
  onOpenOrganizationPermissions: () => void;
  onOpenPluginRegistry: () => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [snapshot, setSnapshot] = useState<GovernanceOverviewLoad>({
    approvals: [],
    approvalSummary: { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } },
    auditEvents: [],
    auditSummary: { total: 0, byEventType: {} },
    dataConnection: null,
    modules: [],
    runtimeCapabilities: []
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partialErrors, setPartialErrors] = useState<string[]>([]);

  const loadGovernance = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    setPartialErrors([]);
    const failures: string[] = [];
    try {
      const [approvalsResponse, modulesResponse, dataConnectionResponse, runtimeResponse, auditResponse] = await Promise.all([
        loadCompleteControlPanelApprovalDirectory({ status: "pending" }).catch((loadError) => {
          failures.push(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.approvalsLoadFailed")));
          return null;
        }),
        apiGet<ControlPanelModulesResponse>("/api/control-panel/modules").catch((loadError) => {
          failures.push(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.modulesLoadFailed")));
          return null;
        }),
        loadProjectDataConnectionRegistry(projectId).catch((loadError) => {
          failures.push(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.dataConnectionLoadFailed")));
          return null;
        }),
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)).catch((loadError) => {
          failures.push(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.runtimeLoadFailed")));
          return null;
        }),
        apiGet<PlatformAuthAuditEventsResponse>("/api/auth/events?limit=80").catch((loadError) => {
          failures.push(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.auditLoadFailed")));
          return null;
        })
      ]);
      setSnapshot({
        approvals: approvalsResponse?.items ?? [],
        approvalSummary: approvalsResponse?.summary ?? { total: 0, byStatus: { pending: 0, approved: 0, rejected: 0 } },
        auditEvents: auditResponse?.items ?? [],
        auditSummary: auditResponse?.summary ?? { total: 0, byEventType: {} },
        dataConnection: dataConnectionResponse,
        modules: modulesResponse?.modules ?? [],
        runtimeCapabilities: runtimeResponse?.businessCapabilities ?? []
      });
      setPartialErrors(failures);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.governance.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [canRead, i18n, projectId]);

  useEffect(() => {
    void loadGovernance();
  }, [loadGovernance]);

  const pendingApprovals = snapshot.approvals.filter((approval) => approval.status === "pending");
  const notReadyModules = snapshot.modules.filter((module) => module.status !== "ready");
  const blockedSources = snapshot.dataConnection?.sources.filter((source) => source.status === "blocked") ?? [];
  const policySources = snapshot.dataConnection?.sources.filter(sourceNeedsPolicy) ?? [];
  const runtimeGaps = snapshot.runtimeCapabilities.filter((capability) => capability.status !== "ready" || capability.gaps.length || capability.nextActions.length);
  const identityAdministrationEvents = auditSummaryCount(snapshot.auditSummary, "user");

  const queueRows = useMemo<GovernanceQueueRow[]>(() => [
    ...pendingApprovals.slice(0, 8).map((approval): GovernanceQueueRow => ({
      detail: approval.summary ?? approval.moduleId,
      icon: "endorsed",
      id: `approval-${approval.approvalId}`,
      intent: Intent.WARNING,
      kind: i18n.t("controlPanel.shell.approvals"),
      title: approval.title,
      updatedAt: approval.updatedAt ?? approval.requestedAt
    })),
    ...blockedSources.slice(0, 6).map((source): GovernanceQueueRow => ({
      detail: source.endpoint ?? source.runtime,
      icon: "globe-network",
      id: `source-${source.id}`,
      intent: Intent.DANGER,
      kind: i18n.t("aipControl.networkEgress.title"),
      title: source.name
    })),
    ...notReadyModules.slice(0, 6).map((module): GovernanceQueueRow => ({
      detail: module.description,
      icon: "applications",
      id: `module-${module.moduleId}`,
      intent: module.status === "disabled" ? Intent.DANGER : Intent.WARNING,
      kind: i18n.t("aipControl.governance.moduleRegistry"),
      title: module.title
    })),
    ...runtimeGaps.slice(0, 6).map((capability): GovernanceQueueRow => ({
      detail: [...capability.gaps, ...capability.nextActions].slice(0, 2).join(" / ") || capability.status,
      icon: "projects",
      id: `runtime-${capability.id}`,
      intent: capability.status === "ready" ? Intent.WARNING : Intent.DANGER,
      kind: i18n.t("aipControl.runtime.navLabel"),
      title: localizedText(capability.title, i18n.locale) ?? capability.id
    }))
  ].sort((left, right) => Number(rowIntent(right) === Intent.DANGER) - Number(rowIntent(left) === Intent.DANGER)), [
    blockedSources,
    i18n,
    notReadyModules,
    pendingApprovals,
    runtimeGaps
  ]);

  const actionCards: Array<{ id: GovernanceActionId; icon: IconName; label: string; detail: string; count: number; intent: Intent; onClick: () => void }> = [
    { id: "approvals", icon: "endorsed", label: i18n.t("controlPanel.approvals.title"), detail: i18n.t("aipControl.governance.approvalsDetail"), count: snapshot.approvalSummary.byStatus.pending, intent: snapshot.approvalSummary.byStatus.pending ? Intent.WARNING : Intent.SUCCESS, onClick: onOpenApprovals },
    { id: "audit", icon: "timeline-events", label: i18n.t("controlPanel.audit.title"), detail: i18n.t("aipControl.governance.auditDetail"), count: snapshot.auditSummary.total, intent: Intent.NONE, onClick: onOpenAuditLog },
    { id: "organization", icon: "people", label: i18n.t("controlPanel.navigation.organizationPermissions"), detail: i18n.t("aipControl.governance.organizationDetail"), count: identityAdministrationEvents, intent: Intent.NONE, onClick: onOpenOrganizationPermissions },
    { id: "csp", icon: "shield", label: i18n.t("aipControl.csp.title"), detail: i18n.t("aipControl.governance.cspDetail"), count: policySources.length, intent: policySources.length ? Intent.WARNING : Intent.SUCCESS, onClick: onOpenContentSecurityPolicy },
    { id: "network", icon: "exchange", label: i18n.t("aipControl.networkEgress.title"), detail: i18n.t("aipControl.governance.networkDetail"), count: blockedSources.length, intent: blockedSources.length ? Intent.DANGER : Intent.SUCCESS, onClick: onOpenNetworkEgress },
    { id: "plugins", icon: "layers", label: i18n.t("aipControl.plugins.title"), detail: i18n.t("aipControl.governance.pluginsDetail"), count: snapshot.modules.filter((module) => module.category === "plugins").length, intent: Intent.NONE, onClick: onOpenPluginRegistry },
    { id: "modules", icon: "applications", label: i18n.t("aipControl.governance.moduleRegistry"), detail: i18n.t("aipControl.governance.modulesDetail"), count: notReadyModules.length, intent: notReadyModules.length ? Intent.WARNING : Intent.SUCCESS, onClick: onOpenModuleRegistry }
  ];

  function exportGovernanceSnapshotCsv() {
    const blob = new Blob([buildGovernanceSnapshotCsv(actionCards, queueRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-governance-snapshot-${dateSlug(new Date())}.csv`;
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
            <h1>{i18n.t("aipControl.governance.title")}</h1>
            <p>{i18n.t("aipControl.governance.subtitle")}</p>
          </div>
          <div className="aip-control-governance-header-actions">
            <Button icon="download" disabled={!canRead || (!actionCards.length && !queueRows.length)} onClick={exportGovernanceSnapshotCsv}>
              {i18n.t("aipControl.governance.download")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadGovernance()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.governance.permissionTitle")}>
            {i18n.t("aipControl.governance.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.governance.errorTitle")}>{error}</Callout> : null}
        {partialErrors.length ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.governance.partialTitle")}>
            {partialErrors.slice(0, 3).join(" ")}
          </Callout>
        ) : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.governance.metrics")}>
          <div><strong>{snapshot.approvalSummary.byStatus.pending}</strong><span>{i18n.t("controlPanel.approvals.pending")}</span></div>
          <div><strong>{blockedSources.length}</strong><span>{i18n.t("aipControl.networkEgress.blocked")}</span></div>
          <div><strong>{notReadyModules.length}</strong><span>{i18n.t("aipControl.governance.modulesNotReady")}</span></div>
          <div><strong>{snapshot.auditSummary.total}</strong><span>{i18n.t("controlPanel.audit.events")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.governance.commandCenter")}</h2>
              <p>{i18n.t("aipControl.governance.commandCenterDescription")}</p>
            </div>
          </header>
          <div className="aip-control-governance-action-grid">
            {actionCards.map((action) => (
              <Card className="aip-control-governance-action-card" interactive key={action.id} onClick={action.onClick}>
                <Icon icon={action.icon} />
                <span>
                  <strong>{action.label}</strong>
                  <small>{action.detail}</small>
                </span>
                <Tag minimal intent={action.intent}>{action.count}</Tag>
              </Card>
            ))}
          </div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.governance.queue")}</h2>
              <p>{i18n.t("aipControl.governance.queueDescription")}</p>
            </div>
            <span>{i18n.t("aipControl.governance.visibleCount", { count: queueRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-governance-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : queueRows.length ? (
            <div className="aip-control-governance-queue">
              {queueRows.map((row) => (
                <Card className="aip-control-governance-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.kind}</em>
                    <small>{row.detail || i18n.t("common.notAvailable")}</small>
                  </span>
                  <Tag minimal intent={row.intent}>{row.kind}</Tag>
                  <small>{row.updatedAt ? compactDateTimeLabel(row.updatedAt) : i18n.t("common.notAvailable")}</small>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="endorsed" title={i18n.t("aipControl.governance.empty")} description={i18n.t("aipControl.governance.emptyDescription")} />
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

function buildGovernanceSnapshotCsv(
  actions: Array<{ id: GovernanceActionId; label: string; detail: string; count: number; intent: Intent }>,
  queueRows: GovernanceQueueRow[]
): string {
  const rows = [
    ["section", "id", "title", "detail", "kind", "count", "intent", "updated_at"],
    ...actions.map((action) => [
      "summary",
      action.id,
      action.label,
      action.detail,
      "",
      action.count,
      String(action.intent),
      ""
    ]),
    ...queueRows.map((row) => [
      "queue",
      row.id,
      row.title,
      row.detail,
      row.kind,
      "",
      String(row.intent),
      row.updatedAt ?? ""
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}
