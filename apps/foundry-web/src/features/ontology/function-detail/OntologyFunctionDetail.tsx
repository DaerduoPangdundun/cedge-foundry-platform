import { Button, Callout, HTMLSelect, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet, apiPatch, apiPost } from "../../../shared/api";
import { EmptyState } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { MCP_LOGIC_PUBLICATION_SURFACE } from "../../../shared/types";
import type { FunctionDetailTab, LogicFunctionAlertSubscriptionRecord, LogicFunctionDefinition, LogicFunctionMonitorRecord, LogicFunctionMonitoringAlertRecord, LogicFunctionMonitoringResponse, LogicFunctionMonitoringSummary, LogicFunctionMonitorsResponse, LogicFunctionMonitorUpsertRequest, LogicFunctionResponse, LogicFunctionRunRecord, LogicFunctionVersionRecord, LogicFunctionVersionsResponse, LogicParameterDefinition, LogicPublicationSurface, LogicRunsResponse, ObjectType, SectionId } from "../../../shared/types";
import { functionHasMcpServerSurface, localizedLogicText } from "../../../shared/ontology-function-model";
import {
  FunctionConfigurationTab,
  functionRuntimeConfigurationForm,
  functionRuntimeConfigurationPayload,
  versionDefinition,
  type FunctionRuntimeConfigurationForm
} from "./FunctionVersionConfigurationPanels";
import {
  functionDefinitionPreview,
  functionDailyMetrics,
  functionMonitoringDailyMetrics,
  functionObjectTypeBindings,
  functionOverviewSource,
  functionPublishedAt,
  functionUsageForVersion
} from "./FunctionOverviewModel";
import { FunctionObservabilityTab } from "./FunctionObservabilityPanel";
import { FunctionPerformanceTab } from "./FunctionPerformancePanel";
import { FunctionDeploymentPanel } from "./FunctionDeploymentPanel";
import "../object-detail/ObjectTypeDetail.css";
import "./OntologyFunctionDetail.css";

export function OntologyFunctionDetail({
  activeTab,
  definition,
  projectId: workspaceProjectId,
  objectTypes,
  onTabChange,
  onOpenObjectType,
  onNavigate,
  onRefresh
}: {
  activeTab: FunctionDetailTab;
  definition: LogicFunctionDefinition;
  objectTypes: ObjectType[];
  projectId: string | null;
  onTabChange: (tab: FunctionDetailTab) => void;
  onOpenObjectType: (objectType: ObjectType) => void;
  onNavigate: (section: SectionId) => void;
  onRefresh: () => void | Promise<void>;
}) {
  const previousDefinitionId = useRef(definition.id);
  const i18n = useI18n();
  const [mcpUpdating, setMcpUpdating] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [runtimeUpdating, setRuntimeUpdating] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [runtimeVersion, setRuntimeVersion] = useState(definition.version);
  const [loadedVersions, setVersions] = useState<LogicFunctionVersionRecord[]>([]);
  const [versionLoadError, setVersionLoadError] = useState<string | null>(null);
  const [monitoring, setMonitoring] = useState<LogicFunctionMonitoringSummary | null>(null);
  const [monitoringLoading, setMonitoringLoading] = useState(false);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);
  const [monitoringDays, setMonitoringDays] = useState(7);
  const [runs, setRuns] = useState<LogicFunctionRunRecord[]>([]);
  const [monitors, setMonitors] = useState<LogicFunctionMonitorRecord[]>([]);
  const [monitoringAlerts, setMonitoringAlerts] = useState<LogicFunctionMonitoringAlertRecord[]>([]);
  const [monitoringSubscriptions, setMonitoringSubscriptions] = useState<LogicFunctionAlertSubscriptionRecord[]>([]);
  const [monitorMutationPending, setMonitorMutationPending] = useState(false);
  const [monitorRefreshNonce, setMonitorRefreshNonce] = useState(0);
  const [runtimeForm, setRuntimeForm] = useState<FunctionRuntimeConfigurationForm>(() =>
    functionRuntimeConfigurationForm(definition)
  );
  const versions = useMemo(() => loadedVersions.filter(record => record.functionId === definition.id
    && record.definition.projectBinding?.projectId === definition.projectBinding?.projectId
    && record.definition.projectBinding?.resourceId === definition.projectBinding?.resourceId),
  [loadedVersions, definition.id, definition.projectBinding?.projectId, definition.projectBinding?.resourceId]);
  const viewedDefinition = versionDefinition(definition, versions, runtimeVersion);
  const description = localizedLogicText(viewedDefinition.description, i18n, i18n.t("detail.noDescription"));
  const publication = viewedDefinition.publication;
  const objectTypeIds = publication?.objectTypeIds.length ? publication.objectTypeIds : viewedDefinition.ontologyBinding.objectTypeIds;
  const surfaces = publication?.surfaces ?? [];
  const projectId = definition.projectBinding?.projectId ?? workspaceProjectId ?? undefined;
  const versionNavigationTarget = typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>("[data-ontology-function-version-navigation-slot]");
  const versionOptions = [
    ...versions,
    ...(versions.some((record) => record.version === definition.version)
      ? []
      : [{
          functionId: definition.id,
          familyId: definition.familyId ?? definition.id,
          version: definition.version,
          definition,
          publishedAt: definition.updatedAt,
          publishedBy: ""
        }])
  ].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
  const versionNavigation = (
    <div className="ontology-function-version-navigation">
      <HTMLSelect
        aria-label={i18n.t("ontology.functionVersionLabel")}
        fill
        value={runtimeVersion}
        onChange={(event) => setRuntimeVersion(event.currentTarget.value)}
      >
        {versionOptions.map((record) => (
          <option key={`${record.functionId}@${record.version}`} value={record.version}>
            {record.version}{record.version === definition.version ? ` - ${i18n.t("logic.latest")}` : ""}
          </option>
        ))}
      </HTMLSelect>
      {versionLoadError ? (
        <small className="ontology-function-version-navigation__error">{versionLoadError}</small>
      ) : null}
    </div>
  );

  useEffect(() => {
    if (previousDefinitionId.current === definition.id) return;
    previousDefinitionId.current = definition.id;
    onTabChange("overview");
  }, [definition.id]);

  useEffect(() => {
    setRuntimeVersion(definition.version);
    setRuntimeForm(functionRuntimeConfigurationForm(definition));
    setRuntimeError(null);
  }, [definition.id]);

  useEffect(() => {
    setRuntimeForm(functionRuntimeConfigurationForm(
      versionDefinition(definition, versions, runtimeVersion)
    ));
    setRuntimeError(null);
  }, [definition.runtimeConfiguration, runtimeVersion, versions]);

  useEffect(() => {
    const controller = new AbortController();
    setVersionLoadError(null);
    void apiGet<LogicFunctionVersionsResponse>(
      `${logicFunctionVersionsPath(definition)}${logicFunctionProjectQuery(definition, projectId)}`,
      { signal: controller.signal }
    ).then((response) => {
      if (!controller.signal.aborted) setVersions(response.versions);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setVersionLoadError(error instanceof Error ? error.message : String(error));
      }
    });
    return () => controller.abort();
  }, [definition.id, definition.projectBinding?.resourceId, projectId]);

  useEffect(() => {
    if (activeTab !== "overview" && activeTab !== "observability" && activeTab !== "performance") return;
    const controller = new AbortController();
    setMonitoringLoading(true);
    setMonitoringError(null);
    void Promise.allSettled([
      apiGet<LogicFunctionMonitoringResponse>(
        `${logicFunctionMonitoringPath(definition)}${logicFunctionMonitoringQuery(definition, projectId, monitoringDays)}`,
        { signal: controller.signal }
      ),
      apiGet<LogicFunctionMonitorsResponse>(
        `${logicFunctionMonitorsPath(definition)}${logicFunctionProjectQuery(definition, projectId)}`,
        { signal: controller.signal }
      ),
      apiGet<LogicRunsResponse>(
        `/api/logic/runs${logicFunctionRunsQuery(definition, projectId, 20)}`,
        { signal: controller.signal }
      )
    ]).then(([metricsResult, monitorsResult, runsResult]) => {
      if (controller.signal.aborted) return;
      const warnings: string[] = [];
      if (metricsResult.status === "fulfilled") {
        setMonitoring(metricsResult.value.monitoring);
      } else {
        setMonitoring(null);
        warnings.push(i18n.t("ontology.functionMetricsLoadFailed"));
      }
      if (monitorsResult.status === "fulfilled") {
        setMonitors(monitorsResult.value.monitors);
        setMonitoringAlerts(monitorsResult.value.alerts);
        setMonitoringSubscriptions(monitorsResult.value.subscriptions ?? []);
      } else {
        setMonitors([]);
        setMonitoringAlerts([]);
        setMonitoringSubscriptions([]);
        warnings.push(i18n.t("ontology.functionMonitorsLoadFailed"));
      }
      if (runsResult.status === "fulfilled") {
        setRuns(runsResult.value.runs);
      } else {
        setRuns([]);
        warnings.push(i18n.t("ontology.functionRunsLoadFailed"));
      }
      setMonitoringError(warnings.length ? warnings.join(" ") : null);
    }).finally(() => {
      if (!controller.signal.aborted) setMonitoringLoading(false);
    });
    return () => controller.abort();
  }, [activeTab, definition.id, definition.projectBinding?.resourceId, i18n, monitorRefreshNonce, monitoringDays, projectId]);

  async function createFunctionMonitor(request: LogicFunctionMonitorUpsertRequest): Promise<void> {
    setMonitorMutationPending(true);
    setMonitoringError(null);
    try {
      await apiPost(
        `${logicFunctionMonitorsPath(definition)}${logicFunctionProjectQuery(definition, projectId)}`,
        request
      );
      setMonitorRefreshNonce((current) => current + 1);
    } catch (error) {
      setMonitoringError(error instanceof Error ? error.message : String(error));
    } finally {
      setMonitorMutationPending(false);
    }
  }

  async function reconcileFunctionMonitors(): Promise<void> {
    setMonitorMutationPending(true);
    setMonitoringError(null);
    try {
      const response = await apiPost<LogicFunctionMonitorsResponse>(
        `${logicFunctionMonitoringReconcilePath(definition)}${logicFunctionProjectQuery(definition, projectId)}`
      );
      setMonitors(response.monitors);
      setMonitoringAlerts(response.alerts);
      setMonitorRefreshNonce((current) => current + 1);
    } catch (error) {
      setMonitoringError(error instanceof Error ? error.message : String(error));
    } finally {
      setMonitorMutationPending(false);
    }
  }

  async function toggleFunctionMonitorSubscription(monitorId: string, enabled: boolean): Promise<void> {
    setMonitorMutationPending(true);
    setMonitoringError(null);
    try {
      await apiPost(
        `${logicFunctionMonitoringSubscriptionsPath(definition)}${logicFunctionProjectQuery(definition, projectId)}`,
        {
          functionId: definition.id,
          monitorId,
          enabled,
          minimumSeverity: "warning",
          notifyOn: ["opened", "resolved"]
        }
      );
      setMonitorRefreshNonce((current) => current + 1);
    } catch (error) {
      setMonitoringError(error instanceof Error ? error.message : String(error));
    } finally {
      setMonitorMutationPending(false);
    }
  }

  async function toggleMcpServer(nextEnabled: boolean): Promise<void> {
    setMcpError(null);
    setMcpUpdating(true);
    try {
      await apiPatch<LogicFunctionResponse>(
        `${logicFunctionPublicationSurfacesPath(definition)}${logicFunctionProjectQuery(definition, projectId)}`,
        { surfaces: functionPublicationSurfacesWithMcp(definition, nextEnabled) }
      );
      await Promise.resolve(onRefresh());
    } catch (error) {
      setMcpError(error instanceof Error ? error.message : i18n.t("ontology.functionMcpUpdateFailed"));
    } finally {
      setMcpUpdating(false);
    }
  }

  function updateRuntimeForm(field: keyof FunctionRuntimeConfigurationForm, value: string): void {
    setRuntimeForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRuntimeConfiguration(): Promise<void> {
    setRuntimeError(null);
    setRuntimeUpdating(true);
    try {
      const selectedDefinition = versionDefinition(definition, versions, runtimeVersion);
      const persistedVersion = versions.some((record) => record.version === runtimeVersion);
      const response = await apiPatch<LogicFunctionResponse>(
        `${logicFunctionRuntimeConfigurationPath(
          definition,
          persistedVersion ? runtimeVersion : undefined
        )}${logicFunctionProjectQuery(definition, projectId)}`,
        functionRuntimeConfigurationPayload(runtimeForm, selectedDefinition)
      );
      if (persistedVersion) {
        setVersions((current) => current.map((record) => record.functionId === definition.id && record.version === runtimeVersion ? {
          ...record,
          definition: response.function,
          runtimeConfiguration: response.function.runtimeConfiguration
        } : record));
      }
      if (runtimeVersion === definition.version) {
        await Promise.resolve(onRefresh());
      }
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : i18n.t("ontology.functionRuntimeConfigurationUpdateFailed"));
    } finally {
      setRuntimeUpdating(false);
    }
  }

  return (
    <>
      {versionNavigationTarget ? createPortal(versionNavigation, versionNavigationTarget) : null}
      <section className="object-detail-main ontology-function-detail-main">
      {activeTab === "overview" ? (
        <FunctionOverviewTab
          definition={viewedDefinition}
          description={description}
          error={monitoringError}
          loading={monitoringLoading}
          monitoring={monitoring}
          monitoringDays={monitoringDays}
          objectTypeIds={objectTypeIds}
          objectTypes={objectTypes}
          projectId={projectId}
          runs={runs}
          versions={versions}
          onNavigate={onNavigate}
          onOpenObjectType={onOpenObjectType}
          onMonitoringDaysChange={setMonitoringDays}
          onOpenObservability={() => onTabChange("observability")}
          onRefreshMonitoring={() => setMonitorRefreshNonce((current) => current + 1)}
        />
      ) : null}

      {activeTab === "observability" ? (
        <FunctionObservabilityTab
          alerts={monitoringAlerts}
          definition={viewedDefinition}
          error={monitoringError}
          loading={monitoringLoading}
          monitors={monitors}
          projectId={projectId}
          subscriptions={monitoringSubscriptions}
          monitoring={monitoring}
          mutating={monitorMutationPending}
          onCreate={(request) => void createFunctionMonitor(request)}
          onReconcile={() => void reconcileFunctionMonitors()}
          onToggleSubscription={(monitorId, enabled) => void toggleFunctionMonitorSubscription(monitorId, enabled)}
        />
      ) : null}

      {activeTab === "performance" ? (
        <FunctionPerformanceTab definition={viewedDefinition} runs={runs} />
      ) : null}

      {activeTab === "configuration" ? (
        <>
          <FunctionConfigurationTab
            definition={viewedDefinition}
            error={runtimeError}
            form={runtimeForm}
            saving={runtimeUpdating}
            onSave={() => void saveRuntimeConfiguration()}
            onUpdate={updateRuntimeForm}
          />
          {viewedDefinition.runtime?.deployment === "deployed" ? (
            <div className="detail-body ontology-function-configuration-body">
              <FunctionDeploymentPanel
                definition={viewedDefinition}
                projectId={projectId}
              />
            </div>
          ) : null}
        </>
      ) : null}

      {activeTab === "publication" ? (
        <FunctionPublicationTab
          definition={viewedDefinition}
          error={mcpError}
          surfaces={surfaces}
          updating={mcpUpdating}
          onToggleMcp={(enabled) => void toggleMcpServer(enabled)}
        />
      ) : null}

      </section>
    </>
  );
}

function FunctionOverviewTab({
  definition,
  description,
  error,
  loading,
  monitoring,
  monitoringDays,
  objectTypeIds,
  objectTypes,
  projectId,
  runs,
  versions,
  onNavigate,
  onOpenObjectType,
  onMonitoringDaysChange,
  onOpenObservability,
  onRefreshMonitoring
}: {
  definition: LogicFunctionDefinition;
  description: string;
  error: string | null;
  loading: boolean;
  monitoring: LogicFunctionMonitoringSummary | null;
  monitoringDays: number;
  objectTypeIds: string[];
  objectTypes: ObjectType[];
  projectId?: string;
  runs: LogicFunctionRunRecord[];
  versions: LogicFunctionVersionRecord[];
  onNavigate: (section: SectionId) => void;
  onOpenObjectType: (objectType: ObjectType) => void;
  onMonitoringDaysChange: (days: number) => void;
  onOpenObservability: () => void;
  onRefreshMonitoring: () => void;
}) {
  const i18n = useI18n();
  const [showRunHistory, setShowRunHistory] = useState(false);
  const sourceBranch = versions.find(record => record.version === definition.version)?.branch?.branchName;
  const source = functionOverviewSource(definition, projectId, sourceBranch);
  const preview = functionDefinitionPreview(definition);
  const displayName = localizedLogicText(definition.title, i18n, definition.id);
  const publishedAt = functionPublishedAt(definition, versions);
  const selectedUsage = functionUsageForVersion(monitoring, definition.version);
  const objectTypeBindings = functionObjectTypeBindings(objectTypeIds, objectTypes, i18n.locale);
  const monitoringDaily = selectedUsage?.daily ?? monitoring?.daily;
  const dailyMetrics = monitoringDaily
    ? functionMonitoringDailyMetrics(monitoringDaily, monitoringDays)
    : functionDailyMetrics(runs, definition.id, monitoringDays);
  const maxRuns = Math.max(1, ...dailyMetrics.map((metric) => metric.runs));
  const maxDuration = Math.max(1, ...dailyMetrics.map((metric) => metric.durationP95Ms ?? 0));
  const durationPoints = dailyMetrics.map((metric, index) => {
    const x = dailyMetrics.length === 1 ? 0 : (index / (dailyMetrics.length - 1)) * 700;
    const y = 150 - ((metric.durationP95Ms ?? 0) / maxDuration) * 140;
    return `${x},${y}`;
  }).join(" ");
  const recentRuns = runs
    .filter((run) => run.functionId === definition.id)
    .filter((run) => new Date(run.startedAt).getTime() >= Date.now() - monitoringDays * 24 * 60 * 60 * 1000)
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
    .slice(0, 20);
  const sourceActionLabel = source.kind === "code_repository"
    ? i18n.t("ontology.functionOpenInCodeRepositories")
    : source.kind === "sql_studio"
      ? i18n.t("sqlStudio.openInStudio")
      : i18n.t("ontology.functionOpenInAipLogic");
  const openSource = () => {
    if (source.href) window.location.assign(source.href);
    else if (source.targetSection) onNavigate(source.targetSection);
  };
  const visible = definition.visibility === "visible";
  return (
    <div className="ontology-function-official-overview">
      <div className="ontology-function-readonly-banner">
        <span>
          <Icon icon="eye-open" />
          {!source.targetSection ? i18n.t("ontology.functionSourceUnavailableDescription")
            : source.kind === "sql_studio" ? i18n.t("sqlStudio.publishedSource.detailDescription")
            : source.kind === "aip_logic" ? i18n.t("logic.publishedSource.detailDescription")
            : i18n.t("ontology.functionReadonlyDescription")}
        </span>
        {source.targetSection ? (
          <Button
            minimal
            rightIcon="arrow-top-right"
            text={sourceActionLabel}
            onClick={openSource}
          />
        ) : null}
      </div>

      <div className="ontology-function-official-content">
        <section className="ontology-function-official-card ontology-function-official-summary">
          <div className="ontology-function-official-summary__main">
            <dl>
              <div>
                <dt>{i18n.t("table.name")}</dt>
                <dd><strong>{displayName}</strong></dd>
              </div>
              {definition.apiName ? (
                <div>
                  <dt>{i18n.t("detail.apiName")}</dt>
                  <dd><strong>{definition.apiName}</strong></dd>
                </div>
              ) : null}
              <div>
                <dt>{i18n.t("ontology.functionDocumentation")}</dt>
                <dd className={description === i18n.t("detail.noDescription") ? "placeholder" : undefined}>
                  {description}
                </dd>
              </div>
            </dl>
          </div>
          <aside className="ontology-function-official-summary__aside">
            <dl>
              <div>
                <dt>{i18n.t("ontology.functionVisibility")}</dt>
                <dd><Tag minimal intent={visible ? "primary" : "none"} icon={visible ? "eye-open" : "eye-off"}>{visible ? i18n.status("visible") : i18n.status(definition.visibility ?? "unknown")}</Tag></dd>
              </div>
              <div>
                <dt>{i18n.t("ontology.functionType")}</dt>
                <dd>{displayToken(definition.runtime?.kind ?? source.kind)}</dd>
              </div>
              <div>
                <dt>{publishedAt ? i18n.t("ontology.functionPublishedDate") : i18n.t("table.updated")}</dt>
                <dd>{formatDate(publishedAt ?? definition.updatedAt, i18n.locale)}</dd>
              </div>
            </dl>
            <button
              className="ontology-function-source-reference"
              disabled={!source.targetSection}
              onClick={openSource}
              type="button"
            >
              <Icon icon={source.kind === "code_repository" ? "code" : source.kind === "sql_studio" ? "database" : "diagram-tree"} />
              <span>
                <strong>{source.label}</strong>
                <small>{source.filePath ?? source.detail ?? displayToken(source.kind)}</small>
              </span>
            </button>
            {source.kind === "code_repository" && source.className ? (
              <dl>
                <div>
                  <dt>{i18n.t("ontology.functionClassName")}</dt>
                  <dd>{source.className}</dd>
                </div>
              </dl>
            ) : null}
          </aside>
          <footer>
            <strong>{i18n.t("actionTypeDraft.rid")}</strong>
            <span>{definition.rid ?? definition.projectBinding?.resourceId ?? i18n.t("common.notAvailable")}</span>
          </footer>
        </section>

        <section className="ontology-function-official-card">
          <header>
            <strong>{preview.sourceBacked ? i18n.t("ontology.functionCodePreview") : i18n.t("ontology.functionDefinitionPreview")}</strong>
            <Tag minimal>{displayToken(preview.language)}</Tag>
            {source.targetSection ? (
              <Button minimal small rightIcon="arrow-top-right" text={sourceActionLabel} onClick={openSource} />
            ) : null}
          </header>
          <pre className="ontology-function-code-preview"><code>{preview.content}</code></pre>
        </section>

        <FunctionContractTable
          title={i18n.t("ontology.functionInputsLabel")}
          parameters={definition.inputs}
        />

        <FunctionContractTable
          title={i18n.t("ontology.functionOutputsLabel")}
          parameters={definition.outputs}
        />

        {objectTypeIds.length ? (
          <section className="ontology-function-official-card">
            <header>
              <strong>{i18n.t("ontology.functionObjectTypeBindings")}</strong>
              <Tag minimal>{i18n.number(objectTypeIds.length)}</Tag>
            </header>
            <div className="ontology-function-binding-tags">
              {objectTypeBindings.map((binding) => binding.objectType ? (
                <button
                  className="ontology-function-binding-target"
                  key={binding.id}
                  type="button"
                  onClick={() => onOpenObjectType(binding.objectType!)}
                >
                  <Icon icon="cube" />
                  <span>{binding.label}</span>
                  <code>{binding.id}</code>
                </button>
              ) : (
                <Tag key={binding.id} minimal icon="cube">{binding.id}</Tag>
              ))}
            </div>
          </section>
        ) : null}

        <section className="ontology-function-official-card ontology-function-usage-history">
          <header>
            <strong>{i18n.t("ontology.functionUsageHistory")}</strong>
            <span className="ontology-function-usage-bindings">
              <Tag minimal icon="endorsed">{i18n.t("detail.actions")} {i18n.number(definition.actionBindings.length)}</Tag>
              <Tag minimal icon="build">{i18n.t("toolboxes.title")} {i18n.number(definition.toolBindings.length)}</Tag>
              <Tag minimal icon="tick-circle">{i18n.t("logic.tabEvals")} {i18n.number(definition.evalSuiteIds.length)}</Tag>
            </span>
          </header>
          <div className="ontology-function-usage-source-row">
            <Icon icon={source.kind === "code_repository" ? "code" : source.kind === "sql_studio" ? "database" : "diagram-tree"} />
            <span>
              <strong>{source.label}</strong>
              <small>{source.detail ?? source.filePath ?? displayToken(source.kind)}</small>
            </span>
            <Tag minimal>{definition.version}</Tag>
          </div>
        </section>

        <section className="ontology-function-official-card ontology-function-metrics">
          <header>
            <strong>{i18n.t("ontology.functionMetrics")}</strong>
            <HTMLSelect
              value={monitoringDays}
              onChange={(event) => onMonitoringDaysChange(Number(event.currentTarget.value))}
            >
              <option value={7}>{i18n.t("ontology.functionPastWeek")}</option>
              <option value={30}>{i18n.t("ontology.functionPastThirtyDays")}</option>
            </HTMLSelect>
            <Button
              outlined
              rightIcon="arrow-top-right"
              text={i18n.t("ontology.functionRunHistory")}
              onClick={() => setShowRunHistory((current) => !current)}
            />
            <Button
              aria-label={i18n.t("common.refresh")}
              icon="refresh"
              minimal
              onClick={onRefreshMonitoring}
            />
          </header>
          {loading ? <EmptyState title={i18n.t("common.loading")} description="" /> : null}
          {!loading && error ? (
            <Callout intent="warning" title={i18n.t("ontology.functionMonitoringLoadWarning")}>
              {error}
            </Callout>
          ) : null}
          {!loading && monitoring ? (
            <>
              <div className="ontology-function-metric-summary">
                <Tag minimal intent="success">{i18n.t("ontology.functionMonitoringRuns")}: {i18n.number(selectedUsage?.runs ?? monitoring.runs)}</Tag>
                <Tag minimal intent={(selectedUsage?.failures ?? monitoring.failures) ? "danger" : "success"}>
                  {i18n.t("ontology.functionMonitoringFailures")}: {i18n.number(selectedUsage?.failures ?? monitoring.failures)}
                </Tag>
                <Tag minimal>{i18n.t("ontology.functionMonitoringP95")}: {
                  (selectedUsage?.durationP95Ms ?? monitoring.durationP95Ms) === undefined
                    ? i18n.t("common.notAvailable")
                    : `${i18n.number(selectedUsage?.durationP95Ms ?? monitoring.durationP95Ms ?? 0)} ms`
                }</Tag>
              </div>
              <div className="ontology-function-metric-section">
                <h4>{i18n.t("ontology.functionExecutions")}</h4>
                <div className="ontology-function-execution-chart">
                  {dailyMetrics.map((metric) => (
                    <div className="ontology-function-execution-column" key={metric.date}>
                      <div className="ontology-function-execution-bars">
                        <span
                          className="is-success"
                          style={{ height: `${(metric.successes / maxRuns) * 100}%` }}
                          title={`${i18n.t("status.completed")}: ${metric.successes}`}
                        />
                        <span
                          className="is-failure"
                          style={{ height: `${(metric.failures / maxRuns) * 100}%` }}
                          title={`${i18n.status("failed")}: ${metric.failures}`}
                        />
                      </div>
                      <small>{metric.date.slice(5)}</small>
                    </div>
                  ))}
                </div>
              </div>
              <div className="ontology-function-metric-section">
                <h4>{i18n.t("ontology.functionMonitoringP95")}</h4>
                <svg className="ontology-function-duration-chart" viewBox="0 0 700 160" preserveAspectRatio="none" role="img" aria-label={i18n.t("ontology.functionMonitoringP95")}>
                  <line x1="0" x2="700" y1="150" y2="150" />
                  <polyline points={durationPoints} />
                </svg>
              </div>
              {showRunHistory ? (
                <HTMLTable compact striped className="ontology-function-run-history-table">
                  <thead>
                    <tr>
                      <th>{i18n.t("table.status")}</th>
                      <th>{i18n.t("ontology.functionVersionLabel")}</th>
                      <th>{i18n.t("ontology.functionStartedAt")}</th>
                      <th>{i18n.t("ontology.functionMonitoringP95")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentRuns.map((run) => (
                      <tr key={run.runId}>
                        <td><Tag minimal intent={run.status === "completed" ? "success" : "danger"}>{i18n.status(run.status)}</Tag></td>
                        <td>{run.functionVersion ?? i18n.t("common.notAvailable")}</td>
                        <td>{formatDate(run.startedAt, i18n.locale)}</td>
                        <td>{formatRunDuration(run, i18n)}</td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              ) : null}
            </>
          ) : null}
          {!loading && monitoring && !monitoring.runs ? (
            <EmptyState title={i18n.t("ontology.functionNoUsage")} description="" />
          ) : null}
          <footer className="ontology-function-monitor-footer">
            <Button minimal rightIcon="arrow-right" text={i18n.t("ontology.observability")} onClick={onOpenObservability} />
          </footer>
        </section>
      </div>
    </div>
  );
}

function FunctionContractTable({
  parameters,
  title
}: {
  parameters: LogicParameterDefinition[];
  title: string;
}) {
  const i18n = useI18n();
  return (
    <section className="ontology-function-official-card">
      <header>
        <strong>{title}</strong>
        <Tag minimal>{i18n.number(parameters.length)}</Tag>
      </header>
      {parameters.length ? (
        <HTMLTable compact className="ontology-function-contract-table">
          <tbody>
            {parameters.map((parameter) => (
              <tr key={parameter.id}>
                <td><Icon icon="property" /> {localizedLogicText(parameter.label, i18n, parameter.id)}</td>
                <td><Tag minimal>{displayToken(parameter.type)}</Tag></td>
                <td>{i18n.t(parameter.required ? "ontology.functionRequired" : "ontology.functionOptional")}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      ) : <div className="ontology-function-empty-row">{i18n.t("ontology.functionNoParameters")}</div>}
    </section>
  );
}

function FunctionPublicationTab({
  definition,
  error,
  surfaces,
  updating,
  onToggleMcp
}: {
  definition: LogicFunctionDefinition;
  error: string | null;
  surfaces: string[];
  updating: boolean;
  onToggleMcp: (enabled: boolean) => void;
}) {
  const i18n = useI18n();
  const rows = functionPublicationRows(definition, i18n);
  const mcp = functionMcpServerSettings(definition);
  return (
    <div className="detail-body">
      <section className="object-resource-card">
        <header>
          <h4>{i18n.t("ontology.functionPublication")}</h4>
          <Tag minimal>{surfaces.length ? i18n.status("published") : i18n.status("draft")}</Tag>
        </header>
        <div className="ontology-function-publication-grid">
          {rows.length ? rows.map((row) => (
            <div className="ontology-function-publication-row" key={row.id}>
              <Icon icon={row.icon as never} />
              <span>
                <strong>{row.title}</strong>
                <small>{row.description}</small>
              </span>
              <Tag minimal intent={row.ready ? "success" : "none"}>{row.ready ? i18n.status("published") : i18n.status("draft")}</Tag>
            </div>
          )) : (
            <EmptyState title={i18n.t("ontology.functionNoPublication")} description={i18n.t("ontology.functionNoPublicationDescription")} />
          )}
        </div>
      </section>

      <section className="object-resource-card ontology-function-mcp-card">
        <header>
          <h4>{i18n.t("ontology.functionMcpServer")}</h4>
          <Tag minimal intent={mcp.enabled ? "success" : "none"}>
            {updating ? i18n.t("common.saving") : mcp.enabled ? i18n.status("published") : i18n.t("ontology.functionMcpDisabled")}
          </Tag>
          <Button
            small
            disabled={updating}
            icon={mcp.enabled ? "disable" : "exchange"}
            text={i18n.t(mcp.enabled ? "ontology.functionMcpDisable" : "ontology.functionMcpEnable")}
            onClick={() => onToggleMcp(!mcp.enabled)}
          />
        </header>
        <div className="ontology-function-mcp-body">
          <p>{mcp.enabled ? i18n.t("ontology.functionMcpServerDescription") : i18n.t("ontology.functionMcpServerDisabledDescription")}</p>
          {error ? <div className="ontology-function-mcp-error">{error}</div> : null}
          <dl className="ontology-function-mcp-settings">
            <div>
              <dt>{i18n.t("ontology.functionMcpServerUrl")}</dt>
              <dd>
                <code>{mcp.serverUrl}</code>
                <Button small minimal icon="duplicate" aria-label={i18n.t("ontology.functionCopyValue")} onClick={() => copyText(mcp.serverUrl)} />
              </dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.functionMcpToolName")}</dt>
              <dd>
                <code>{mcp.toolName}</code>
                <Button small minimal icon="duplicate" aria-label={i18n.t("ontology.functionCopyValue")} onClick={() => copyText(mcp.toolName)} />
              </dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.functionMcpProjectScope")}</dt>
              <dd>{mcp.scope}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.functionMcpAuthMode")}</dt>
              <dd>{i18n.t("ontology.functionMcpAuthSession")}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.functionMcpMethods")}</dt>
              <dd>{mcp.enabled ? mcp.methods.join(", ") : i18n.t("ontology.functionMcpNotListed")}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.functionMcpExecutionMode")}</dt>
              <dd>{displayToken(definition.execution.defaultMode)}</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}

type FunctionPublicationRow = {
  description: string;
  icon: string;
  id: string;
  ready: boolean;
  title: string;
};

type FunctionMcpServerSettings = {
  enabled: boolean;
  methods: string[];
  scope: string;
  serverUrl: string;
  toolName: string;
};

function functionPublicationRows(
  definition: LogicFunctionDefinition,
  i18n: I18nApi
): FunctionPublicationRow[] {
  const surfaces = definition.publication?.surfaces ?? [];
  return surfaces.map((surface) => ({
    description: publicationSurfaceDescription(surface, i18n),
    icon: publicationSurfaceIcon(surface),
    id: surface,
    ready: true,
    title: publicationSurfaceTitle(surface, i18n)
  }));
}

function functionMcpServerSettings(definition: LogicFunctionDefinition): FunctionMcpServerSettings {
  const projectId = definition.projectBinding?.projectId;
  const path = `/api/mcp${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return {
    enabled: functionHasMcpServerSurface(definition),
    methods: ["initialize", "tools/list", "tools/call"],
    scope: projectId ?? "global",
    serverUrl: origin ? `${origin}${path}` : path,
    toolName: functionMcpToolName(definition)
  };
}

function functionPublicationSurfacesWithMcp(
  definition: LogicFunctionDefinition,
  enabled: boolean
): LogicPublicationSurface[] {
  const surfaces = definition.publication?.surfaces ?? [];
  const next = enabled
    ? [...surfaces, MCP_LOGIC_PUBLICATION_SURFACE]
    : surfaces.filter((surface) => surface !== MCP_LOGIC_PUBLICATION_SURFACE);
  return Array.from(new Set(next)) as LogicPublicationSurface[];
}

function logicFunctionPublicationSurfacesPath(definition: LogicFunctionDefinition): string {
  return `/api/logic/functions/${encodeURIComponent(definition.id)}/publication-surfaces`;
}

function logicFunctionVersionsPath(definition: LogicFunctionDefinition): string {
  return `/api/logic/functions/${encodeURIComponent(definition.id)}/versions`;
}

function logicFunctionMonitoringPath(definition: LogicFunctionDefinition): string {
  return `/api/logic/functions/${encodeURIComponent(definition.id)}/monitoring`;
}

function logicFunctionMonitorsPath(definition: LogicFunctionDefinition): string {
  return `${logicFunctionMonitoringPath(definition)}/monitors`;
}

function logicFunctionMonitoringSubscriptionsPath(definition: LogicFunctionDefinition): string {
  return `${logicFunctionMonitoringPath(definition)}/subscriptions`;
}

function logicFunctionMonitoringReconcilePath(definition: LogicFunctionDefinition): string {
  return `${logicFunctionMonitoringPath(definition)}/reconcile`;
}

function logicFunctionRuntimeConfigurationPath(
  definition: LogicFunctionDefinition,
  version?: string
): string {
  const base = `/api/logic/functions/${encodeURIComponent(definition.id)}`;
  return version
    ? `${base}/versions/${encodeURIComponent(version)}/runtime-configuration`
    : `${base}/runtime-configuration`;
}

function logicFunctionProjectQuery(
  definition: LogicFunctionDefinition,
  fallbackProjectId?: string
): string {
  const projectId = definition.projectBinding?.projectId ?? fallbackProjectId;
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  if (definition.projectBinding?.resourceId) {
    params.set("resourceId", definition.projectBinding.resourceId);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function logicFunctionMonitoringQuery(
  definition: LogicFunctionDefinition,
  fallbackProjectId: string | undefined,
  days: number
): string {
  const to = new Date();
  const from = new Date(to.getTime() - Math.max(1, Math.min(30, days)) * 24 * 60 * 60 * 1000);
  const params = new URLSearchParams(logicFunctionProjectQuery(definition, fallbackProjectId).slice(1));
  params.set("from", from.toISOString());
  params.set("to", to.toISOString());
  return `?${params.toString()}`;
}

function logicFunctionRunsQuery(
  definition: LogicFunctionDefinition,
  fallbackProjectId: string | undefined,
  limit: number
): string {
  const params = new URLSearchParams(logicFunctionProjectQuery(definition, fallbackProjectId).slice(1));
  params.set("limit", String(limit));
  return `?${params.toString()}`;
}

function publicationSurfaceTitle(surface: string, i18n: I18nApi): string {
  const labels: Record<string, string> = {
    api: i18n.t("ontology.functionSurfaceApi"),
    agent_tool: i18n.t("ontology.functionSurfaceAgentTool"),
    automate: i18n.t("ontology.functionSurfaceAutomate"),
    mcp_server: i18n.t("ontology.functionMcpServer"),
    object_action: i18n.t("ontology.functionSurfaceObjectAction"),
    workshop: i18n.t("ontology.functionSurfaceWorkshop")
  };
  return labels[surface] ?? displayToken(surface);
}

function publicationSurfaceDescription(surface: string, i18n: I18nApi): string {
  const descriptions: Record<string, string> = {
    api: i18n.t("ontology.functionSurfaceApiDescription"),
    agent_tool: i18n.t("ontology.functionSurfaceAgentToolDescription"),
    automate: i18n.t("ontology.functionSurfaceAutomateDescription"),
    mcp_server: i18n.t("ontology.functionMcpSurfaceDescription"),
    object_action: i18n.t("ontology.functionSurfaceObjectActionDescription"),
    workshop: i18n.t("ontology.functionSurfaceWorkshopDescription")
  };
  return descriptions[surface] ?? i18n.t("ontology.functionSurfaceGenericDescription");
}

function publicationSurfaceIcon(surface: string): string {
  const icons: Record<string, string> = {
    api: "code",
    agent_tool: "build",
    automate: "automatic-updates",
    mcp_server: "exchange",
    object_action: "endorsed",
    workshop: "application"
  };
  return icons[surface] ?? "cloud-upload";
}

function functionMcpToolName(definition: LogicFunctionDefinition): string {
  const prefix = isAgentFunction(definition) ? "agent.function" : "logic.function";
  const apiName = definition.tags.find((tag) => tag.startsWith("api:"))?.slice("api:".length).trim();
  const source = isAgentFunction(definition) && apiName ? apiName : localizedDefaultText(definition.title);
  const candidate = toolName(prefix, source);
  if (!candidate.endsWith(".function") && !candidate.endsWith(".tool")) return candidate;
  return toolName(prefix, apiName || definition.id);
}

function isAgentFunction(definition: LogicFunctionDefinition): boolean {
  return definition.tags.includes("agent-published-function") || definition.projectBinding?.resourceType === "runtime-agent";
}

function localizedDefaultText(value: LogicFunctionDefinition["title"]): string {
  return typeof value === "string" ? value : value.default;
}

function toolName(prefix: string, value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_");
  return `${prefix}.${normalized || "tool"}`;
}

function copyText(value: string): void {
  void navigator.clipboard?.writeText(value);
}

function displayToken(value: string): string {
  return value.replaceAll("_", " ");
}

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale);
}

function formatRunDuration(run: LogicFunctionRunRecord, i18n: I18nApi): string {
  const duration = run.telemetry?.metrics.executionDurationMs
    ?? (run.completedAt ? new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime() : undefined);
  return duration === undefined || !Number.isFinite(duration) || duration < 0
    ? i18n.t("common.notAvailable")
    : `${i18n.number(duration)} ms`;
}
