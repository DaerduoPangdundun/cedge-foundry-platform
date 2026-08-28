import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  ActionType,
  ActionTypeRegistryResponse,
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  PlatformAuthSessionResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse,
  SectionId
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type ActionRegistryFilter = "all" | "write" | "approval" | "executor" | "blocked" | "capabilities" | "attention";
type ActionRegistryState = "ready" | "attention" | "blocked";

type ActionRegistryRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: "action" | "capability" | "governance";
  searchText: string;
  state: ActionRegistryState;
  status: string;
  tags: string[];
  title: string;
  governedTaskId?: string;
};

function actionTitle(action: ActionType): string {
  return action.name ?? action.title ?? action.id;
}

function actionObjectTypeIds(action: ActionType): string[] {
  return [...new Set([
    ...(action.objectTypes ?? []),
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? [])
  ].filter((id): id is string => Boolean(id)))];
}

function actionWriteCapable(action: ActionType): boolean {
  return action.writeCapable ?? action.executionMode === "executor_v0";
}

function actionDryRunSupported(action: ActionType): boolean {
  return action.dryRunSupported ?? (action.executionMode === "dry_run_only" || action.executionMode === "executor_v0");
}

function actionState(action: ActionType): ActionRegistryState {
  if (action.executionMode === "blocked") return "blocked";
  if (action.approvalRequired || !action.executor?.supported || action.validation?.errors?.length) return "attention";
  return "ready";
}

function rowStateRank(state: ActionRegistryState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}

function stateIntent(state: ActionRegistryState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function riskIntent(risk: string | undefined): Intent {
  if (risk === "high" || risk === "critical") return Intent.DANGER;
  if (risk === "medium" || risk === "warning") return Intent.WARNING;
  if (risk === "low" || risk === "ready") return Intent.SUCCESS;
  return Intent.NONE;
}

function capabilityTitle(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.title, locale) ?? capability.id;
}

function capabilitySummary(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.summary, locale) ?? capability.id;
}

function capabilityState(capability: RuntimeBusinessCapability): ActionRegistryState {
  if (capability.status === "blocked") return "blocked";
  if (capability.status === "partial" || capability.status === "planned" || capability.gaps.length) return "attention";
  return "ready";
}

function rowSearchText(row: Omit<ActionRegistryRow, "searchText">): string {
  return [
    row.id,
    row.title,
    row.description,
    row.kind,
    row.state,
    row.status,
    ...row.details,
    ...row.tags
  ].join(" ").toLowerCase();
}

export function ControlPanelActionRegistry({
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
  const [registry, setRegistry] = useState<ActionTypeRegistryResponse | null>(null);
  const [runtime, setRuntime] = useState<RuntimeCapabilitiesResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ActionRegistryFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadActionRegistry() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    setRuntimeError(null);
    try {
      const [registryResponse, runtimeResponse, approvalsResponse] = await Promise.all([
        apiGet<ActionTypeRegistryResponse>(withProjectIdQuery("/api/action-types", projectId)),
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)).catch((loadError) => {
          setRuntimeError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.actionRegistry.runtimeLoadFailed")));
          return null;
        }),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "actions" })
      ]);
      setRegistry(registryResponse);
      setRuntime(runtimeResponse);
      setApprovals(approvalsResponse.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.actionRegistry.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadActionRegistry();
  }, [canRead, projectId]);

  const rows = useMemo(() => actionRegistryRows(registry, runtime, i18n), [registry, runtime, i18n]);
  const actionTypes = registry?.actionTypes ?? [];
  const writeActions = actionTypes.filter(actionWriteCapable);
  const approvalActions = actionTypes.filter((action) => action.approvalRequired);
  const blockedActions = actionTypes.filter((action) => action.executionMode === "blocked");
  const capabilityActionIds = new Set((runtime?.businessCapabilities ?? []).flatMap((capability) => capability.actionTypes));
  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "write" && !(row.kind === "action" && row.tags.includes("write"))) return false;
      if (filter === "approval" && !(row.kind === "action" && row.tags.includes("approval"))) return false;
      if (filter === "executor" && !(row.kind === "action" && row.tags.includes("executor_v0"))) return false;
      if (filter === "blocked" && row.state !== "blocked") return false;
      if (filter === "capabilities" && row.kind !== "capability") return false;
      if (filter === "attention" && row.state === "ready") return false;
      return !normalizedQuery || row.searchText.includes(normalizedQuery);
    });
  }, [filter, query, rows]);
  const validationErrors = registry?.configuration.validation.errors.length ?? 0;
  const validationWarnings = registry?.configuration.validation.warnings.length ?? 0;
  const filterOptions: Array<{ id: ActionRegistryFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.actionRegistry.filter.all"), count: rows.length },
    { id: "write", label: i18n.t("aipControl.actionRegistry.filter.write"), count: writeActions.length },
    { id: "approval", label: i18n.t("aipControl.actionRegistry.filter.approval"), count: approvalActions.length },
    { id: "executor", label: i18n.t("aipControl.actionRegistry.filter.executor"), count: registry?.summary.executorV0Supported ?? 0 },
    { id: "blocked", label: i18n.t("aipControl.actionRegistry.filter.blocked"), count: blockedActions.length },
    { id: "capabilities", label: i18n.t("aipControl.actionRegistry.filter.capabilities"), count: runtime?.businessCapabilities?.filter((capability) => capability.actionTypes.length).length ?? 0 },
    { id: "attention", label: i18n.t("aipControl.actionRegistry.filter.attention"), count: rows.filter((row) => row.state !== "ready").length }
  ];
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.actionRegistryRowId)
    .filter((actionRegistryRowId): actionRegistryRowId is string => typeof actionRegistryRowId === "string")), [approvals]);

  async function requestActionApproval(row: ActionRegistryRow) {
    if (!canRead || row.state === "ready" || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "actions",
        title: i18n.t("aipControl.actionRegistry.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.actionRegistry.approvalNotes", { state: i18n.t(`aipControl.actionRegistry.state.${row.state}`) })],
        payload: {
          actionRegistryRowId: row.id,
          rowKind: row.kind,
          state: row.state,
          status: row.status,
          details: row.details,
          tags: row.tags,
          title: row.title,
          ...(row.governedTaskId ? { governedTaskId: row.governedTaskId } : {})
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.actionRegistry.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.actionRegistry.approvalRequestFailed")));
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function downloadActionRegistryCsv() {
    const csv = buildActionRegistryCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `action-registry-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.actionRegistry.title")}</h1>
            <p>{i18n.t("aipControl.actionRegistry.subtitle")}</p>
          </div>
          <div className="aip-control-action-actions">
            <Button icon="tick" onClick={() => onNavigate("ontology")}>
              {i18n.t("aipControl.actionRegistry.openActions")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadActionRegistry()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.actionRegistry.permissionTitle")}>
            {i18n.t("aipControl.actionRegistry.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.actionRegistry.errorTitle")}>{error}</Callout> : null}
        {runtimeError ? <Callout intent={Intent.WARNING} title={i18n.t("aipControl.actionRegistry.runtimeErrorTitle")}>{runtimeError}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.actionRegistry.metrics")}>
          <div><strong>{actionTypes.length}</strong><span>{i18n.t("aipControl.actionRegistry.actionTypes")}</span></div>
          <div><strong>{writeActions.length}</strong><span>{i18n.t("aipControl.actionRegistry.writeCapable")}</span></div>
          <div><strong>{approvalActions.length}</strong><span>{i18n.t("aipControl.actionRegistry.approvalRequired")}</span></div>
          <div><strong>{blockedActions.length}</strong><span>{i18n.t("aipControl.actionRegistry.blocked")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.actionRegistry.posture")}</h2>
              <p>{i18n.t("aipControl.actionRegistry.postureDescription")}</p>
            </div>
            <span>{registry?.generatedAt ? compactDateTimeLabel(registry.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-action-posture-grid">
            <ActionPostureCard icon="cog" label={i18n.t("aipControl.actionRegistry.configured")} value={registry?.configuration.configured ? i18n.t("common.yes") : i18n.t("common.no")} intent={registry?.configuration.configured ? Intent.SUCCESS : Intent.WARNING} />
            <ActionPostureCard icon="git-branch" label={i18n.t("aipControl.actionRegistry.versionedDefinitions")} value={registry?.governance.versionedDefinitions ? i18n.t("common.yes") : i18n.t("common.no")} intent={registry?.governance.versionedDefinitions ? Intent.SUCCESS : Intent.WARNING} />
            <ActionPostureCard icon="endorsed" label={i18n.t("aipControl.actionRegistry.changeApproval")} value={registry?.governance.approvalRequiredForChanges ? i18n.t("common.yes") : i18n.t("common.no")} intent={registry?.governance.approvalRequiredForChanges ? Intent.SUCCESS : Intent.WARNING} />
            <ActionPostureCard icon="people" label={i18n.t("aipControl.actionRegistry.roleProtected")} value={registry?.summary.roleProtected ?? 0} intent={registry?.governance.roleBasedAuthorization ? Intent.SUCCESS : Intent.WARNING} />
            <ActionPostureCard icon="shield" label={i18n.t("aipControl.actionRegistry.markingProtected")} value={registry?.summary.markingProtected ?? 0} intent={registry?.governance.markingBasedAuthorization ? Intent.SUCCESS : Intent.WARNING} />
            <ActionPostureCard icon="issue" label={i18n.t("aipControl.actionRegistry.validationIssues")} value={validationErrors + validationWarnings} intent={validationErrors ? Intent.DANGER : validationWarnings ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-action-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-action-search">
            <InputGroup
              id="control-panel-action-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.actionRegistry.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.actionRegistry.filterLabel")} labelFor="control-panel-action-filter">
            <HTMLSelect id="control-panel-action-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ActionRegistryFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadActionRegistryCsv}>
            {i18n.t("aipControl.actionRegistry.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.actionRegistry.registryMap")}</h2>
            <span>{i18n.t("aipControl.actionRegistry.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-action-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-action-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = row.state !== "ready";
                return (
                  <Card className="aip-control-action-row" key={`${row.kind}:${row.id}`}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <div>
                    <div className="aip-control-action-row-title">
                      <strong>{row.title}</strong>
                      <Tag intent={stateIntent(row.state)} minimal>{i18n.t(`aipControl.actionRegistry.state.${row.state}`)}</Tag>
                    </div>
                    <p>{row.description || i18n.t("common.notAvailable")}</p>
                    <div className="aip-control-action-details">
                      {row.details.map((detail) => <span key={detail}>{detail}</span>)}
                    </div>
                    <div className="aip-control-action-tags">
                      <Tag minimal>{i18n.t(`aipControl.actionRegistry.kind.${row.kind}`)}</Tag>
                      <Tag intent={stateIntent(row.state)} minimal>{row.status}</Tag>
                      {row.tags.slice(0, 8).map((tag) => <Tag key={tag} minimal intent={tag === "approval" ? Intent.WARNING : tag === "write" ? Intent.PRIMARY : Intent.NONE}>{tag}</Tag>)}
                    </div>
                  </div>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-action-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestActionApproval(row)}
                    >
                      {hasPendingApproval ? i18n.t("aipControl.actionRegistry.approvalPending") : i18n.t("aipControl.actionRegistry.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="tick" title={i18n.t("aipControl.actionRegistry.empty")} description={i18n.t("aipControl.actionRegistry.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );

  function actionRegistryRows(
    actionRegistry: ActionTypeRegistryResponse | null,
    runtimeCapabilities: RuntimeCapabilitiesResponse | null,
    t: ReturnType<typeof useI18n>
  ): ActionRegistryRow[] {
    const capabilityByAction = new Map<string, RuntimeBusinessCapability[]>();
    for (const capability of runtimeCapabilities?.businessCapabilities ?? []) {
      for (const actionId of capability.actionTypes) {
        const existing = capabilityByAction.get(actionId) ?? [];
        existing.push(capability);
        capabilityByAction.set(actionId, existing);
      }
    }
    const output: ActionRegistryRow[] = [];
    for (const action of actionRegistry?.actionTypes ?? []) {
      const relatedCapabilities = capabilityByAction.get(action.id) ?? [];
      const state = actionState(action);
      const tags = [
        actionWriteCapable(action) ? "write" : "read-only",
        action.approvalRequired ? "approval" : "proposal",
        action.executionMode,
        action.riskLevel,
        action.executor?.governedTaskId,
        ...actionObjectTypeIds(action),
        ...action.requiredToolboxes,
        ...relatedCapabilities.map((capability) => capability.id)
      ].filter((tag): tag is string => Boolean(tag));
      const row = {
        id: action.id,
        description: action.description,
        details: [
          action.operation,
          t.t("aipControl.actionRegistry.objectTypeCount", { count: actionObjectTypeIds(action).length }),
          t.t("aipControl.actionRegistry.guardrailCount", { count: action.guardrails.length }),
          t.t("aipControl.actionRegistry.capabilityCount", { count: relatedCapabilities.length })
        ],
        icon: actionWriteCapable(action) ? "edit" as IconName : "document" as IconName,
        kind: "action" as const,
        state,
        status: action.approvalRequired ? t.t("aipControl.actionRegistry.approvalRequired") : t.t(`aipControl.actionRegistry.execution.${action.executionMode}`),
        tags,
        title: actionTitle(action),
        ...(action.executor?.governedTaskId ? { governedTaskId: action.executor.governedTaskId } : {})
      };
      output.push({ ...row, searchText: rowSearchText(row) });
    }

    for (const capability of runtimeCapabilities?.businessCapabilities?.filter((item) => item.actionTypes.length) ?? []) {
      const state = capabilityState(capability);
      const row = {
        id: capability.id,
        description: capabilitySummary(capability, t.locale),
        details: [
          capability.domain,
          t.t("aipControl.actionRegistry.actionCount", { count: capability.actionTypes.length }),
          t.t("aipControl.actionRegistry.objectTypeCount", { count: capability.objectTypes.length })
        ],
        icon: "projects" as IconName,
        kind: "capability" as const,
        state,
        status: t.t(`aipControl.runtime.status.${capability.status}`),
        tags: [capability.demoFit, ...capability.actionTypes, ...capability.objectTypes, ...capability.gaps],
        title: capabilityTitle(capability, t.locale)
      };
      output.push({ ...row, searchText: rowSearchText(row) });
    }

    if (actionRegistry?.configuration.validation.errors.length || actionRegistry?.configuration.validation.warnings.length) {
      const issues = [...actionRegistry.configuration.validation.errors, ...actionRegistry.configuration.validation.warnings];
      const row = {
        id: "action-registry-validation",
        description: issues.join(" "),
        details: [
          t.t("aipControl.actionRegistry.validationErrors", { count: actionRegistry.configuration.validation.errors.length }),
          t.t("aipControl.actionRegistry.validationWarnings", { count: actionRegistry.configuration.validation.warnings.length })
        ],
        icon: "issue" as IconName,
        kind: "governance" as const,
        state: actionRegistry.configuration.validation.errors.length ? "blocked" as const : "attention" as const,
        status: t.t("aipControl.actionRegistry.validationIssues"),
        tags: issues,
        title: t.t("aipControl.actionRegistry.validationIssues")
      };
      output.push({ ...row, searchText: rowSearchText(row) });
    }

    return output.sort((left, right) =>
      rowStateRank(left.state) - rowStateRank(right.state)
      || left.kind.localeCompare(right.kind)
      || left.title.localeCompare(right.title)
    );
  }
}

function ActionPostureCard({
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
    <Card className={`aip-control-action-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function buildActionRegistryCsv(rows: ActionRegistryRow[]): string {
  const header = ["id", "title", "kind", "state", "status", "description", "details", "tags"];
  const lines = rows.map((row) => [
    row.id,
    row.title,
    row.kind,
    row.state,
    row.status,
    row.description,
    row.details.join("; "),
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
