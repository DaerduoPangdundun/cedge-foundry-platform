import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "../../../components/common";
import { DatasetAttachments, isDatasetImage } from "../components/DatasetAttachments";
import { DatasetResourceTitle } from "../components/DatasetResourceTitle";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { sqlStudioTablePreviewTable, tableToProjectResource } from "../../sql-studio/model/sqlStudioFormatters";
import {
  clearSqlStudioTableRouteTarget,
  setSqlStudioTableRouteTarget,
  sqlStudioTableForRouteTarget,
  sqlStudioTableRouteTargetFromHref
} from "../../sql-studio/model/sqlStudioRoute";
import { datasetPreviewPipelineHandoffSelection } from "../../pipeline/integrations/pipelineContourHandoff";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord,
  SectionId,
  Selection
} from "../../../shared/types";
import {
  datasetPreviewTableFromSelection,
  datasetPreviewHealthSummary,
  datasetResourceFromSelection,
  datasetPreviewTableToCsv,
  isDatasetFileBundle,
  type DatasetPreviewTable
} from "../domain/datasetPreviewModel";
import { datasetAgentStudioDocumentationBody } from "../integrations/agent-studio/datasetKnowledgeSourceModel";
import { buildDatasetObjectCreateRequest } from "../integrations/ontology/datasetObjectTypeModel";
import {
  DATASET_PREVIEW_OBJECT_CREATE_ROUTE_VALUE,
  datasetPreviewCompareRouteTargetFromHref,
  datasetPreviewCreateRouteTargetFromHref,
  datasetPreviewTabRouteTargetFromHref,
  setDatasetPreviewCreateRouteTarget,
  setDatasetPreviewCompareRouteTarget,
  setDatasetPreviewTabRouteTarget,
  type DatasetPreviewRouteTab
} from "../routing/datasetPreviewRoute";
import { DatasetAbout, DatasetColumns } from "../surfaces/information/DatasetInformationPanels";
import { DatasetMainTabPanel } from "../surfaces/tabs/DatasetMainTabPanel";
import { DatasetTable } from "../surfaces/table/DatasetPreviewTable";
import { copyTextFallback, formatBytes, formatRelativeTime } from "../shared/datasetPreviewPresentation";
import {
  metadataBoolean,
  metadataNumber,
  metadataString
} from "../domain/datasetPreviewMetadata";
import { loadDatasetResource, renameDatasetResource, updateDatasetResourceMetadata } from "../clients/datasetPreviewClient";
import {
  loadDatasetPreviewSqlWorkspace
} from "../integrations/sql-studio/datasetPreviewSqlStudioClient";
import { useDatasetPreviewResourceData } from "../controllers/useDatasetPreviewResourceData";
import { useDatasetPreviewRouteResource } from "../controllers/useDatasetPreviewRouteResource";
import { projectResourceDatasetPreviewRouteTarget } from "../../files/model/filesProjectModel";
import { ProjectResourceIcon } from "../../files/project/ProjectWorkspaceFileTableShared";
import { canManageProjectResources } from "../../files/catalog/filesExplorerCatalog";
import { workflowLineageArtifactHref } from "../../workflow-lineage/persistence/WorkflowLineageDraftSession";
import "../styles/DatasetPreview.css";

type DatasetPreviewMainTab = DatasetPreviewRouteTab;

type DatasetPreviewContextHandlers = {
  onDownloadCsv: () => void;
  onNavigateFiles: () => void;
  onRename: (name: string) => Promise<void>;
  onSelectMainTab: (tab: DatasetPreviewMainTab) => void;
  onShareDatasetPreview: () => void | Promise<void>;
  onShowHealth: () => void;
  onToggleFileMenu: () => void;
  onToggleViewMenu: () => void;
};

export type DatasetPreviewProps = {
  projectContext: FileExplorerRecord | null;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
};

export function DatasetPreview(props: DatasetPreviewProps) {
  const { projectContext, selection, onSelect, onNavigate } = props;
  const i18n = useI18n();
  const resource = useMemo(() => {
    const selected = datasetResourceFromSelection(selection);
    return projectContext?.id && selected?.projectId !== projectContext.id ? null : selected;
  }, [projectContext?.id, selection]);
  const inlinePreviewTable = useMemo(() => resource ? datasetPreviewTableFromSelection(selection) : null, [resource, selection]);
  const resourceSqlTableTarget = resource ? projectResourceDatasetPreviewRouteTarget(resource) : null;
  const routeSqlTableTarget = sqlStudioTableRouteTargetFromHref() ?? resourceSqlTableTarget;
  const isSqlProjection = resource?.metadata?.source === "sql-studio"
    && resource.metadata.projectResourceId !== resource.resourceId;
  const needsMirrorResource = isSqlProjection && Boolean(metadataString(resource?.metadata, "dataConnectionSourceId"));
  const needsSqlTable = Boolean(routeSqlTableTarget && (!inlinePreviewTable || needsMirrorResource));
  const sqlLoadKey = `${projectContext?.id ?? ""}:${routeSqlTableTarget ?? ""}:${resource?.resourceId ?? ""}`;
  const [sqlLoad, setSqlLoad] = useState<{ key: string; failed: boolean } | null>(null);
  const nativeRouteStatus = useDatasetPreviewRouteResource({ projectId: projectContext?.id, hasResource: Boolean(resource), onSelect });
  const hasResourceRoute = typeof window !== "undefined" && Boolean(new URL(window.location.href).searchParams.get("resourceId")?.trim());
  const shouldChooseDatasetInProject = !resource && !routeSqlTableTarget && !hasResourceRoute;

  useEffect(() => {
    if (shouldChooseDatasetInProject) onNavigate("files");
  }, [onNavigate, shouldChooseDatasetInProject]);

  useEffect(() => {
    if (!needsSqlTable || !routeSqlTableTarget) return undefined;
    let cancelled = false;
    setSqlLoad({ key: sqlLoadKey, failed: false });
    loadDatasetPreviewSqlWorkspace(projectContext?.id)
      .then(async (response) => {
        if (cancelled) return;
        if (projectContext?.id && response.project.id !== projectContext.id) throw new Error("Dataset project binding mismatch");
        if (resource && resource.projectId !== response.project.id) throw new Error("Dataset resource project mismatch");
        if (resourceSqlTableTarget && resourceSqlTableTarget !== routeSqlTableTarget) throw new Error("Dataset table binding mismatch");
        const sqlTable = sqlStudioTableForRouteTarget(response, routeSqlTableTarget);
        if (!sqlTable) throw new Error("Dataset table not found");
        if (resourceSqlTableTarget && !isSqlProjection && sqlTable.resourceId !== resource?.resourceId) throw new Error("Dataset resource binding mismatch");
        const resourceRecord = tableToProjectResource(sqlTable, response.project.id);
        const projectResource = resource && !isSqlProjection ? resource : (sqlTable.resourceId
          ? await loadDatasetResource({ ...resourceRecord, resourceId: sqlTable.resourceId })
          : null);
        if (cancelled) return;
        onSelect({
          type: "sqlStudioDataset",
          id: sqlTable.id,
          payload: {
            ...(projectResource ?? resourceRecord),
            metadata: {
              ...projectResource?.metadata,
              ...resourceRecord.metadata,
              ...(projectResource ? { projectResourceId: projectResource.resourceId } : {})
            },
            previewTable: sqlStudioTablePreviewTable(sqlTable)
          }
        });
      })
      .catch(() => { if (!cancelled) setSqlLoad({ key: sqlLoadKey, failed: true }); });
    return () => {
      cancelled = true;
    };
  }, [isSqlProjection, needsSqlTable, onSelect, projectContext?.id, resource, resourceSqlTableTarget, routeSqlTableTarget, sqlLoadKey]);

  if (needsSqlTable) {
    return sqlLoad?.key === sqlLoadKey && sqlLoad.failed
      ? <Callout intent="danger">{i18n.t("datasetPreview.previewFailed")}</Callout>
      : <Spinner size={24} />;
  }

  if (!resource) {
    if (shouldChooseDatasetInProject) return <Spinner size={24} />;
    if (nativeRouteStatus === "loading") return <Spinner size={24} />;
    if (nativeRouteStatus === "failed") return <Callout intent="danger">{i18n.t("datasetPreview.previewFailed")}</Callout>;
    return (
      <EmptyState
        title={i18n.t("datasetPreview.noDataset")}
        description={i18n.t("datasetPreview.noDatasetDescription")}
      />
    );
  }

  return (
    <DatasetPreviewContent
      key={JSON.stringify([resource.projectId, resource.resourceId])}
      {...props}
      inlinePreviewTable={inlinePreviewTable}
      resource={resource}
    />
  );
}

function DatasetPreviewContent({
  projectContext,
  selection,
  onNavigate,
  onSelect,
  inlinePreviewTable,
  resource
}: DatasetPreviewProps & {
  inlinePreviewTable: DatasetPreviewTable | null;
  resource: PlatformProjectResourceRecord;
}) {
  const i18n = useI18n();
  const [activeMainTab, setActiveMainTab] = useState<DatasetPreviewMainTab>(() => datasetPreviewTabRouteTargetFromHref());
  const [activeInfoTab, setActiveInfoTab] = useState<"about" | "columns" | "schedules">("about");
  const [allActionsOpen, setAllActionsOpen] = useState(false);
  const [buildMenuOpen, setBuildMenuOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [sqlConsoleOpen, setSqlConsoleOpen] = useState(false);
  const [actionQuery, setActionQuery] = useState("");
  const [columnQuery, setColumnQuery] = useState("");
  const [savingKnowledgeSource, setSavingKnowledgeSource] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const currentResourceRef = useRef<PlatformProjectResourceRecord | null>(resource);
  useLayoutEffect(() => {
    currentResourceRef.current = resource;
    return () => { currentResourceRef.current = null; };
  }, [resource]);
  const buildMenuRef = useRef<HTMLDivElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const restoredObjectCreateRouteKeyRef = useRef<string | null>(null);
  const {
    comparisonError,
    comparisonLoading,
    comparisonTables,
    files,
    filesLoading,
    historyError,
    historyLoading,
    historyRuns,
    loading,
    notice,
    previewFile,
    setNotice,
    table
  } = useDatasetPreviewResourceData({
    activeTab: activeMainTab,
    inlinePreviewTable,
    messages: {
      compareLoadFailed: i18n.t("datasetPreview.compareLoadFailed" as never),
      emptyPreview: i18n.t("datasetPreview.emptyPreview"),
      fileListFailed: i18n.t("datasetPreview.fileListFailed"),
      historyLoadFailed: i18n.t("datasetPreview.historyLoadFailed" as never),
      previewFailed: i18n.t("datasetPreview.previewFailed"),
      unsupportedPreview: i18n.t("datasetPreview.unsupportedPreview")
    },
    resource
  });
  const isVirtualTable = resource.resourceType === "virtual-table";
  const isFileBundle = !inlinePreviewTable && isDatasetFileBundle(resource, files);
  const tabularActionsDisabled = isVirtualTable || isFileBundle;
  const objectCreateDisabled = tabularActionsDisabled || loading || table.columns.length === 0;
  const healthSummary = useMemo(
    () => datasetPreviewHealthSummary(table, {
      requiresFiles: resource.resourceType === "upload-files",
      sourceArtifacts: files.length || resource.fileCount || 0
    }),
    [files.length, resource.fileCount, resource.resourceType, table]
  );

  useEffect(() => {
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    setFileMenuOpen(false);
    setViewMenuOpen(false);
    setSqlConsoleOpen(false);
    setActionQuery("");
    setColumnQuery("");
    setShareCopied(false);
    setActiveMainTab(datasetPreviewTabRouteTargetFromHref());
  }, [inlinePreviewTable, resource]);

  function selectMainTab(tab: DatasetPreviewMainTab) {
    setActiveMainTab(tab);
    setDatasetPreviewTabRouteTarget(tab);
  }

  useEffect(() => {
    if (isFileBundle && (activeMainTab === "health" || activeMainTab === "compare")) {
      setActiveMainTab("preview");
      setDatasetPreviewTabRouteTarget("preview");
    }
  }, [activeMainTab, isFileBundle]);

  useEffect(() => {
    if (!allActionsOpen) return undefined;
    function closeMenu(event: MouseEvent) {
      if (actionMenuRef.current?.contains(event.target as Node)) return;
      setAllActionsOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setAllActionsOpen(false);
    }
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [allActionsOpen]);

  useEffect(() => {
    if (!buildMenuOpen) return undefined;
    function closeMenu(event: MouseEvent) {
      if (buildMenuRef.current?.contains(event.target as Node)) return;
      setBuildMenuOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setBuildMenuOpen(false);
    }
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [buildMenuOpen]);

  useEffect(() => {
    if (!fileMenuOpen) return undefined;
    function closeMenu(event: MouseEvent) {
      if (fileMenuRef.current?.contains(event.target as Node)) return;
      setFileMenuOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setFileMenuOpen(false);
    }
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [fileMenuOpen]);

  useEffect(() => {
    if (!viewMenuOpen) return undefined;
    function closeMenu(event: MouseEvent) {
      if (viewMenuRef.current?.contains(event.target as Node)) return;
      setViewMenuOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setViewMenuOpen(false);
    }
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [viewMenuOpen]);

  const activeResource = resource;
  const firstFile = previewFile ?? resource.files?.[0] ?? null;
  const sizeBytes = files.reduce((total, file) => total + file.sizeBytes, 0);
  const projectDisplayName = metadataString(resource.metadata, "projectDisplayName") ?? projectContext?.name ?? resource.projectId;
  const datasetName = resource.name;
  const datasetLocation = metadataString(resource.metadata, "locationDisplay") ?? [
    projectDisplayName,
    resource.metadata?.parentFolderPath,
    resource.name
  ].filter((value): value is string => typeof value === "string" && Boolean(value.trim())).join(" / ");
  const sqlConsoleTarget = metadataString(activeResource.metadata, "datasetRid") ?? activeResource.resourceId;
  const sqlConsoleQuery = useMemo(() => [
    "SELECT *",
    `FROM \`${sqlConsoleTarget}\``,
    "LIMIT 100;"
  ].join("\n"), [sqlConsoleTarget]);
  const objectCreateSelection = useMemo<Selection>(() => ({
    type: "datasetObjectCreateRequest",
    id: activeResource.resourceId,
    payload: buildDatasetObjectCreateRequest({
      columnCount: table.columns.length,
      fileCount: files.length || activeResource.fileCount || 0,
      location: datasetLocation,
      resource: activeResource,
      sizeLabel: formatBytes(sizeBytes || firstFile?.sizeBytes || 0),
      table
    })
  }), [activeResource, datasetLocation, files.length, firstFile?.sizeBytes, sizeBytes, table]);
  const objectCreateRouteKey = [
    activeResource.projectId,
    activeResource.resourceId
  ].join(":");

  useEffect(() => {
    if (objectCreateDisabled) return;
    if (datasetPreviewCreateRouteTargetFromHref() !== DATASET_PREVIEW_OBJECT_CREATE_ROUTE_VALUE) return;
    if (restoredObjectCreateRouteKeyRef.current === objectCreateRouteKey) return;
    restoredObjectCreateRouteKeyRef.current = objectCreateRouteKey;
    onSelect(objectCreateSelection);
  }, [objectCreateDisabled, objectCreateRouteKey, objectCreateSelection, onSelect]);

  function createObject() {
    if (objectCreateDisabled) return;
    setDatasetPreviewCreateRouteTarget(DATASET_PREVIEW_OBJECT_CREATE_ROUTE_VALUE);
    restoredObjectCreateRouteKeyRef.current = objectCreateRouteKey;
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    onSelect(objectCreateSelection);
  }

  function createPipeline() {
    onSelect(datasetPreviewPipelineHandoffSelection({
      source: "dataset-preview",
      createdAt: new Date().toISOString(),
      dataConnectionSourceId: metadataString(activeResource.metadata, "dataConnectionSourceId") ?? undefined,
      dataConnectionTargetDatasetId: metadataString(activeResource.metadata, "dataConnectionTargetDatasetId") ?? undefined,
      dataConnectionTargetObjectTypeId: metadataString(activeResource.metadata, "dataConnectionTargetObjectTypeId") ?? undefined,
      datasetName,
      datasetRid: metadataString(activeResource.metadata, "datasetRid") ?? undefined,
      location: datasetLocation,
      projectId: activeResource.projectId,
      resourceType: metadataString(activeResource.metadata, "typeDisplay") ?? activeResource.resourceType,
      sourceFileId: previewFile?.fileId,
      sourceFileName: previewFile?.fileName,
      sourceFileSha256: previewFile?.sha256,
      sourceResourceId: activeResource.resourceId,
      sourceTitle: datasetName || activeResource.name,
      table
    }));
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    onNavigate("pipeline");
  }

  function downloadCsv() {
    const csv = datasetPreviewTableToCsv(table);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(datasetName || "dataset").replace(/\.(csv|tsv|txt)$/i, "")}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function addDatasetToAgentStudio() {
    if (savingKnowledgeSource) return;
    setSavingKnowledgeSource(true);
    setNotice(null);
    try {
      const body = datasetAgentStudioDocumentationBody(activeResource, table);
      const result = await updateDatasetResourceMetadata(activeResource, {
            ...activeResource.metadata,
            agentStudioKnowledgeSource: true,
            documentationTitle: metadataString(activeResource.metadata, "documentationTitle") ?? activeResource.name.replace(/\.[^.]+$/, ""),
            documentationDescription: metadataString(activeResource.metadata, "documentationDescription") ?? metadataString(activeResource.metadata, "description") ?? i18n.t("datasetPreview.agentStudioKnowledgeSourceDefaultDescription"),
            documentationBody: body
      });
      if (currentResourceRef.current !== activeResource) return;
      setNotice(i18n.t("datasetPreview.agentStudioKnowledgeSourceSaved"));
      const currentSelection = selection ?? {
        type: "projectfile",
        id: activeResource.resourceId,
        payload: activeResource
      };
      onSelect({
        type: currentSelection.type,
        id: currentSelection.id,
        ...(currentSelection.displayId ? { displayId: currentSelection.displayId } : {}),
        payload: {
          ...activeResource,
          ...result.resource,
          files,
          ...(inlinePreviewTable ? { previewTable: inlinePreviewTable } : {})
        }
      });
    } catch {
      if (currentResourceRef.current === activeResource) setNotice(i18n.t("datasetPreview.agentStudioKnowledgeSourceFailed"));
    } finally {
      setSavingKnowledgeSource(false);
    }
  }

  async function renameDataset(name: string) {
    const renamed = await renameDatasetResource(activeResource, name);
    if (currentResourceRef.current !== activeResource) return;
    const currentSelection = selection ?? { type: "projectfile", id: activeResource.resourceId };
    onSelect({
      ...currentSelection,
      payload: {
        ...activeResource,
        ...renamed,
        files,
        ...(inlinePreviewTable ? { previewTable: inlinePreviewTable } : {})
      }
    });
  }

  const actionItems: Array<{
    disabled?: boolean;
    icon: string;
    id: string;
    label: string;
    newTag?: boolean;
    onClick?: () => void;
  }> = [
    { id: "train", icon: "learning", label: i18n.t("datasetPreview.action.trainModelStudio"), disabled: true, newTag: true },
    {
      id: "agent-studio",
      icon: metadataBoolean(activeResource.metadata, "agentStudioKnowledgeSource") ? "tick-circle" : "chat",
      label: metadataBoolean(activeResource.metadata, "agentStudioKnowledgeSource")
        ? i18n.t("datasetPreview.agentStudioKnowledgeSourceAdded")
        : i18n.t("datasetPreview.addToAgentStudio"),
      disabled: isVirtualTable || savingKnowledgeSource,
      onClick: addDatasetToAgentStudio
    },
    { id: "sql", icon: "database", label: i18n.t("datasetPreview.openSqlStudio"), disabled: isVirtualTable, onClick: openSqlStudio },
    { id: "contour", icon: "timeline-line-chart", label: i18n.t("files.context.analyzeInContour" as never), disabled: isVirtualTable, onClick: analyzeInContour },
    { id: "jupyter", icon: "console", label: i18n.t("files.context.analyzeInJupyter" as never), disabled: true },
    { id: "justification", icon: "flag", label: i18n.t("files.context.configureJustificationPrompt" as never), disabled: true },
    { id: "pipeline", icon: "flow-linear", label: i18n.t("files.context.createNewPipeline" as never), disabled: isVirtualTable, onClick: createPipeline },
    { id: "object", icon: "cube", label: i18n.t("files.context.createObjectType" as never), disabled: objectCreateDisabled, onClick: createObject },
    { id: "restricted-view", icon: "panel-table", label: i18n.t("files.context.createRestrictedView" as never), disabled: true },
    { id: "download", icon: "download", label: i18n.t("files.context.downloadAsCsv" as never), disabled: isVirtualTable, onClick: downloadCsv },
    { id: "lineage", icon: "graph", label: i18n.t("files.context.exploreDataLineage" as never), onClick: exploreDataLineage },
    { id: "schedules", icon: "calendar", label: i18n.t("files.context.manageSchedules" as never), disabled: true }
  ];
  const visibleActionItems = actionItems
    .filter(item => !isFileBundle || !["sql", "contour", "pipeline", "object", "download", "train", "jupyter", "restricted-view", "schedules"].includes(item.id))
    .filter(item => item.label.toLowerCase().includes(actionQuery.trim().toLowerCase()));

  function analyzeInContour() {
    onSelect({
      type: "contourAnalysisDataset",
      id: activeResource.resourceId,
      payload: {
        resource: activeResource,
        previewTable: table,
        requestedAt: new Date().toISOString(),
        source: "dataset-preview"
      }
    });
    onNavigate("analysis");
  }

  function exploreDataLineage() {
    if (activeResource.projectId && (
      activeResource.resourceType === "dataset" || activeResource.metadata?.source === "pipeline-output"
    )) {
      window.location.assign(workflowLineageArtifactHref(activeResource.projectId, activeResource.resourceId));
      return;
    }
    clearSqlStudioTableRouteTarget();
    onSelect({
      type: "codeLineageDataset",
      id: activeResource.resourceId,
      payload: {
        resource: activeResource,
        previewTable: table,
        requestedAt: new Date().toISOString(),
        source: "dataset-preview"
      }
    });
    onNavigate("workflowLineage");
  }

  function openSqlStudio() {
    setSqlStudioTableRouteTarget(activeResource.resourceId);
    onNavigate("sqlStudio");
  }

  function openSqlConsole() {
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    setFileMenuOpen(false);
    setViewMenuOpen(false);
    setSqlConsoleOpen(true);
  }

  function toggleAllActionsMenu() {
    setBuildMenuOpen(false);
    setFileMenuOpen(false);
    setViewMenuOpen(false);
    setAllActionsOpen((open) => !open);
  }

  function toggleBuildMenu() {
    setAllActionsOpen(false);
    setFileMenuOpen(false);
    setViewMenuOpen(false);
    setBuildMenuOpen((open) => !open);
  }

  function toggleFileMenu() {
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    setViewMenuOpen(false);
    setFileMenuOpen((open) => !open);
  }

  function toggleViewMenu() {
    setAllActionsOpen(false);
    setBuildMenuOpen(false);
    setFileMenuOpen(false);
    setViewMenuOpen((open) => !open);
  }

  async function shareDatasetPreview() {
    const url = typeof window === "undefined" ? activeResource.resourceId : window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        copyTextFallback(url);
      }
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1600);
    } catch {
      copyTextFallback(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1600);
    }
  }

  const contextHandlersRef = useRef<DatasetPreviewContextHandlers>({
    onDownloadCsv: downloadCsv,
    onNavigateFiles: () => onNavigate("files"),
    onSelectMainTab: selectMainTab,
    onShareDatasetPreview: shareDatasetPreview,
    onRename: renameDataset,
    onShowHealth: () => selectMainTab("health"),
    onToggleFileMenu: toggleFileMenu,
    onToggleViewMenu: toggleViewMenu
  });
  contextHandlersRef.current = {
    onDownloadCsv: downloadCsv,
    onNavigateFiles: () => onNavigate("files"),
    onSelectMainTab: selectMainTab,
    onShareDatasetPreview: shareDatasetPreview,
    onRename: renameDataset,
    onShowHealth: () => selectMainTab("health"),
    onToggleFileMenu: toggleFileMenu,
    onToggleViewMenu: toggleViewMenu
  };

  const contextCrumb = useMemo(() => (
    <div className="dataset-preview-title-line">
      <ProjectResourceIcon
        className="dataset-preview-title-icon"
        resourceType={resource.resourceType}
        kind={resource.kind}
        section="datasetPreview"
        icon={resource.icon}
        fileName={resource.name}
        fileNames={resource.fileNames}
        files={files}
        fileCount={resource.fileCount}
      />
      <DatasetResourceTitle
        key={`${resource.projectId}:${resource.resourceId}`}
        name={datasetName}
        canRename={projectContext?.id === resource.projectId && canManageProjectResources(projectContext)
          && (resource.metadata?.source !== "sql-studio" || resource.metadata?.projectResourceId === resource.resourceId)}
        onRename={name => contextHandlersRef.current.onRename(name)}
      />
      <Button aria-label={i18n.t("logic.favorite" as never)} icon="star-empty" minimal small />
    </div>
  ), [datasetName, files, i18n, projectContext, resource]);

  const contextMenu = useMemo(() => (
    <div className="dataset-preview-menu-row">
      <span className="dataset-preview-menu-wrap" ref={fileMenuRef}>
        <button
          aria-expanded={fileMenuOpen}
          className="dataset-preview-menu-item"
          onClick={() => contextHandlersRef.current.onToggleFileMenu()}
          type="button"
        >
          {i18n.t("logic.menuFile" as never)} <Icon icon="caret-down" size={10} />
        </button>
        {fileMenuOpen ? (
          <span className="dataset-preview-menu-popover" role="menu">
            <button
              onClick={() => {
                contextHandlersRef.current.onDownloadCsv();
                setFileMenuOpen(false);
              }}
              role="menuitem"
              type="button"
            >
              <Icon icon="download" size={13} />
              <span>{i18n.t("files.context.downloadAsCsv" as never)}</span>
            </button>
            <button
              onClick={() => {
                setFileMenuOpen(false);
                contextHandlersRef.current.onNavigateFiles();
              }}
              role="menuitem"
              type="button"
            >
              <Icon icon="folder-open" size={13} />
              <span>{i18n.t("contourHome.openFiles")}</span>
            </button>
          </span>
        ) : null}
      </span>
      <span className="dataset-preview-menu-wrap" ref={viewMenuRef}>
        <button
          aria-expanded={viewMenuOpen}
          className="dataset-preview-menu-item"
          onClick={() => contextHandlersRef.current.onToggleViewMenu()}
          type="button"
        >
          {i18n.t("logic.menuView" as never)} <Icon icon="caret-down" size={10} />
        </button>
        {viewMenuOpen ? (
          <span className="dataset-preview-menu-popover" role="menu">
            {(["preview", "history", "details", "health", "compare"] as const).filter(tab => !isFileBundle || (tab !== "health" && tab !== "compare")).map((tab) => (
              <button
                className={activeMainTab === tab ? "active" : undefined}
                key={tab}
                onClick={() => {
                  contextHandlersRef.current.onSelectMainTab(tab);
                  setViewMenuOpen(false);
                }}
                role="menuitem"
                type="button"
              >
                <Icon icon={activeMainTab === tab ? "tick" : "blank"} size={13} />
                <span>{i18n.t(`datasetPreview.tab.${tab}` as never)}</span>
              </button>
            ))}
          </span>
        ) : null}
      </span>
      <button className="dataset-preview-menu-item" type="button">
        {i18n.t("logic.menuHelp" as never)} <Icon icon="caret-down" size={10} />
      </button>
      {files.length || resource.fileCount ? (
        <span className="dataset-preview-menu-count">
          <Icon icon="panel-table" size={13} />
          {i18n.number(files.length || resource.fileCount || 0)}
        </span>
      ) : null}
    </div>
  ), [activeMainTab, fileMenuOpen, files.length, i18n, isFileBundle, resource.fileCount, viewMenuOpen]);

  const contextActions = useMemo(() => (
    <div className="dataset-preview-utility-row">
      <button className={shareCopied ? "dataset-preview-share-button is-copied" : "dataset-preview-share-button"} onClick={() => { void contextHandlersRef.current.onShareDatasetPreview(); }} type="button">
        <Icon icon={shareCopied ? "tick" : "people"} size={13} />
        <span>{i18n.t(shareCopied ? "datasetPreview.copied" : "datasetPreview.share")}</span>
      </button>
    </div>
  ), [i18n, shareCopied]);

  useProductContextCrumb(contextCrumb);
  useProductContextMenu(contextMenu);
  useProductContextActions(contextActions);

  if (filesLoading) return <Spinner size={24} />;
  if (!files.length && notice === i18n.t("datasetPreview.fileListFailed")) return <Callout intent="warning">{notice}</Callout>;

  return (
    <section className={sqlConsoleOpen ? "dataset-preview-app has-sql-console" : "dataset-preview-app"}>
      <nav className="dataset-preview-tabs" aria-label={i18n.t("datasetPreview.tabs")}>
        <div className="dataset-preview-tab-list">
          {(["preview", "history", "details", "health", "compare"] as const).filter(tab => !isFileBundle || (tab !== "health" && tab !== "compare")).map((tab) => (
            <button
              className={activeMainTab === tab ? "active" : undefined}
              key={tab}
              onClick={() => selectMainTab(tab)}
              type="button"
            >
              {i18n.t(`datasetPreview.tab.${tab}` as never)}
            </button>
          ))}
        </div>
        {!isFileBundle ? <div className="dataset-preview-tab-status" aria-label={i18n.t("datasetPreview.status.summary" as never)}>
          <Icon className="dataset-preview-utility-status-icon" icon="asterisk" />
          <button aria-label={i18n.t("datasetPreview.status.passing")} className="dataset-preview-status-pill is-success" onClick={() => contextHandlersRef.current.onShowHealth()} type="button">
            <Icon icon="tick" size={13} />
            <span>{healthSummary.passing}</span>
          </button>
          <button aria-label={i18n.t("datasetPreview.status.attention")} className="dataset-preview-status-pill is-warning" onClick={() => contextHandlersRef.current.onShowHealth()} type="button">
            <Icon icon="warning-sign" size={13} />
            <span>{healthSummary.attention}</span>
          </button>
        </div> : null}
        <div className="dataset-preview-actions">
          <Button className="dataset-preview-action-sql" disabled={tabularActionsDisabled} icon="database" onClick={openSqlConsole} outlined small>{i18n.t("datasetPreview.sqlConsole")}</Button>
          <Button className="dataset-preview-action-analyze" disabled={tabularActionsDisabled} icon="timeline-line-chart" onClick={analyzeInContour} outlined rightIcon="caret-down" small>{i18n.t("datasetPreview.analyzeData")}</Button>
          <Button className="dataset-preview-action-lineage" icon="data-lineage" onClick={exploreDataLineage} outlined rightIcon="caret-down" small>{i18n.t("datasetPreview.explorePipeline")}</Button>
          <div className="dataset-preview-actions-menu" ref={actionMenuRef}>
            <Button
              aria-expanded={allActionsOpen}
              className="dataset-preview-action-all"
              outlined
              rightIcon="caret-down"
              small
              onClick={toggleAllActionsMenu}
            >
              {i18n.t("datasetPreview.allActions")}
            </Button>
            {allActionsOpen ? (
              <div className="dataset-preview-action-popover" role="menu">
                <label className="dataset-preview-action-search">
                  <Icon icon="search" />
                  <input
                    autoFocus
                    aria-label={i18n.t("datasetPreview.searchActions")}
                    placeholder={i18n.t("datasetPreview.searchActions")}
                    value={actionQuery}
                    onChange={(event) => setActionQuery(event.currentTarget.value)}
                  />
                  {actionQuery ? (
                    <button aria-label={i18n.t("datasetPreview.searchActions")} onClick={() => setActionQuery("")} type="button">
                      <Icon icon="cross" size={12} />
                    </button>
                  ) : null}
                </label>
                <div className="dataset-preview-action-list">
                  {visibleActionItems.length ? (
                    visibleActionItems.map((item) => (
                      <button
                        className={item.id === "object" ? "is-primary" : undefined}
                        disabled={item.disabled}
                        key={item.id}
                        onClick={() => {
                          item.onClick?.();
                          setAllActionsOpen(false);
                        }}
                        role="menuitem"
                        type="button"
                      >
                        <Icon icon={item.icon as never} />
                        <span>{item.label}</span>
                        {item.newTag ? <Tag minimal intent="success">{i18n.t("datasetPreview.action.new")}</Tag> : null}
                        {item.id === "object" || item.id === "contour" || item.id === "lineage" || item.id === "sql" || item.id === "pipeline" ? <Icon className="dataset-preview-action-hint" icon="arrow-top-right" /> : null}
                      </button>
                    ))
                  ) : (
                    <div className="dataset-preview-action-empty" role="status">
                      <Icon icon="search" size={14} />
                      <span>{i18n.t("datasetPreview.noActionsMatch" as never)}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
          <div className="dataset-preview-build-menu" ref={buildMenuRef}>
            <Button
              aria-expanded={buildMenuOpen}
              className="dataset-preview-action-build"
              disabled={tabularActionsDisabled}
              outlined
              rightIcon="caret-down"
              small
              title={i18n.t("datasetPreview.createFromDatasetTitle")}
              onClick={toggleBuildMenu}
            >
              {i18n.t("datasetPreview.create")}
            </Button>
            {buildMenuOpen ? (
              <div className="dataset-preview-build-popover" role="menu">
                <button
                  disabled={objectCreateDisabled}
                  onClick={() => {
                    createObject();
                    setBuildMenuOpen(false);
                  }}
                  role="menuitem"
                  type="button"
                >
                  <Icon icon="cube" />
                  <span>{i18n.t("files.context.createObjectType" as never)}</span>
                  <Icon className="dataset-preview-action-hint" icon="arrow-top-right" />
                </button>
                <button
                  onClick={createPipeline}
                  role="menuitem"
                  type="button"
                >
                  <Icon icon="flow-linear" />
                  <span>{i18n.t("files.context.createNewPipeline" as never)}</span>
                  <Icon className="dataset-preview-action-hint" icon="arrow-top-right" />
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </nav>

      {isVirtualTable ? (
        <Callout className="dataset-preview-virtual-table-notice" icon="cloud" intent="primary">
          {i18n.t("pipeline.virtualTable.externalPreview")}
        </Callout>
      ) : null}

      <div className="dataset-preview-layout">
        <aside className="dataset-preview-info">
          <div className="dataset-preview-info-resource">
            <Icon icon="panel-table" size={13} />
            <strong>{datasetName}</strong>
          </div>
          <div className="dataset-preview-info-tabs" role="tablist">
            <button className={activeInfoTab === "about" ? "active" : undefined} onClick={() => setActiveInfoTab("about")} type="button">
              {i18n.t("datasetPreview.about")}
            </button>
            <button className={activeInfoTab === "columns" ? "active" : undefined} disabled={isFileBundle} onClick={() => setActiveInfoTab("columns")} type="button">
              {i18n.t("datasetPreview.columns")}
            </button>
            <button className={activeInfoTab === "schedules" ? "active" : undefined} onClick={() => setActiveInfoTab("schedules")} type="button">
              {i18n.t("datasetPreview.schedules")}
            </button>
          </div>
          {activeInfoTab === "about" ? (
            <DatasetAbout
              file={firstFile}
              files={files}
              i18n={i18n}
              location={datasetLocation}
              resource={resource}
              sizeBytes={sizeBytes}
              columnCount={table.columns.length}
              rowCount={table.totalRows}
              onExploreDataLineage={exploreDataLineage}
            />
          ) : activeInfoTab === "columns" ? (
            <DatasetColumns
              table={table}
              onSelectColumn={(column) => {
                setColumnQuery(column.label || column.id);
                selectMainTab("preview");
              }}
            />
          ) : (
            <div className="dataset-preview-schedules-empty">
              <Icon icon="calendar" />
              <span>{i18n.t("datasetPreview.noSchedules")}</span>
            </div>
          )}
        </aside>
        <main className="dataset-preview-main">
          {activeMainTab === "preview" ? (
            <>
              <DatasetAttachments resource={resource} files={files} imageFile={isDatasetImage(previewFile) ? previewFile : null} fileBundle={isFileBundle} />
              {!isFileBundle && !isDatasetImage(previewFile) ? <>
              <div className="dataset-preview-table-toolbar">
                <strong className="dataset-preview-table-title">
                  <Icon icon="panel-table" size={13} />
                  <span>{datasetName}</span>
                </strong>
                <div className="dataset-preview-table-toolbar-group">
                  {notice ? <Tag minimal intent="warning">{notice}</Tag> : null}
                  {loading ? <Spinner size={18} /> : null}
                  <span className="dataset-preview-table-meter">
                    {i18n.t("datasetPreview.rowsShown" as never, { rows: i18n.number(table.rows.length) } as never)}
                  </span>
                  <span className="dataset-preview-table-meter">
                    {i18n.t("datasetPreview.columnsShown" as never, { columns: i18n.number(table.columns.length) } as never)}
                  </span>
                  <div className="dataset-preview-search">
                    <Icon icon="search" />
                    <input
                      aria-label={i18n.t("datasetPreview.searchColumns")}
                      onChange={(event) => setColumnQuery(event.currentTarget.value)}
                      placeholder={i18n.t("datasetPreview.searchColumns")}
                      type="search"
                      value={columnQuery}
                    />
                    {columnQuery ? (
                      <button aria-label={i18n.t("datasetPreview.searchColumns")} onClick={() => setColumnQuery("")} type="button">
                        <Icon icon="cross" size={12} />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
              <DatasetTable
                calculatedRowCount={metadataNumber(resource.metadata, "calculatedRowCount")}
                columnQuery={columnQuery}
                onOpenColumnStats={(column) => {
                  setColumnQuery(column.label || column.id);
                  setActiveInfoTab("columns");
                  selectMainTab("preview");
                }}
                table={table}
              />
              </> : null}
            </>
          ) : (
            <DatasetMainTabPanel
              activeTab={activeMainTab}
              comparisonError={comparisonError}
              comparisonLoading={comparisonLoading}
              comparisonTables={comparisonTables}
              initialComparisonTargetId={datasetPreviewCompareRouteTargetFromHref()}
              files={files}
              historyError={historyError}
              historyLoading={historyLoading}
              historyRuns={historyRuns}
              i18n={i18n}
              location={datasetLocation}
              resource={resource}
              sizeBytes={sizeBytes}
              table={table}
              onComparisonTargetChange={setDatasetPreviewCompareRouteTarget}
              updatedDisplay={metadataString(resource.metadata, "updatedDisplay") ?? formatRelativeTime(resource.updatedAt, i18n.locale)}
            />
          )}
        </main>
      </div>
      {sqlConsoleOpen ? (
        <div className="dataset-preview-sql-dock" aria-label={i18n.t("datasetPreview.sqlConsole")}>
          <div className="dataset-preview-sql-dock-header">
            <strong>{i18n.t("datasetPreview.sqlConsole")}</strong>
            <div className="dataset-preview-sql-dock-actions">
              <button onClick={openSqlStudio} type="button">
                <Icon icon="share" />
                <span>{i18n.t("datasetPreview.openSqlStudio")}</span>
              </button>
              <button aria-label={i18n.t("common.close" as never)} onClick={() => setSqlConsoleOpen(false)} type="button">
                <Icon icon="cross" />
              </button>
            </div>
          </div>
          <pre className="dataset-preview-sql-query"><code>{sqlConsoleQuery}</code></pre>
        </div>
      ) : null}
    </section>
  );
}
