import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type {
  ActionType,
  ActionTypeRegistryResponse,
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  DataConnectionRegistryResponse,
  DataSource,
  LinkType,
  OntologyRegistryResponse,
  PlatformAuthSessionResponse,
  QueryPattern,
  RegistryObjectType,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse,
  SectionId
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type ObjectDatabaseFilter = "all" | "objectTypes" | "dataSources" | "actions" | "capabilities" | "attention";
type ObjectDatabaseState = "ready" | "attention" | "blocked";

type ObjectDatabaseRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: "objectType" | "dataSource" | "link" | "query" | "action" | "capability";
  searchText: string;
  state: ObjectDatabaseState;
  status: string;
  tags: string[];
  title: string;
};

type RegistryLoadResult<T> = {
  data: T | null;
  error: string | null;
};

function rowStateRank(state: ObjectDatabaseState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}

function stateIntent(state: ObjectDatabaseState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function sourceStatusIntent(status: DataSource["status"]): Intent {
  if (status === "ready") return Intent.SUCCESS;
  if (status === "partial") return Intent.WARNING;
  return Intent.DANGER;
}

function capabilityState(status: RuntimeBusinessCapability["status"]): ObjectDatabaseState {
  if (status === "blocked") return "blocked";
  if (status === "partial" || status === "planned") return "attention";
  return "ready";
}

function capabilityTitle(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.title, locale) ?? capability.id;
}

function capabilitySummary(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.summary, locale) ?? capability.id;
}

function objectTypeLabel(objectType: RegistryObjectType, locale: string): string {
  return objectType.name ?? localizedText(objectType.label, locale) ?? objectType.id;
}

function sourceLabel(source: DataSource, locale: string): string {
  return source.name ?? localizedText(source.label, locale) ?? source.id;
}

function linkLabel(link: LinkType, locale: string): string {
  return link.name ?? localizedText(link.label, locale) ?? link.id;
}

function queryLabel(query: QueryPattern, locale: string): string {
  return query.name ?? localizedText(query.label, locale) ?? query.id;
}

function localizedDescription(value: unknown, locale: string): string {
  return localizedText(value as Parameters<typeof localizedText>[0], locale) ?? "";
}

function addMapValue<T>(map: Map<string, T[]>, key: string, value: T): void {
  const existing = map.get(key) ?? [];
  existing.push(value);
  map.set(key, existing);
}

function actionObjectTypeIds(action: ActionType): string[] {
  return [...new Set([
    ...(action.objectTypes ?? []),
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? [])
  ].filter((id): id is string => Boolean(id)))];
}

function objectDatabaseSearchText(row: Omit<ObjectDatabaseRow, "searchText">): string {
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

async function optionalRegistry<T>(path: string, fallbackMessage: string): Promise<RegistryLoadResult<T>> {
  try {
    return { data: await apiGet<T>(path), error: null };
  } catch (error) {
    return {
      data: null,
      error: serviceAccountErrorMessage(error, fallbackMessage)
    };
  }
}

async function optionalProjectDataConnectionRegistry(
  projectId: string | null | undefined,
  fallbackMessage: string
): Promise<RegistryLoadResult<DataConnectionRegistryResponse>> {
  try {
    return { data: await loadProjectDataConnectionRegistry(projectId), error: null };
  } catch (error) {
    return {
      data: null,
      error: serviceAccountErrorMessage(error, fallbackMessage)
    };
  }
}

export function ControlPanelObjectDatabases({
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
  const [ontology, setOntology] = useState<OntologyRegistryResponse | null>(null);
  const [actions, setActions] = useState<ActionTypeRegistryResponse | null>(null);
  const [dataConnection, setDataConnection] = useState<DataConnectionRegistryResponse | null>(null);
  const [runtime, setRuntime] = useState<RuntimeCapabilitiesResponse | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ObjectDatabaseFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  async function loadObjectDatabases() {
    if (!canRead) return;
    setLoading(true);
    setErrors([]);
    try {
      const [ontologyResult, actionsResult, dataConnectionResult, runtimeResult, approvalsResult] = await Promise.all([
        optionalRegistry<OntologyRegistryResponse>(withProjectIdQuery("/api/ontology", projectId), i18n.t("aipControl.objectDatabases.ontologyLoadFailed")),
        optionalRegistry<ActionTypeRegistryResponse>(withProjectIdQuery("/api/action-types", projectId), i18n.t("aipControl.objectDatabases.actionsLoadFailed")),
        optionalProjectDataConnectionRegistry(projectId, i18n.t("aipControl.objectDatabases.dataConnectionLoadFailed")),
        optionalRegistry<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId), i18n.t("aipControl.objectDatabases.runtimeLoadFailed")),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "object-databases" })
      ]);
      setOntology(ontologyResult.data);
      setActions(actionsResult.data);
      setDataConnection(dataConnectionResult.data);
      setRuntime(runtimeResult.data);
      setApprovals(approvalsResult.items);
      setErrors([ontologyResult.error, actionsResult.error, dataConnectionResult.error, runtimeResult.error].filter((error): error is string => Boolean(error)));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadObjectDatabases();
  }, [canRead, projectId]);

  const rows = useMemo(() => objectDatabaseRows({
    actions,
    dataConnection,
    i18n,
    ontology,
    runtime
  }), [actions, dataConnection, i18n, ontology, runtime]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "objectTypes" && row.kind !== "objectType" && row.kind !== "link" && row.kind !== "query") return false;
      if (filter === "dataSources" && row.kind !== "dataSource") return false;
      if (filter === "actions" && row.kind !== "action") return false;
      if (filter === "capabilities" && row.kind !== "capability") return false;
      if (filter === "attention" && row.state === "ready") return false;
      return !normalizedQuery || row.searchText.includes(normalizedQuery);
    });
  }, [filter, query, rows]);

  const objectTypes = ontology?.objectTypes ?? [];
  const dataSources = ontology?.dataSources ?? [];
  const actionTypes = actions?.actionTypes ?? [];
  const capabilities = runtime?.businessCapabilities ?? [];
  const boundActions = actionTypes.filter((action) => actionObjectTypeIds(action).length > 0);
  const readySources = dataSources.filter((source) => source.status === "ready").length;
  const attentionRows = rows.filter((row) => row.state !== "ready").length;
  const latestGeneratedAt = ontology?.generatedAt ?? actions?.generatedAt ?? dataConnection?.generatedAt ?? runtime?.businessCapabilityValidation?.generatedAt;
  const filterOptions: Array<{ id: ObjectDatabaseFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.objectDatabases.filter.all"), count: rows.length },
    { id: "objectTypes", label: i18n.t("aipControl.objectDatabases.filter.objectTypes"), count: objectTypes.length + (ontology?.links.length ?? 0) + (ontology?.queryPatterns.length ?? 0) },
    { id: "dataSources", label: i18n.t("aipControl.objectDatabases.filter.dataSources"), count: dataSources.length },
    { id: "actions", label: i18n.t("aipControl.objectDatabases.filter.actions"), count: boundActions.length },
    { id: "capabilities", label: i18n.t("aipControl.objectDatabases.filter.capabilities"), count: capabilities.filter((capability) => capability.objectTypes.length || capability.dataSources.length).length },
    { id: "attention", label: i18n.t("aipControl.objectDatabases.filter.attention"), count: attentionRows }
  ];
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.objectDatabaseRowId)
    .filter((objectDatabaseRowId): objectDatabaseRowId is string => typeof objectDatabaseRowId === "string")), [approvals]);

  async function requestObjectDatabaseApproval(row: ObjectDatabaseRow) {
    if (!canRead || row.state === "ready" || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setErrors([]);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "object-databases",
        title: i18n.t("aipControl.objectDatabases.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.objectDatabases.approvalNotes", { state: i18n.t(`aipControl.objectDatabases.state.${row.state}`) })],
        payload: {
          objectDatabaseRowId: row.id,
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
      setMessage(i18n.t("aipControl.objectDatabases.approvalRequested"));
    } catch (approvalError) {
      setErrors([serviceAccountErrorMessage(approvalError, i18n.t("aipControl.objectDatabases.approvalRequestFailed"))]);
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function downloadObjectDatabaseCsv() {
    const csv = buildObjectDatabaseCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `object-databases-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.objectDatabases.title")}</h1>
            <p>{i18n.t("aipControl.objectDatabases.subtitle")}</p>
          </div>
          <div className="aip-control-object-actions">
            <Button icon="diagram-tree" onClick={() => onNavigate("ontology")}>
              {i18n.t("aipControl.objectDatabases.openOntology")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadObjectDatabases()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.objectDatabases.permissionTitle")}>
            {i18n.t("aipControl.objectDatabases.permissionDescription")}
          </Callout>
        ) : null}
        {errors.length ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.objectDatabases.partialErrorTitle")}>
            {errors.map((error) => <div key={error}>{error}</div>)}
          </Callout>
        ) : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.objectDatabases.metrics")}>
          <div><strong>{objectTypes.length}</strong><span>{i18n.t("aipControl.objectDatabases.objectTypes")}</span></div>
          <div><strong>{dataSources.length}</strong><span>{i18n.t("aipControl.objectDatabases.dataSources")}</span></div>
          <div><strong>{boundActions.length}</strong><span>{i18n.t("aipControl.objectDatabases.boundActions")}</span></div>
          <div><strong>{attentionRows}</strong><span>{i18n.t("aipControl.objectDatabases.needsAttention")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.objectDatabases.posture")}</h2>
              <p>{i18n.t("aipControl.objectDatabases.postureDescription")}</p>
            </div>
            <span>{latestGeneratedAt ? compactDateTimeLabel(latestGeneratedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-object-posture-grid">
            <ObjectPostureCard icon="database" label={i18n.t("aipControl.objectDatabases.graphDatabase")} value={ontology?.governance.graphDatabase ? i18n.t("common.yes") : i18n.t("common.no")} intent={ontology?.governance.graphDatabase ? Intent.SUCCESS : Intent.WARNING} />
            <ObjectPostureCard icon="git-branch" label={i18n.t("aipControl.objectDatabases.versionedDefinitions")} value={ontology?.governance.versionedDefinitions ? i18n.t("common.yes") : i18n.t("common.no")} intent={ontology?.governance.versionedDefinitions ? Intent.SUCCESS : Intent.WARNING} />
            <ObjectPostureCard icon="endorsed" label={i18n.t("aipControl.objectDatabases.approvalRequired")} value={ontology?.governance.approvalRequiredForChanges ? i18n.t("common.yes") : i18n.t("common.no")} intent={ontology?.governance.approvalRequiredForChanges ? Intent.SUCCESS : Intent.WARNING} />
            <ObjectPostureCard icon="folder-open" label={i18n.t("aipControl.objectDatabases.readySources")} value={`${readySources}/${dataSources.length}`} intent={readySources === dataSources.length ? Intent.SUCCESS : Intent.WARNING} />
            <ObjectPostureCard icon="exchange" label={i18n.t("aipControl.objectDatabases.connectionSources")} value={dataConnection?.summary.sources ?? 0} intent={dataConnection?.summary.blocked ? Intent.WARNING : Intent.SUCCESS} />
            <ObjectPostureCard icon="issue" label={i18n.t("aipControl.objectDatabases.registryGaps")} value={(ontology?.gaps.length ?? 0) + (actions?.gaps.length ?? 0) + (dataConnection?.gaps.length ?? 0)} intent={(ontology?.gaps.length ?? 0) || (actions?.gaps.length ?? 0) || (dataConnection?.gaps.length ?? 0) ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-object-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-object-search">
            <InputGroup
              id="control-panel-object-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.objectDatabases.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.objectDatabases.filterLabel")} labelFor="control-panel-object-filter">
            <HTMLSelect id="control-panel-object-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ObjectDatabaseFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadObjectDatabaseCsv}>
            {i18n.t("aipControl.objectDatabases.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.objectDatabases.objectMap")}</h2>
            <span>{i18n.t("aipControl.objectDatabases.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-object-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-object-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = row.state !== "ready";
                return (
                  <Card className="aip-control-object-row" key={`${row.kind}:${row.id}`}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <div>
                    <div className="aip-control-object-row-title">
                      <strong>{row.title}</strong>
                      <Tag intent={stateIntent(row.state)} minimal>{i18n.t(`aipControl.objectDatabases.state.${row.state}`)}</Tag>
                    </div>
                    <p>{row.description || i18n.t("common.notAvailable")}</p>
                    <div className="aip-control-object-details">
                      {row.details.map((detail) => <span key={detail}>{detail}</span>)}
                    </div>
                    <div className="aip-control-object-tags">
                      <Tag minimal>{i18n.t(`aipControl.objectDatabases.kind.${row.kind}`)}</Tag>
                      <Tag intent={stateIntent(row.state)} minimal>{row.status}</Tag>
                      {row.tags.slice(0, 8).map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
                    </div>
                  </div>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-object-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestObjectDatabaseApproval(row)}
                    >
                      {hasPendingApproval
                        ? i18n.t("aipControl.objectDatabases.approvalPending")
                        : i18n.t("aipControl.objectDatabases.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="database" title={i18n.t("aipControl.objectDatabases.empty")} description={i18n.t("aipControl.objectDatabases.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function objectDatabaseRows({
  actions,
  dataConnection,
  i18n,
  ontology,
  runtime
}: {
  actions: ActionTypeRegistryResponse | null;
  dataConnection: DataConnectionRegistryResponse | null;
  i18n: ReturnType<typeof useI18n>;
  ontology: OntologyRegistryResponse | null;
  runtime: RuntimeCapabilitiesResponse | null;
}): ObjectDatabaseRow[] {
  const actionTypes = actions?.actionTypes ?? [];
  const capabilities = runtime?.businessCapabilities ?? [];
  const actionsByObject = new Map<string, ActionType[]>();
  for (const action of actionTypes) {
    for (const objectTypeId of actionObjectTypeIds(action)) addMapValue(actionsByObject, objectTypeId, action);
  }
  const capabilitiesByObject = new Map<string, RuntimeBusinessCapability[]>();
  const capabilitiesBySource = new Map<string, RuntimeBusinessCapability[]>();
  for (const capability of capabilities) {
    for (const objectTypeId of capability.objectTypes) addMapValue(capabilitiesByObject, objectTypeId, capability);
    for (const sourceId of capability.dataSources) addMapValue(capabilitiesBySource, sourceId, capability);
  }
  const connectionSourcesByOntologySource = new Map<string, string[]>();
  for (const source of dataConnection?.sources ?? []) {
    for (const sourceId of source.ontologyDataSources ?? []) {
      addMapValue(connectionSourcesByOntologySource, sourceId, source.name || source.id);
    }
  }
  for (const source of dataConnection?.sourceInstances ?? []) {
    for (const sourceId of source.ontologyDataSources ?? []) {
      addMapValue(connectionSourcesByOntologySource, sourceId, source.sourceName || source.instanceId);
    }
  }

  const rows: ObjectDatabaseRow[] = [];
  for (const objectType of ontology?.objectTypes ?? []) {
    const relatedActions = actionsByObject.get(objectType.id) ?? [];
    const relatedCapabilities = capabilitiesByObject.get(objectType.id) ?? [];
    const state: ObjectDatabaseState = !objectType.primaryKey || !objectType.properties.length
      ? "blocked"
      : objectType.dataSources.length && relatedActions.length
        ? "ready"
        : "attention";
    const row = {
      id: objectType.id,
      description: localizedDescription(objectType.description, i18n.locale),
      details: [
        i18n.t("aipControl.objectDatabases.propertyCount", { count: objectType.properties.length }),
        i18n.t("aipControl.objectDatabases.dataSourceCount", { count: objectType.dataSources.length }),
        i18n.t("aipControl.objectDatabases.actionCount", { count: relatedActions.length }),
        i18n.t("aipControl.objectDatabases.capabilityCount", { count: relatedCapabilities.length })
      ],
      icon: "cube" as IconName,
      kind: "objectType" as const,
      state,
      status: objectType.category || i18n.t("aipControl.objectDatabases.objectType"),
      tags: [
        objectType.primaryKey ? `pk:${objectType.primaryKey}` : i18n.t("aipControl.objectDatabases.missingPrimaryKey"),
        objectType.displayField ? `display:${objectType.displayField}` : i18n.t("aipControl.objectDatabases.missingDisplayField"),
        ...objectType.dataSources,
        ...relatedActions.map((action) => action.id),
        ...relatedCapabilities.map((capability) => capability.id)
      ],
      title: objectTypeLabel(objectType, i18n.locale)
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  for (const source of ontology?.dataSources ?? []) {
    const relatedConnections = connectionSourcesByOntologySource.get(source.id) ?? [];
    const relatedCapabilities = capabilitiesBySource.get(source.id) ?? [];
    const state: ObjectDatabaseState = source.status === "ready" ? "ready" : source.status === "partial" ? "attention" : "blocked";
    const row = {
      id: source.id,
      description: localizedDescription(source.description, i18n.locale),
      details: [
        i18n.t("aipControl.objectDatabases.connectionCount", { count: relatedConnections.length }),
        i18n.t("aipControl.objectDatabases.capabilityCount", { count: relatedCapabilities.length }),
        i18n.t("aipControl.objectDatabases.evidenceCount", { count: source.evidence.length })
      ],
      icon: "database" as IconName,
      kind: "dataSource" as const,
      state,
      status: i18n.t(`aipControl.objectDatabases.sourceStatus.${source.status}`),
      tags: [source.kind, ...source.evidence, ...relatedConnections, ...relatedCapabilities.map((capability) => capability.id)],
      title: sourceLabel(source, i18n.locale)
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  for (const link of ontology?.links ?? []) {
    const state: ObjectDatabaseState = link.implemented ? "ready" : "attention";
    const row = {
      id: link.id,
      description: localizedDescription(link.description, i18n.locale),
      details: [
        `${link.from} -> ${link.to}`,
        link.cardinality,
        i18n.t("aipControl.objectDatabases.dataSourceCount", { count: link.dataSources.length })
      ],
      icon: "data-lineage" as IconName,
      kind: "link" as const,
      state,
      status: link.implemented ? i18n.t("aipControl.objectDatabases.implemented") : i18n.t("aipControl.objectDatabases.notImplemented"),
      tags: [link.from, link.to, ...link.dataSources, ...link.resolverTools],
      title: linkLabel(link, i18n.locale)
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  for (const pattern of ontology?.queryPatterns ?? []) {
    const state: ObjectDatabaseState = pattern.status === "ready" ? "ready" : pattern.status === "partial" ? "attention" : "blocked";
    const row = {
      id: pattern.id,
      description: localizedDescription(pattern.description, i18n.locale),
      details: [
        i18n.t("aipControl.objectDatabases.startTypeCount", { count: pattern.startTypes.length }),
        i18n.t("aipControl.objectDatabases.linkCount", { count: pattern.traverses.length }),
        i18n.t("aipControl.objectDatabases.toolCount", { count: pattern.tools.length })
      ],
      icon: "search-template" as IconName,
      kind: "query" as const,
      state,
      status: i18n.t(`aipControl.objectDatabases.sourceStatus.${pattern.status}`),
      tags: [...pattern.startTypes, ...pattern.traverses, ...pattern.tools, ...pattern.scenarioIds],
      title: queryLabel(pattern, i18n.locale)
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  for (const action of actionTypes.filter((item) => actionObjectTypeIds(item).length > 0)) {
    const state: ObjectDatabaseState = action.executionMode === "blocked" ? "blocked" : action.approvalRequired || !action.executor?.supported ? "attention" : "ready";
    const row = {
      id: action.id,
      description: action.description,
      details: [
        action.operation,
        action.executionMode,
        i18n.t("aipControl.objectDatabases.objectTypeCount", { count: actionObjectTypeIds(action).length })
      ],
      icon: "tick" as IconName,
      kind: "action" as const,
      state,
      status: action.approvalRequired ? i18n.t("aipControl.objectDatabases.approvalRequired") : action.riskLevel,
      tags: [action.riskLevel, ...actionObjectTypeIds(action), ...action.requiredToolboxes, ...action.guardrails],
      title: action.name ?? action.title ?? action.id
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  for (const capability of capabilities.filter((item) => item.objectTypes.length || item.dataSources.length)) {
    const state = capabilityState(capability.status);
    const row = {
      id: capability.id,
      description: capabilitySummary(capability, i18n.locale),
      details: [
        capability.domain,
        i18n.t("aipControl.objectDatabases.objectTypeCount", { count: capability.objectTypes.length }),
        i18n.t("aipControl.objectDatabases.dataSourceCount", { count: capability.dataSources.length })
      ],
      icon: "projects" as IconName,
      kind: "capability" as const,
      state,
      status: i18n.t(`aipControl.runtime.status.${capability.status}`),
      tags: [capability.demoFit, ...capability.objectTypes, ...capability.dataSources, ...capability.actionTypes, ...capability.gaps],
      title: capabilityTitle(capability, i18n.locale)
    };
    rows.push({ ...row, searchText: objectDatabaseSearchText(row) });
  }

  return rows.sort((left, right) =>
    rowStateRank(left.state) - rowStateRank(right.state)
    || left.kind.localeCompare(right.kind)
    || left.title.localeCompare(right.title)
  );
}

function ObjectPostureCard({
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
    <Card className={`aip-control-object-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function buildObjectDatabaseCsv(rows: ObjectDatabaseRow[]): string {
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
