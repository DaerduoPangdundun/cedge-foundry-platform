import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import type { AnalysisObjectMetric as BackendAnalysisObjectMetric, AnalysisWorkspaceResponse } from "#shared/analysis";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "../../components/common";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import { ContourObjectNavigationProvider } from "./components/ContourObjectNavigation";
import {
  contourAnalysisSelectionId,
  contourAnalysisRequestFromSelection
} from "./ContourAnalysisModel";
import {
  objectTypeDisplayName,
  objectTypeProperties,
  scenarioDisplayName
} from "../../shared/foundry-model";
import type {
  AiDesignResponse,
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  OntologyRegistryResponse,
  SectionId,
  Selection
} from "../../shared/types";
import "../../styles/analysis-view.css";
import type { AnalysisTab } from "./AnalysisViewModel";
import { useAnalysisExplorerController } from "./hooks/useAnalysisExplorerController";
import { AnalysisDetail, MetricsPanel, ObjectExplorer, ScenarioPanel } from "./components/AnalysisExplorerPanels";
import {
  ContourAnalysisCreating,
  ContourAnalysisHome
} from "./components/ContourAnalysisHome";

const ContourAnalysisWorkspace = lazy(() =>
  import("./components/ContourAnalysisWorkspace").then((module) => ({ default: module.ContourAnalysisWorkspace }))
);

function AnalysisExplorerContextSlots({
  linkCount,
  objectCount,
  savedObjectSetCount,
  tab,
  tabItems,
  onExport,
  onTabChange
}: {
  linkCount: number;
  objectCount: number;
  savedObjectSetCount: number | null;
  tab: AnalysisTab;
  tabItems: Array<{ id: AnalysisTab; label: string }>;
  onExport: () => void;
  onTabChange: (tab: AnalysisTab) => void;
}) {
  const i18n = useI18n();
  const handlersRef = useRef({
    onExport,
    onTabChange
  });
  handlersRef.current = {
    onExport,
    onTabChange
  };
  const crumb = useMemo(() => (
    <div className="analysis-context-crumb">
      <Icon icon="folder-open" />
      <span>{i18n.t("section.ontology.label")}</span>
      <Icon icon="chevron-right" />
      <strong>{i18n.t("analysis.breadcrumbTitle")}</strong>
      <span>{i18n.t("analysis.breadcrumbDescription")}</span>
    </div>
  ), [i18n]);
  const menu = useMemo(() => (
    <nav className="analysis-tabs analysis-context-tabs" aria-label={i18n.t("analysis.tabsAria")}>
      {tabItems.map(({ id, label }) => (
        <button className={tab === id ? "active" : ""} key={id} onClick={() => handlersRef.current.onTabChange(id)} type="button">
          {label}
        </button>
      ))}
    </nav>
  ), [i18n, tab, tabItems]);
  const actions = useMemo(() => (
    <div className="analysis-actions">
      <Tag minimal icon="cube">{i18n.t("common.objectTypes", { count: i18n.number(objectCount) })}</Tag>
      <Tag minimal icon="layout-hierarchy">{i18n.t("analysis.linksCount", { count: i18n.number(linkCount) })}</Tag>
      {savedObjectSetCount === null ? null : (
        <Tag minimal icon="database">{i18n.t("analysis.objectSet")} {i18n.number(savedObjectSetCount)}</Tag>
      )}
      <Button small outlined icon="export" onClick={() => handlersRef.current.onExport()}>{i18n.t("analysis.exportView")}</Button>
    </div>
  ), [i18n, linkCount, objectCount, savedObjectSetCount]);

  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);

  return null;
}

export function AnalysisView({
  dataConnection,
  design,
  ontology,
  projectContext,
  query,
  selection,
  onNavigate,
  onSelect
}: {
  dataConnection: DataConnectionRegistryResponse | null;
  design: AiDesignResponse | null;
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const contourRequest = useMemo(() => contourAnalysisRequestFromSelection(selection), [selection]);
  const contourCreationPendingUntil = useMemo(() => {
    if (contourRequest?.source !== "files-context-menu") return null;
    const requestedAt = Date.parse(contourRequest.creationStartedAt ?? contourRequest.requestedAt ?? "");
    if (Number.isNaN(requestedAt)) return null;
    return requestedAt + 1800;
  }, [contourRequest?.creationStartedAt, contourRequest?.requestedAt, contourRequest?.source]);
  const [contourNowMs, setContourNowMs] = useState(() => Date.now());
  const {
    activeLinks,
    activeMetric,
    activeObject,
    activePatterns,
    analysisWorkspace,
    effectiveQuery,
    filteredMetrics,
    links,
    localQuery,
    maxLinkCount,
    maxSampleCount,
    metrics,
    objects,
    scenarios,
    selectObject,
    setLocalQuery,
    setShowObjectExplorer,
    setTab,
    showObjectExplorer,
    tab
  } = useAnalysisExplorerController({
    design,
    i18n,
    ontology,
    projectContext,
    query,
    onSelect
  });

  useEffect(() => {
    if (!contourCreationPendingUntil) return undefined;
    setContourNowMs(Date.now());
    const timeout = window.setTimeout(() => setContourNowMs(Date.now()), Math.max(0, contourCreationPendingUntil - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [contourCreationPendingUntil]);

  function returnToContourHome() {
    setShowObjectExplorer(false);
    onSelect(null);
    onNavigate("analysis");
  }

  function exportAnalysisView() {
    const payload = {
      exportedAt: new Date().toISOString(),
      project: projectContext ? {
        id: projectContext.id,
        name: projectContext.name,
        kind: projectContext.kind
      } : null,
      query: effectiveQuery,
      tab,
      activeObjectId: activeObject?.id ?? null,
      summary: {
        objects: objects.length,
        links: links.length,
        scenarios: scenarios.length,
        savedObjectSets: analysisWorkspace?.summary.savedObjectSets ?? 0
      },
      objects: metrics.map((metric) => ({
        id: metric.object.id,
        name: objectTypeDisplayName(metric.object, i18n),
        propertyCount: metric.propertyCount,
        linkCount: metric.linkCount,
        sampleCount: metric.sampleCount,
        savedObjectSetId: metric.savedObjectSetId ?? null
      })),
      links,
      scenarios
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${downloadName(projectContext?.name ?? i18n.t("analysis.title"))}-analysis-view.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (contourRequest) {
    if (contourCreationPendingUntil && contourNowMs < contourCreationPendingUntil) {
      return <ContourAnalysisCreating />;
    }
    return (
      <Suspense fallback={<div className="loading-state" />}>
        <ContourObjectNavigationProvider resource={contourRequest.resource} types={ontology?.objectTypes ?? []}>
        <ContourAnalysisWorkspace
          projectContext={projectContext}
          request={contourRequest}
          onOpenHome={returnToContourHome}
          onNavigate={onNavigate}
          onSelect={onSelect}
        />
        </ContourObjectNavigationProvider>
      </Suspense>
    );
  }

  if (!showObjectExplorer) {
    return (
      <ContourAnalysisHome
        analysisWorkspace={analysisWorkspace}
        linkCount={links.length}
        objectCount={objects.length}
        projectContext={projectContext}
        onNavigate={onNavigate}
        onOpenObjectExplorer={() => setShowObjectExplorer(true)}
        onSelect={onSelect}
      />
    );
  }

  if (!ontology) {
    return <EmptyState title={i18n.t("analysis.unavailableTitle")} description={i18n.t("analysis.unavailableDescription")} />;
  }

  const tabItems = useMemo<Array<{ id: AnalysisTab; label: string }>>(() => [
    { id: "objects", label: i18n.t("analysis.tab.objects") },
    { id: "metrics", label: i18n.t("analysis.tab.metrics") },
    { id: "scenarios", label: i18n.t("analysis.tab.scenarios") }
  ], [i18n]);

  return (
    <div className="analysis-app">
      <AnalysisExplorerContextSlots
        linkCount={links.length}
        objectCount={objects.length}
        savedObjectSetCount={analysisWorkspace?.summary.savedObjectSets ?? null}
        tab={tab}
        tabItems={tabItems}
        onExport={exportAnalysisView}
        onTabChange={setTab}
      />

      <main className="analysis-workbench">
        <aside className="analysis-sidebar">
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("analysis.searchObjectSets")}
            value={localQuery}
            onChange={(event) => setLocalQuery(event.currentTarget.value)}
          />
          <div className="analysis-object-list">
            {filteredMetrics.map((metric) => (
              <button
                className={activeObject?.id === metric.object.id ? "active" : ""}
                key={metric.object.id}
                type="button"
                onClick={() => selectObject(metric.object)}
              >
                <Icon icon="cube" />
                <span>
                  <strong>{objectTypeDisplayName(metric.object, i18n)}</strong>
                  <small>{i18n.t("analysis.objectListMeta", { properties: i18n.number(metric.propertyCount), links: i18n.number(metric.linkCount) })}</small>
                </span>
                <Tag minimal icon={metric.savedObjectSetId ? "database" : undefined}>{i18n.number(metric.sampleCount)}</Tag>
              </button>
            ))}
          </div>
        </aside>

        <section className="analysis-main">
          {tab === "objects" ? (
            <ObjectExplorer
              activeLinks={activeLinks}
              activeMetric={activeMetric}
              activeObject={activeObject}
              activePatterns={activePatterns}
              dataConnection={dataConnection}
              onSelect={onSelect}
            />
          ) : tab === "metrics" ? (
            <MetricsPanel metrics={metrics} maxLinkCount={maxLinkCount} maxSampleCount={maxSampleCount} onSelect={selectObject} />
          ) : (
            <ScenarioPanel scenarios={scenarios} query={effectiveQuery} onSelect={onSelect} />
          )}
        </section>

        <aside className="analysis-detail">
          <AnalysisDetail
            activeLinks={activeLinks}
            activeMetric={activeMetric}
            activeObject={activeObject}
            activePatterns={activePatterns}
            dataConnection={dataConnection}
          />
        </aside>
      </main>
    </div>
  );
}

function downloadName(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/gi, "-").replace(/^-+|-+$/g, "") || "analysis";
}
