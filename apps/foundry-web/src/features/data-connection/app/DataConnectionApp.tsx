import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { lazy, Suspense } from "react";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { useI18n } from "../../../i18n/context";
import type {
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  PlatformRuntimeResponse,
  SectionId,
  Selection
} from "../../../shared/types";
import { sourceDetailTabs, type Source, type SourceDetailTab } from "../domain/dataConnectionModel";
import { operationLogForSource } from "../domain/dataConnectionOperationsModel";
import { DataConnectionTopBar } from "../panels/workbench/DataConnectionTopBar";
import { DataConnectionWorkbenchSurface } from "../panels/workbench/DataConnectionWorkbenchSurface";
import { DataConnectionHome, ExternalStacksSurface, SourceTypeCatalog } from "../source-creation";
import { useDataConnectionGraphController } from "../shared/controllers/useDataConnectionGraphController";
import { useDataConnectionOperationsController } from "../shared/controllers/useDataConnectionOperationsController";
import { useDataConnectionPreviewController } from "../shared/controllers/useDataConnectionPreviewController";
import { useDataConnectionProjectLocationController } from "../shared/controllers/useDataConnectionProjectLocationController";
import { useDataConnectionSourceDetailController } from "../shared/controllers/useDataConnectionSourceDetailController";
import { useDataConnectionSourceAccessController } from "../shared/controllers/useDataConnectionSourceAccessController";
import { sourceSyncIdFromLocationHref, useDataConnectionWorkbenchController } from "../shared/controllers/useDataConnectionWorkbenchController";
import { dataConnectionText } from "../i18n/dataConnectionI18n";
import { resolveDataConnectionPipelineHandoff } from "../domain/dataConnectionPipelineHandoff";
import {
  projectIdFromWorkspaceRoute,
  workspaceHistoryStateWithDataConnectionReturnRoute,
  workspaceHistoryStateWithProjectId
} from "../../../shared/workspace-route-state";
import "../../../styles/data-connection.css";

const LazySourceLivePage = lazy(() =>
  import("../panels/source-live/SourceLivePage").then((module) => ({ default: module.SourceLivePage }))
);
const LazySyncPlanner = lazy(() =>
  import("../panels/sync/SyncPlanner").then((module) => ({ default: module.SyncPlanner }))
);

export function dataConnectionRegistryLoadState(
  dataConnection: DataConnectionRegistryResponse | null,
  registryError: string | null,
  hasProjectScope = true
): "project-required" | "loading" | "error" | "ready" {
  if (dataConnection) return "ready";
  if (!hasProjectScope) return "project-required";
  return registryError ? "error" : "loading";
}

export function dataConnectionSqlStudioUrl(
  tableId: string | undefined,
  projectId: string | null,
  href = typeof window === "undefined" ? null : window.location.href
): string | null {
  if (!href) return null;
  const url = new URL(href, "http://localhost");
  url.searchParams.set("section", "sqlStudio");
  const routeProjectId = projectId ?? url.searchParams.get("projectId");
  if (routeProjectId) url.searchParams.set("projectId", routeProjectId);
  if (tableId) url.searchParams.set("sqlTable", tableId);
  url.searchParams.delete("sourceId");
  url.searchParams.delete("sourceTab");
  url.searchParams.delete("syncId");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function dataConnectionPipelineUrl(
  sourceId: string,
  projectId: string | null,
  syncId?: string | null,
  href = typeof window === "undefined" ? null : window.location.href
): string | null {
  if (!href) return null;
  const url = new URL(href, "http://localhost");
  url.searchParams.set("section", "pipeline");
  const routeProjectId = projectId ?? url.searchParams.get("projectId");
  url.searchParams.delete("projectId");
  url.searchParams.set("sourceId", sourceId);
  if (syncId) {
    url.searchParams.set("syncId", syncId);
  } else {
    url.searchParams.delete("syncId");
  }
  url.searchParams.delete("sourceTab");
  if (routeProjectId) url.searchParams.set("projectId", routeProjectId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function dataConnectionRouteProjectId(
  projectId: string | null,
  href = typeof window === "undefined" ? null : window.location.href,
  state = typeof window === "undefined" ? null : window.history.state
): string | null {
  return projectId ?? (href ? projectIdFromWorkspaceRoute(href, state) : null);
}

export function DataConnectionRouteSourceLoading({
  i18n,
  onBack,
  projectName,
  sourceTab,
  sourceId
}: {
  i18n: ReturnType<typeof useI18n>;
  onBack: () => void;
  projectName?: string;
  sourceTab: SourceDetailTab;
  sourceId: string;
}) {
  return (
    <main aria-busy="true" className="dc-source-page dc-route-source-loading">
      <header className="dc-source-page-header">
        <Button icon="arrow-left" minimal onClick={onBack} text={i18n.t("dataConnection.back")} />
        <span className="dc-route-source-logo"><Icon icon="database" /></span>
        <div className="dc-source-page-title">
          <span>{i18n.t("dataConnection.title")}</span>
          <Icon icon="chevron-right" />
          <strong>{sourceId}</strong>
        </div>
        <Tag minimal>{i18n.status("loading")}</Tag>
      </header>
      <section className="dc-source-identity-panel" aria-label={i18n.t("dataConnection.sourceIdentity")}>
        <span className="dc-source-identity-logo dc-route-source-logo"><Icon icon="database" /></span>
        <div className="dc-source-identity-main">
          <h1>{sourceId}</h1>
          <p>{i18n.t("dataConnection.loadingSourceRouteDetail", { sourceId })}</p>
          <div className="dc-source-identity-facts">
            {projectName ? <span><strong>{i18n.t("dataConnection.outputProject")}</strong><em>{projectName}</em></span> : null}
            <span><strong>{i18n.t("dataConnection.resourceId")}</strong><em>{sourceId}</em></span>
          </div>
        </div>
        <div className="dc-source-identity-actions"><Tag icon="time" minimal>{i18n.status("loading")}</Tag></div>
      </section>
      <nav className="dc-source-page-tabs" aria-label={i18n.t("dataConnection.sourceTabsAria", { name: sourceId })}>
        {sourceDetailTabs.map((tab) => (
          <button aria-current={tab.id === sourceTab ? "page" : undefined} className={tab.id === sourceTab ? "active" : ""} disabled key={tab.id} type="button">
            {i18n.t(tab.labelKey)}
          </button>
        ))}
      </nav>
      <div className="dc-route-source-loading-content" role="status">
        <span className="dc-sync-loading-spinner" aria-hidden="true" />
        <div>
          <strong>{i18n.t("dataConnection.loadingSourceRoute")}</strong>
          <p>{i18n.t("dataConnection.loadingSourceRouteDetail", { sourceId })}</p>
        </div>
      </div>
    </main>
  );
}

export function DataConnectionRouteSourceNotFound({
  i18n,
  onBack,
  projectName,
  sourceId
}: {
  i18n: ReturnType<typeof useI18n>;
  onBack: () => void;
  projectName?: string;
  sourceId: string;
}) {
  return (
    <main className="dc-source-page dc-route-source-not-found">
      <header className="dc-source-page-header">
        <Button icon="arrow-left" minimal onClick={onBack} text={i18n.t("dataConnection.back")} />
        <span className="dc-route-source-logo"><Icon icon="database" /></span>
        <div className="dc-source-page-title">
          <span>{i18n.t("dataConnection.title")}</span>
          <Icon icon="chevron-right" />
          <strong>{sourceId}</strong>
        </div>
        <Tag intent="danger" minimal>{i18n.t("dataConnection.sourceRouteNotFoundStatus")}</Tag>
      </header>
      <Callout
        icon="error"
        intent="danger"
        title={i18n.t("dataConnection.sourceRouteNotFound")}
      >
        <p>{i18n.t("dataConnection.sourceRouteNotFoundDetail", { sourceId })}</p>
        {projectName ? <p>{i18n.t("dataConnection.sourceRouteProject", { projectName })}</p> : null}
      </Callout>
    </main>
  );
}

export function DataConnectionApp({
  dataConnection,
  registryError,
  projectContext,
  query,
  onDataConnectionChanged,
  onNavigate,
  onSelect
}: {
  dataConnection: DataConnectionRegistryResponse | null;
  registryError: string | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  onDataConnectionChanged?: () => void;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const currentProjectId = projectContext?.id ?? null;
  const dataConnectionTitle = i18n.t("dataConnection.title");
  const routeSyncId = typeof window === "undefined" ? null : sourceSyncIdFromLocationHref(window.location.href);
  const registry = dataConnection;
  const sourceAccessController = useDataConnectionSourceAccessController(currentProjectId);

  function openSqlStudioFromDataConnection(tableId?: string) {
    const routeProjectId = dataConnectionRouteProjectId(currentProjectId);
    const url = dataConnectionSqlStudioUrl(tableId, routeProjectId);
    if (url) {
      const projectState = workspaceHistoryStateWithProjectId(window.history.state, routeProjectId);
      const returnState = workspaceHistoryStateWithDataConnectionReturnRoute(projectState, window.location.href);
      window.history.replaceState(returnState, "", url);
    }
    onNavigate("sqlStudio");
  }

  const workbenchController = useDataConnectionWorkbenchController({
    currentProjectId,
    dataConnection: registry,
    i18n,
    onSourceOpened: sourceAccessController.recordAccess,
    onSelect,
    query
  });
  const {
    activeSource,
    activeTab,
    isExternalSurface,
    isLiveSourceSurface,
    isRouteSourceNotFound,
    isRouteSourcePending,
    isSourceCatalogSurface,
    isSourceHomeSurface,
    liveSource,
    routeSource,
    sourceDetailTab,
    sourceMap,
    activateTab,
    backToSourcesHome,
    closeCatalogToHome,
    openLiveSource,
    openSourceCatalog,
    selectRelated,
    setSourceDetailTab
  } = workbenchController;
  const focusedSource = isLiveSourceSurface && liveSource ? liveSource : activeSource;
  // Registry loading is asynchronous. Keep the loading/error surface reachable
  // instead of dereferencing a null registry during a source-route refresh.
  const sourceTypeMap = new Map((registry?.sourceTypes ?? []).map((sourceType) => [sourceType.id, sourceType] as const));
  const previewController = useDataConnectionPreviewController({
    activeSource: focusedSource,
    currentProjectId,
    labels: {
      loading: i18n.status("loading"),
      noRowsLoaded: i18n.t("dataConnection.noRowsLoaded"),
      previewUnavailable: i18n.t("dataConnection.previewUnavailable"),
      translateText: (value) => dataConnectionText(i18n, value)
    }
  });
  const graphController = useDataConnectionGraphController({
    activeSource: focusedSource,
    currentProjectId,
    dataConnection: registry
  });
  const operationsController = useDataConnectionOperationsController({
    currentProjectId,
    dataConnection: registry,
    i18n,
    onDataConnectionChanged,
    sourceMap
  });
  const {
    operationLog,
    operationError,
    operationPending,
    selectedSyncIds,
    showSyncPlanner,
    syncPlannerCounts,
    syncPlannerQuery,
    syncRunPending,
    syncRunPendingIds,
    syncRunProgressById,
    syncPlannerVisibleSyncs,
    writeBackProposalLoading,
    writeBackProposalPendingIds,
    writeBackProposalSummary,
    writeBackProposals,
    approveWriteBackProposal,
    clearSyncSelection,
    clearOperationLog,
    clearOperationError,
    closeSyncPlanner,
    drainWriteBackProjectionWorker,
    drainWriteBackProposals,
    executeWriteBackProposal,
    openSyncPlanner,
    planConnectorWriteBack,
    reconcileWriteBackProposal,
    refreshWriteBackProposals,
    rejectWriteBackProposal,
    removeSyncSchedule,
    runSelectedSyncs,
    runSync,
    saveSyncConfiguration,
    saveSyncSchedulePolicy,
    scheduleSelectedSyncs,
    setSyncScheduleIntervalMs,
    setSyncScheduleStatus,
    selectAllRunnableSyncs,
    setSyncPlannerQuery,
    drainDueSyncSchedules,
    testSource,
    toggleSyncSelection,
    syncScheduleBySyncId,
    syncScheduleDrainPending,
    syncScheduleLoading,
    syncScheduleIntervalMs,
    syncScheduleIntervalMixed,
    syncSchedulePendingIds,
  } = operationsController;
  const {
    projectLocationItems
  } = useDataConnectionProjectLocationController({
    currentProjectId,
    project: projectContext
  });
  const sourceDetailController = useDataConnectionSourceDetailController({
    activeSource: focusedSource,
    dataConnection: registry,
    i18n
  });
  const liveSourceOperationLog = liveSource
    ? operationLogForSource(operationLog, liveSource, sourceDetailController.activeSourceDetail.syncs)
    : [];

  function startPipeliningFromSource(source: Source, syncId?: string | null) {
    const routeProjectId = dataConnectionRouteProjectId(currentProjectId);
    const handoff = registry
      ? resolveDataConnectionPipelineHandoff(registry, source.id, routeProjectId, syncId)
      : { sourceId: source.id, ...(syncId ? { syncId } : {}) };
    if (typeof window !== "undefined") {
      const url = dataConnectionPipelineUrl(handoff.sourceId, routeProjectId, handoff.syncId);
      if (url) {
        window.history.replaceState(workspaceHistoryStateWithProjectId(window.history.state, routeProjectId), "", url);
      }
    }
    const handoffSource = registry?.sources.find((candidate) => candidate.id === handoff.sourceId) ?? source;
    onSelect({ type: "dataConnectionSource", id: handoffSource.id, payload: handoffSource });
    onNavigate("pipeline");
  }

  const routeProjectId = dataConnectionRouteProjectId(currentProjectId);
  const registryLoadState = dataConnectionRegistryLoadState(registry, registryError, Boolean(routeProjectId));
  if (!registry) {
    return (
      <div className="dc-app dc-home-mode">
        {registryLoadState === "project-required" ? (
          <Callout
            className="dc-operation-error"
            icon="folder-close"
            title={i18n.t("dataConnection.noProjectSelected")}
          >
            <Button
              icon="folder-open"
              intent="primary"
              onClick={() => onNavigate("files")}
              text={i18n.t("dataConnection.searchAllProjects")}
            />
          </Callout>
        ) : registryLoadState === "error" ? (
          <Callout
            className="dc-operation-error"
            icon="error"
            intent="danger"
            title={i18n.t("workspace.apiUnavailable")}
          >
            <span>{registryError}</span>
            {onDataConnectionChanged ? (
              <Button icon="refresh" onClick={onDataConnectionChanged} text={i18n.t("common.refresh")} />
            ) : null}
          </Callout>
        ) : (
          <div aria-busy="true" className="loading-state" role="status">
            <Spinner />
            <span>{i18n.t("workspace.loadingRegistry")}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`dc-app ${isSourceHomeSurface || isSourceCatalogSurface || isExternalSurface || isLiveSourceSurface || isRouteSourcePending ? "dc-home-mode" : ""} ${isLiveSourceSurface || isRouteSourcePending ? "dc-live-source-mode" : ""}`}>
      <DataConnectionTopBar
        activeTab={activeTab}
        dataConnectionTitle={dataConnectionTitle}
        i18n={i18n}
        onActivateTab={activateTab}
        onOpenSourceCatalog={openSourceCatalog}
        showMenu={!(isSourceHomeSurface || isSourceCatalogSurface || isLiveSourceSurface || isRouteSourcePending)}
      />
      {operationError ? (
        <Callout
          className="dc-operation-error"
          intent="danger"
          title={i18n.t("dataConnection.operationRequestFailed")}
        >
          <span>{operationError}</span>
          <Button icon="cross" minimal onClick={clearOperationError} aria-label={i18n.t("common.close")} />
        </Callout>
      ) : null}
      {sourceAccessController.error ? (
        <Callout
          className="dc-operation-error"
          intent="danger"
          title={i18n.t("dataConnection.operationRequestFailed")}
        >
          <span>{sourceAccessController.error}</span>
          <Button icon="cross" minimal onClick={sourceAccessController.clearError} aria-label={i18n.t("common.close")} />
        </Callout>
      ) : null}

      {isSourceCatalogSurface ? (
        <SourceTypeCatalog
          projectId={currentProjectId}
          projectLocationItems={projectLocationItems}
          sources={registry.sources ?? []}
          sourceTypes={registry.sourceTypes ?? []}
          onBack={closeCatalogToHome}
          onCancel={closeCatalogToHome}
          onOpenLiveSource={(source, tab) => openLiveSource(source, tab ?? "exploreSource")}
          onSavedSource={onDataConnectionChanged}
        />
      ) : isRouteSourcePending && routeSource ? (
        <DataConnectionRouteSourceLoading
          i18n={i18n}
          onBack={backToSourcesHome}
          projectName={projectContext?.name}
          sourceId={routeSource.sourceId}
          sourceTab={routeSource.sourceTab}
        />
      ) : isRouteSourceNotFound && routeSource ? (
        <DataConnectionRouteSourceNotFound
          i18n={i18n}
          onBack={backToSourcesHome}
          projectName={projectContext?.name}
          sourceId={routeSource.sourceId}
        />
      ) : isSourceHomeSurface ? (
        <DataConnectionHome
          projectContext={projectContext}
          registry={registry}
          sourceAccesses={sourceAccessController.accesses}
          sourceAccessesLoading={sourceAccessController.loading}
          onOpenSource={(source, tab) => openLiveSource(source, tab ?? "overview")}
          onNewSource={openSourceCatalog}
        />
      ) : isLiveSourceSurface && liveSource ? (
        <Suspense fallback={<DataConnectionDeferredSurfaceLoading />}>
          <LazySourceLivePage
          focusedSyncId={routeSyncId}
          operationLog={liveSourceOperationLog}
          preview={previewController.activePreview}
          projectContext={projectContext}
          projectId={currentProjectId}
          source={liveSource}
          sourceType={registry.sourceTypes?.find((sourceType) => sourceType.id === liveSource.kind)}
          sourceDetail={sourceDetailController.activeSourceDetail}
          sourceDetailTab={sourceDetailTab}
          sourceTestPending={operationPending("test_source", liveSource.id)}
          syncRunPending={syncRunPending}
          syncRunPendingIds={syncRunPendingIds}
          syncRunProgressById={syncRunProgressById}
          onBackToSources={backToSourcesHome}
          onClearOperations={clearOperationLog}
          onOpenPlanner={(objectRefs) => openSyncPlanner(liveSource.id, objectRefs)}
          onPlanWriteBack={(request) => planConnectorWriteBack({ ...request, source: liveSource })}
          onApproveWriteBackProposal={approveWriteBackProposal}
          onDrainWriteBackProjectionWorker={drainWriteBackProjectionWorker}
          onDrainWriteBackProposals={drainWriteBackProposals}
          onExecuteWriteBackProposal={executeWriteBackProposal}
          onReconcileWriteBackProposal={reconcileWriteBackProposal}
          onRefreshWriteBackProposals={refreshWriteBackProposals}
          onRejectWriteBackProposal={rejectWriteBackProposal}
          onRunSync={runSync}
          onOpenSqlStudio={openSqlStudioFromDataConnection}
          onSavedSource={onDataConnectionChanged}
          onSourceDetailTabChange={setSourceDetailTab}
          onStartPipelining={startPipeliningFromSource}
          onTestSource={testSource}
          writeBackProposalLoading={writeBackProposalLoading}
          writeBackProposalPendingIds={writeBackProposalPendingIds}
          writeBackProposalSummary={writeBackProposalSummary}
          writeBackProposals={writeBackProposals}
          />
        </Suspense>
      ) : isExternalSurface ? (
        <ExternalStacksSurface
          registry={registry}
          onOpenAgents={() => activateTab("agents")}
          onOpenSyncs={() => activateTab("syncs")}
          onOpenWebhooks={() => activateTab("webhooks")}
        />
      ) : (
        <DataConnectionWorkbenchSurface
          dataConnection={registry}
          dataConnectionTitle={dataConnectionTitle}
          graph={graphController}
          i18n={i18n}
          operations={operationsController}
          preview={previewController}
          sourceDetail={sourceDetailController}
          workbench={workbenchController}
        />
      )}
      {showSyncPlanner ? (
        <Suspense fallback={null}>
          <LazySyncPlanner
          currentProjectId={currentProjectId}
          counts={syncPlannerCounts}
          isRunning={syncRunPending}
          planQuery={syncPlannerQuery}
          selectedSyncIds={selectedSyncIds}
          sourceMap={sourceMap}
          sourceTypeMap={sourceTypeMap}
          syncScheduleBySyncId={syncScheduleBySyncId}
          syncScheduleDrainPending={syncScheduleDrainPending}
          syncScheduleLoading={syncScheduleLoading}
          syncScheduleIntervalMs={syncScheduleIntervalMs}
          syncScheduleIntervalMixed={syncScheduleIntervalMixed}
          syncSchedulePendingIds={syncSchedulePendingIds}
          visibleSyncs={syncPlannerVisibleSyncs}
          onClearSelection={clearSyncSelection}
          onClose={closeSyncPlanner}
          onDrainDueSchedules={drainDueSyncSchedules}
          onPlanQueryChange={setSyncPlannerQuery}
          onRunSelected={runSelectedSyncs}
          onSaveSyncConfiguration={saveSyncConfiguration}
          onSaveSchedulePolicy={saveSyncSchedulePolicy}
          onRemoveSchedule={removeSyncSchedule}
          onScheduleSelected={scheduleSelectedSyncs}
          onScheduleIntervalChange={setSyncScheduleIntervalMs}
          onSetScheduleStatus={setSyncScheduleStatus}
          onSelectAll={selectAllRunnableSyncs}
          onSelectRelated={selectRelated}
          onToggleSync={toggleSyncSelection}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

function DataConnectionDeferredSurfaceLoading() {
  return (
    <div aria-busy="true" className="loading-state" role="status">
      <Spinner />
    </div>
  );
}
