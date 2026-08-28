import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { fetchToolboxRegistry } from "../../../shared/tool-registry";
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
  SectionId,
  ToolboxResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type Toolbox = NonNullable<ToolboxResponse["toolboxes"]>[number];
type ToolboxRegistryFilter = "all" | "write" | "read" | "actions" | "capabilities" | "orphaned" | "attention";
type ToolboxRegistryState = "ready" | "attention" | "blocked";

type ToolboxRegistryRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: "toolbox" | "capability" | "governance";
  searchText: string;
  state: ToolboxRegistryState;
  status: string;
  tags: string[];
  title: string;
};

function addMapValue<T>(map: Map<string, T[]>, key: string, value: T): void {
  const existing = map.get(key) ?? [];
  existing.push(value);
  map.set(key, existing);
}

function actionToolboxes(action: ActionType): string[] {
  return [...new Set([...(action.toolboxes ?? []), ...(action.requiredToolboxes ?? [])])];
}

function toolboxState(toolbox: Toolbox, actionCount: number, capabilityCount: number): ToolboxRegistryState {
  if (!toolbox.toolCount || !toolbox.toolNames.length) return "blocked";
  if (!actionCount && !capabilityCount) return "attention";
  return "ready";
}

function capabilityTitle(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.title, locale) ?? capability.id;
}

function capabilitySummary(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.summary, locale) ?? capability.id;
}

function capabilityState(capability: RuntimeBusinessCapability): ToolboxRegistryState {
  if (capability.status === "blocked") return "blocked";
  if (capability.status === "partial" || capability.status === "planned" || capability.gaps.length) return "attention";
  return "ready";
}

function rowStateRank(state: ToolboxRegistryState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}

function stateIntent(state: ToolboxRegistryState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function rowSearchText(row: Omit<ToolboxRegistryRow, "searchText">): string {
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

export function ControlPanelToolboxRegistry({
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
  const [toolboxResponse, setToolboxResponse] = useState<ToolboxResponse | null>(null);
  const [actions, setActions] = useState<ActionTypeRegistryResponse | null>(null);
  const [runtime, setRuntime] = useState<RuntimeCapabilitiesResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ToolboxRegistryFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadToolboxRegistry() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    setRuntimeError(null);
    try {
      const [toolboxesResult, actionsResult, runtimeResult, approvalsResult] = await Promise.all([
        fetchToolboxRegistry(),
        apiGet<ActionTypeRegistryResponse>(withProjectIdQuery("/api/action-types", projectId)).catch((loadError) => {
          setRuntimeError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.toolboxRegistry.actionsLoadFailed")));
          return null;
        }),
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)).catch((loadError) => {
          setRuntimeError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.toolboxRegistry.runtimeLoadFailed")));
          return null;
        }),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "toolboxes" })
      ]);
      setToolboxResponse(toolboxesResult);
      setActions(actionsResult);
      setRuntime(runtimeResult);
      setApprovals(approvalsResult.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.toolboxRegistry.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadToolboxRegistry();
  }, [canRead, projectId]);

  const rows = useMemo(() => toolboxRegistryRows(toolboxResponse, actions, runtime, i18n), [actions, i18n, runtime, toolboxResponse]);
  const toolboxes = toolboxResponse?.toolboxes ?? [];
  const writeToolboxes = toolboxes.filter((toolbox) => toolbox.permission === "write");
  const readToolboxes = toolboxes.filter((toolbox) => toolbox.permission === "read");
  const referencedByActions = new Set((actions?.actionTypes ?? []).flatMap(actionToolboxes));
  const referencedByCapabilities = new Set((runtime?.businessCapabilities ?? []).flatMap((capability) => capability.toolboxes));
  const orphanedToolboxes = toolboxes.filter((toolbox) => !referencedByActions.has(toolbox.id) && !referencedByCapabilities.has(toolbox.id));
  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "write" && !(row.kind === "toolbox" && row.tags.includes("write"))) return false;
      if (filter === "read" && !(row.kind === "toolbox" && row.tags.includes("read"))) return false;
      if (filter === "actions" && !(row.kind === "toolbox" && row.tags.includes("action-bound"))) return false;
      if (filter === "capabilities" && row.kind !== "capability" && !(row.kind === "toolbox" && row.tags.includes("capability-bound"))) return false;
      if (filter === "orphaned" && !(row.kind === "toolbox" && row.tags.includes("orphaned"))) return false;
      if (filter === "attention" && row.state === "ready") return false;
      return !normalizedQuery || row.searchText.includes(normalizedQuery);
    });
  }, [filter, query, rows]);
  const filterOptions: Array<{ id: ToolboxRegistryFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.toolboxRegistry.filter.all"), count: rows.length },
    { id: "write", label: i18n.t("aipControl.toolboxRegistry.filter.write"), count: writeToolboxes.length },
    { id: "read", label: i18n.t("aipControl.toolboxRegistry.filter.read"), count: readToolboxes.length },
    { id: "actions", label: i18n.t("aipControl.toolboxRegistry.filter.actions"), count: toolboxes.filter((toolbox) => referencedByActions.has(toolbox.id)).length },
    { id: "capabilities", label: i18n.t("aipControl.toolboxRegistry.filter.capabilities"), count: runtime?.businessCapabilities?.filter((capability) => capability.toolboxes.length).length ?? 0 },
    { id: "orphaned", label: i18n.t("aipControl.toolboxRegistry.filter.orphaned"), count: orphanedToolboxes.length },
    { id: "attention", label: i18n.t("aipControl.toolboxRegistry.filter.attention"), count: rows.filter((row) => row.state !== "ready").length }
  ];
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.toolboxRegistryRowId)
    .filter((toolboxRegistryRowId): toolboxRegistryRowId is string => typeof toolboxRegistryRowId === "string")), [approvals]);

  async function requestToolboxApproval(row: ToolboxRegistryRow) {
    if (!canRead || row.state === "ready" || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "toolboxes",
        title: i18n.t("aipControl.toolboxRegistry.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.toolboxRegistry.approvalNotes", { state: i18n.t(`aipControl.toolboxRegistry.state.${row.state}`) })],
        payload: {
          toolboxRegistryRowId: row.id,
          rowKind: row.kind,
          state: row.state,
          status: row.status,
          details: row.details,
          tags: row.tags,
          title: row.title
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.toolboxRegistry.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.toolboxRegistry.approvalRequestFailed")));
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function downloadToolboxRegistryCsv() {
    const csv = buildToolboxRegistryCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `toolbox-registry-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.toolboxRegistry.title")}</h1>
            <p>{i18n.t("aipControl.toolboxRegistry.subtitle")}</p>
          </div>
          <div className="aip-control-toolbox-actions">
            <Button icon="chat" onClick={() => onNavigate("agentStudio")}>
              {i18n.t("aipControl.toolboxRegistry.openAgentStudio")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadToolboxRegistry()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.toolboxRegistry.permissionTitle")}>
            {i18n.t("aipControl.toolboxRegistry.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.toolboxRegistry.errorTitle")}>{error}</Callout> : null}
        {runtimeError ? <Callout intent={Intent.WARNING} title={i18n.t("aipControl.toolboxRegistry.partialErrorTitle")}>{runtimeError}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.toolboxRegistry.metrics")}>
          <div><strong>{toolboxes.length}</strong><span>{i18n.t("aipControl.toolboxRegistry.toolboxes")}</span></div>
          <div><strong>{writeToolboxes.length}</strong><span>{i18n.t("aipControl.toolboxRegistry.writeToolboxes")}</span></div>
          <div><strong>{toolboxes.reduce((total, toolbox) => total + toolbox.toolCount, 0)}</strong><span>{i18n.t("aipControl.toolboxRegistry.tools")}</span></div>
          <div><strong>{orphanedToolboxes.length}</strong><span>{i18n.t("aipControl.toolboxRegistry.orphaned")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.toolboxRegistry.posture")}</h2>
              <p>{i18n.t("aipControl.toolboxRegistry.postureDescription")}</p>
            </div>
            <span>{runtime?.runtimeId ?? i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-toolbox-posture-grid">
            <ToolboxPostureCard icon="eye-open" label={i18n.t("aipControl.toolboxRegistry.readToolboxes")} value={readToolboxes.length} intent={Intent.SUCCESS} />
            <ToolboxPostureCard icon="edit" label={i18n.t("aipControl.toolboxRegistry.writeToolboxes")} value={writeToolboxes.length} intent={writeToolboxes.length ? Intent.WARNING : Intent.SUCCESS} />
            <ToolboxPostureCard icon="tick" label={i18n.t("aipControl.toolboxRegistry.actionBound")} value={toolboxes.filter((toolbox) => referencedByActions.has(toolbox.id)).length} intent={Intent.PRIMARY} />
            <ToolboxPostureCard icon="projects" label={i18n.t("aipControl.toolboxRegistry.capabilityBound")} value={toolboxes.filter((toolbox) => referencedByCapabilities.has(toolbox.id)).length} intent={Intent.PRIMARY} />
            <ToolboxPostureCard icon="box" label={i18n.t("aipControl.toolboxRegistry.categories")} value={new Set(toolboxes.flatMap((toolbox) => toolbox.categories)).size} intent={Intent.NONE} />
            <ToolboxPostureCard icon="issue" label={i18n.t("aipControl.toolboxRegistry.attention")} value={rows.filter((row) => row.state !== "ready").length} intent={rows.some((row) => row.state === "blocked") ? Intent.DANGER : rows.some((row) => row.state === "attention") ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-toolbox-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-toolbox-search">
            <InputGroup
              id="control-panel-toolbox-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.toolboxRegistry.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.toolboxRegistry.filterLabel")} labelFor="control-panel-toolbox-filter">
            <HTMLSelect id="control-panel-toolbox-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ToolboxRegistryFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadToolboxRegistryCsv}>
            {i18n.t("aipControl.toolboxRegistry.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.toolboxRegistry.registryMap")}</h2>
            <span>{i18n.t("aipControl.toolboxRegistry.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-toolbox-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-toolbox-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = row.state !== "ready";
                return (
                  <Card className="aip-control-toolbox-row" key={`${row.kind}:${row.id}`}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <div>
                    <div className="aip-control-toolbox-row-title">
                      <strong>{row.title}</strong>
                      <Tag intent={stateIntent(row.state)} minimal>{i18n.t(`aipControl.toolboxRegistry.state.${row.state}`)}</Tag>
                    </div>
                    <p>{row.description || i18n.t("common.notAvailable")}</p>
                    <div className="aip-control-toolbox-details">
                      {row.details.map((detail) => <span key={detail}>{detail}</span>)}
                    </div>
                    <div className="aip-control-toolbox-tags">
                      <Tag minimal>{i18n.t(`aipControl.toolboxRegistry.kind.${row.kind}`)}</Tag>
                      <Tag intent={stateIntent(row.state)} minimal>{row.status}</Tag>
                      {row.tags.slice(0, 9).map((tag) => <Tag key={tag} minimal intent={tag === "write" ? Intent.WARNING : tag === "orphaned" ? Intent.WARNING : Intent.NONE}>{tag}</Tag>)}
                    </div>
                  </div>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-toolbox-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestToolboxApproval(row)}
                    >
                      {hasPendingApproval ? i18n.t("aipControl.toolboxRegistry.approvalPending") : i18n.t("aipControl.toolboxRegistry.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="box" title={i18n.t("aipControl.toolboxRegistry.empty")} description={i18n.t("aipControl.toolboxRegistry.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function toolboxRegistryRows(
  toolboxResponse: ToolboxResponse | null,
  actions: ActionTypeRegistryResponse | null,
  runtime: RuntimeCapabilitiesResponse | null,
  i18n: ReturnType<typeof useI18n>
): ToolboxRegistryRow[] {
  const actionsByToolbox = new Map<string, ActionType[]>();
  for (const action of actions?.actionTypes ?? []) {
    for (const toolboxId of actionToolboxes(action)) addMapValue(actionsByToolbox, toolboxId, action);
  }
  const capabilitiesByToolbox = new Map<string, RuntimeBusinessCapability[]>();
  for (const capability of runtime?.businessCapabilities ?? []) {
    for (const toolboxId of capability.toolboxes) addMapValue(capabilitiesByToolbox, toolboxId, capability);
  }

  const rows: ToolboxRegistryRow[] = [];
  for (const toolbox of toolboxResponse?.toolboxes ?? []) {
    const relatedActions = actionsByToolbox.get(toolbox.id) ?? [];
    const relatedCapabilities = capabilitiesByToolbox.get(toolbox.id) ?? [];
    const state = toolboxState(toolbox, relatedActions.length, relatedCapabilities.length);
    const tags = [
      toolbox.permission,
      relatedActions.length ? "action-bound" : "orphaned",
      relatedCapabilities.length ? "capability-bound" : "",
      ...toolbox.categories,
      ...toolbox.keywords,
      ...toolbox.toolNames,
      ...relatedActions.map((action) => action.id),
      ...relatedCapabilities.map((capability) => capability.id)
    ].filter(Boolean);
    const row = {
      id: toolbox.id,
      description: toolbox.summary,
      details: [
        i18n.t("aipControl.toolboxRegistry.toolCount", { count: toolbox.toolCount }),
        i18n.t("aipControl.toolboxRegistry.actionCount", { count: relatedActions.length }),
        i18n.t("aipControl.toolboxRegistry.capabilityCount", { count: relatedCapabilities.length })
      ],
      icon: toolbox.permission === "write" ? "edit" as IconName : "eye-open" as IconName,
      kind: "toolbox" as const,
      state,
      status: i18n.t(`aipControl.toolboxRegistry.permission.${toolbox.permission}`),
      tags,
      title: toolbox.title
    };
    rows.push({ ...row, searchText: rowSearchText(row) });
  }

  for (const capability of runtime?.businessCapabilities?.filter((item) => item.toolboxes.length) ?? []) {
    const state = capabilityState(capability);
    const row = {
      id: capability.id,
      description: capabilitySummary(capability, i18n.locale),
      details: [
        capability.domain,
        i18n.t("aipControl.toolboxRegistry.toolboxCount", { count: capability.toolboxes.length }),
        i18n.t("aipControl.toolboxRegistry.toolCount", { count: capability.tools.length })
      ],
      icon: "projects" as IconName,
      kind: "capability" as const,
      state,
      status: i18n.t(`aipControl.runtime.status.${capability.status}`),
      tags: [capability.demoFit, ...capability.toolboxes, ...capability.tools, ...capability.actionTypes, ...capability.gaps],
      title: capabilityTitle(capability, i18n.locale)
    };
    rows.push({ ...row, searchText: rowSearchText(row) });
  }

  const missingReferences = [...new Set([
    ...(actions?.actionTypes ?? []).flatMap(actionToolboxes),
    ...(runtime?.businessCapabilities ?? []).flatMap((capability) => capability.toolboxes)
  ])].filter((toolboxId) => !(toolboxResponse?.toolboxes ?? []).some((toolbox) => toolbox.id === toolboxId));
  if (missingReferences.length) {
    const row = {
      id: "missing-toolbox-references",
      description: missingReferences.join(", "),
      details: [i18n.t("aipControl.toolboxRegistry.missingReferenceCount", { count: missingReferences.length })],
      icon: "issue" as IconName,
      kind: "governance" as const,
      state: "blocked" as const,
      status: i18n.t("aipControl.toolboxRegistry.missingReferences"),
      tags: missingReferences,
      title: i18n.t("aipControl.toolboxRegistry.missingReferences")
    };
    rows.push({ ...row, searchText: rowSearchText(row) });
  }

  return rows.sort((left, right) =>
    rowStateRank(left.state) - rowStateRank(right.state)
    || left.kind.localeCompare(right.kind)
    || left.title.localeCompare(right.title)
  );
}

function ToolboxPostureCard({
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
    <Card className={`aip-control-toolbox-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function buildToolboxRegistryCsv(rows: ToolboxRegistryRow[]): string {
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
