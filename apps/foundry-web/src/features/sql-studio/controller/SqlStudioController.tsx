import { Button, Icon, Spinner } from "@blueprintjs/core";
import type { EditorProps } from "@monaco-editor/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  SqlStudioAiModelSelection,
  SqlStudioExecution,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { ApiError } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import type { AipControlSettingsResponse, FileExplorerRecord, SectionId, Selection, ThemeMode } from "../../../shared/types";
import { sqlStudioScratchpadEditorPath } from "../editor/sqlStudioEditorDocument";
import { sqlStudioHistoryTargetsTable } from "../model/sqlStudioHistory";
import { sqlStudioDefaultAiModel } from "../model/sqlStudioAiModel";
import { sqlStudioModeMismatchNotice } from "../model/sqlStudioExecution";
import { setSqlStudioCompletionContext } from "../editor/sqlStudioCompletions";
import {
  isSqlStudioOutputTableSql,
  sqlStudioAnalyticsTablesPath,
  sqlStudioCreateTablePath,
  sqlStudioPathHint
} from "../model/sqlStudioPaths";
import {
  sqlStudioVisibleWorksheets,
  shouldRestoreSqlStudioWorkspaceSession,
  writeSqlStudioSession
} from "../model/sqlStudioSession";
import {
  DEFAULT_SQL,
  type SqlStudioDatasetTab,
  type SqlStudioRouteView,
  type SqlStudioRunPhase,
  type SqlStudioRunRowLimit,
  type SqlStudioSourceMode,
  type SqlStudioTool,
  type SqlStudioWorksheetScope
} from "../model/sqlStudioTypes";
import { loadSqlStudioWorkspace } from "../services/sqlStudioService";
import {
  BuildView,
  DatasetLoadingView,
  DatasetView,
  LineageView,
  ProjectPickerDialog,
  ResultPane,
  SaveWorksheetDialog,
  sqlStudioDatasetStarterQuery,
  type SqlAiExchange,
  type SqlStudioSqlContext
} from "../SqlStudioPanels";
import { SqlStudioContextSlots } from "../components/SqlStudioContextSlots";
import { SqlStudioEditorSurface } from "../components/SqlStudioEditorSurface";
import { SqlStudioSidebar } from "../components/SqlStudioSidebar";
import { SqlStudioPublishFunctionDialog } from "../panels/SqlStudioPublishFunctionDialog";
import { sqlStudioOntologyFunctionReadiness } from "../model/sqlStudioOntologyFunction";
import { publishSqlStudioOntologyFunction } from "../services/sqlStudioService";
import { useSqlStudioActions } from "./useSqlStudioActions";
import { useSqlStudioDraftStaging } from "./useSqlStudioDraftStaging";
import "../SqlStudio.css";

type SqlStudioEditorInstance = Parameters<NonNullable<EditorProps["onMount"]>>[0];
type SqlStudioMonacoInstance = Parameters<NonNullable<EditorProps["onMount"]>>[1];
type SqlStudioNoticeIntent = "info" | "danger";
type SqlStudioFunctionPublicationTarget = {
  projectId: string;
  worksheetId: string;
  worksheetVersion: number;
  name: string;
  parameterNames: string[];
};

export function SqlStudioController({
  aipControl,
  projectContext,
  theme,
  onNavigate,
  onProjectContextChange,
  onSelect
}: {
  aipControl: AipControlSettingsResponse | null;
  projectContext: FileExplorerRecord | null;
  theme: ThemeMode;
  onNavigate: (section: SectionId) => void;
  onProjectContextChange: (projectContext: FileExplorerRecord | null) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [workspace, setWorkspace] = useState<SqlStudioWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNoticeText] = useState<string | null>(null);
  const [noticeIntent, setNoticeIntent] = useState<SqlStudioNoticeIntent>("info");
  const [projectSelected, setProjectSelected] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<SqlStudioTool>("datasources");
  const [sourceMode, setSourceMode] = useState<SqlStudioSourceMode>("datasources");
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [rowMenuTableId, setRowMenuTableId] = useState<string | null>(null);
  const [selectedExplorerTableId, setSelectedExplorerTableId] = useState<string | null>(null);
  const [view, setView] = useState<SqlStudioRouteView>("studio");
  const [datasetTableId, setDatasetTableId] = useState<string | null>(null);
  const [datasetTableLoadingId, setDatasetTableLoadingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sql, setSql] = useState(DEFAULT_SQL);
  const editorSessionId = useId();
  const scratchpadDocumentSerialRef = useRef(0);
  const initialEditorDocumentPath = sqlStudioScratchpadEditorPath(editorSessionId, 0, "initial");
  const [editorDocumentPath, setEditorDocumentPath] = useState(initialEditorDocumentPath);
  const editorDocumentPathRef = useRef(initialEditorDocumentPath);
  const [activeWorksheetId, setActiveWorksheetId] = useState<string | null>(null);
  const [hiddenSelectedWorksheetId, setHiddenSelectedWorksheetId] = useState<string | null>(null);

  function setNotice(message: string | null, intent: SqlStudioNoticeIntent = "info") {
    setNoticeText(message);
    setNoticeIntent(message ? intent : "info");
  }
  const [visibleWorksheetIds, setVisibleWorksheetIds] = useState<Set<string>>(() => new Set());
  const [worksheetDrafts, setWorksheetDrafts] = useState<Record<string, string>>({});
  const [worksheetScope, setWorksheetScope] = useState<SqlStudioWorksheetScope>("private");
  const [worksheetDirty, setWorksheetDirty] = useState(false);
  const [execution, setExecution] = useState<SqlStudioExecution | null>(null);
  const [runPhase, setRunPhase] = useState<SqlStudioRunPhase>("idle");
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveScope, setSaveScope] = useState<SqlStudioWorksheetScope>("private");
  const [saveWorksheetId, setSaveWorksheetId] = useState<string | null>(null);
  const [saveName, setSaveName] = useState("Monthly Visits");
  const [saveLocation, setSaveLocation] = useState("analytics_tables");
  const [runRowLimit, setRunRowLimit] = useState<SqlStudioRunRowLimit>(1000);
  const [savingWorksheet, setSavingWorksheet] = useState(false);
  const [publishTarget, setPublishTarget] = useState<SqlStudioFunctionPublicationTarget | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishingFunction, setPublishingFunction] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<SqlStudioAiModelSelection | null>(null);
  const [lastAiModel, setLastAiModel] = useState<SqlStudioAiModelSelection | null>(null);
  const [aiExchanges, setAiExchanges] = useState<SqlAiExchange[]>([]);
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [sqlAiFocusTick, setSqlAiFocusTick] = useState(0);
  const [datasetTab, setDatasetTab] = useState<SqlStudioDatasetTab>("preview");
  const [datasetConsoleOpen, setDatasetConsoleOpen] = useState(false);
  const [datasetConsoleFocusTick, setDatasetConsoleFocusTick] = useState(0);
  const [hasEditorSelection, setHasEditorSelection] = useState(false);
  const [selectedEditorSql, setSelectedEditorSql] = useState("");
  const editorRef = useRef<SqlStudioEditorInstance | null>(null);
  const monacoRef = useRef<SqlStudioMonacoInstance | null>(null);
  const editorSelectionDisposableRef = useRef<{ dispose: () => void } | null>(null);
  const runFromEditorRef = useRef<() => void>(() => undefined);
  const saveFromEditorRef = useRef<() => void>(() => undefined);
  const runSerialRef = useRef(0);
  const datasetTableLoadSerialRef = useRef(0);
  const runAbortControllerRef = useRef<AbortController | null>(null);
  const restoredWorkspaceProjectIdRef = useRef<string | null>(null);
  const projectContextId = projectContext?.id ?? null;
  const currentProjectId = projectContextId ?? workspace?.project.id ?? null;
  const scopedSqlStudioPath = (path: string) => withProjectIdQuery(path, currentProjectId);
  const defaultAipModel = useMemo(() => sqlStudioDefaultAiModel(aipControl), [aipControl]);
  const displayedAiModel = lastAiModel ?? aiModel ?? workspace?.ai?.model ?? defaultAipModel ?? null;
  const worksheetRunDisabledReason = sqlStudioModeMismatchNotice(sql, sourceMode, i18n);
  const selectedRunDisabledReason = selectedEditorSql.trim()
    ? sqlStudioModeMismatchNotice(selectedEditorSql, sourceMode, i18n)
    : null;
  const primaryRunDisabledReason = hasEditorSelection ? selectedRunDisabledReason : worksheetRunDisabledReason;
  const selectedSqlLineCount = selectedEditorSql.trim()
    ? selectedEditorSql.trim().split(/\r?\n/u).length
    : 0;
  const selectedModeSwitchTarget: SqlStudioSourceMode | null = hasEditorSelection && selectedRunDisabledReason
    ? sourceMode === "objectTypes" ? "datasources" : "objectTypes"
    : null;
  const selectedModeSwitchLabel = selectedModeSwitchTarget === "datasources"
    ? i18n.t("sqlStudio.result.switchToDataMode")
    : selectedModeSwitchTarget === "objectTypes"
      ? i18n.t("sqlStudio.result.switchToObjectMode")
      : null;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      editorRef.current?.layout();
      editorRef.current?.render(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeWorksheetId, execution?.id, runPhase, view]);

  useEffect(() => () => {
    runAbortControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    setLastAiModel(null);
    setPublishTarget(null);
  }, [projectContextId]);

  useEffect(() => {
    let cancelled = false;
    datasetTableLoadSerialRef.current += 1;
    setDatasetTableLoadingId(null);
    setProjectSelected(Boolean(projectContextId));
    setProjectPickerOpen(false);
    setLoading(true);
      if (!projectContextId) {
        restoredWorkspaceProjectIdRef.current = null;
        setWorkspace(null);
        setAiModel(null);
        setLastAiModel(null);
        setNotice(i18n.t("sqlStudio.projectRequired"));
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    loadSqlStudioWorkspace(withProjectIdQuery("/api/sql-studio?view=summary", projectContextId))
      .then((response) => {
        if (cancelled) return;
        setWorkspace(response);
        setAiModel(response.ai?.model ?? null);
        setNotice(null);
        if (shouldRestoreSqlStudioWorkspaceSession(restoredWorkspaceProjectIdRef.current, response.project.id)) {
          restoredWorkspaceProjectIdRef.current = response.project.id;
          applyWorkspaceSession(response);
        } else {
          openWorkspaceRouteTarget(response);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        restoredWorkspaceProjectIdRef.current = null;
        setWorkspace(null);
        setAiModel(null);
        setLastAiModel(null);
        openScratchpadEditorDocument(DEFAULT_SQL, "workspace-unavailable");
        setHiddenSelectedWorksheetId(null);
        setVisibleWorksheetIds(new Set());
        setWorksheetDrafts({});
        setWorksheetDirty(false);
        setDatasetTableId(null);
        setSelectedExplorerTableId(null);
        clearExecutionContext();
        setNotice(error instanceof Error ? error.message : i18n.t("sqlStudio.unavailable"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectContextId]);

  useEffect(() => () => {
    editorSelectionDisposableRef.current?.dispose();
    editorSelectionDisposableRef.current = null;
  }, []);

  useEffect(() => {
    if (loading || !workspace?.project.id) return;
    writeSqlStudioSession(workspace.project.id, {
      activeTool,
      activeWorksheetId,
      expandedFolders: [...expandedFolders],
      hiddenSelectedWorksheetId,
      projectSelected,
      saveLocation,
      saveName,
      runRowLimit,
      sourceMode,
      visibleWorksheetIds: [...visibleWorksheetIds],
      worksheetScope
    });
  }, [
    activeTool,
    activeWorksheetId,
    expandedFolders,
    hiddenSelectedWorksheetId,
    loading,
    projectSelected,
    runRowLimit,
    saveLocation,
    saveName,
    sourceMode,
    visibleWorksheetIds,
    workspace?.project.id,
    worksheetScope
  ]);

  const resultTable = execution?.savedTable ?? null;
  const visibleResultTable = projectSelected ? resultTable : null;
  const savedAnalyticsTable = useMemo(() => {
    return (workspace?.folders ?? [])
      .find((folder) => folder.id === "analytics_tables")?.tables[0] ?? null;
  }, [workspace]);
  const activeDatasetTable = projectSelected
    ? visibleResultTable
      ?? (workspace?.folders ?? []).flatMap((folder) => folder.tables).find((table) => table.id === datasetTableId)
      ?? savedAnalyticsTable
    : null;
  const activeResult = projectSelected ? execution?.result ?? visibleResultTable : null;
  const activeBuild = projectSelected
    ? execution?.build ?? (activeDatasetTable ? (workspace?.builds ?? []).find((build) => build.datasetId === activeDatasetTable.id) ?? null : null)
    : null;
  const historyItems = useMemo(() => {
    const tables = (workspace?.folders ?? []).flatMap((folder) => folder.tables);
    return (workspace?.history ?? []).map((item) => {
      if (item.sql?.trim() || !item.resultTableId) return item;
      const resultTable = tables.find((table) => table.id === item.resultTableId);
      return resultTable ? { ...item, sql: sqlStudioDatasetStarterQuery(resultTable) } : item;
    });
  }, [workspace]);
  const availableHistoryResultTableIds = useMemo(
    () => new Set((workspace?.folders ?? []).flatMap((folder) => folder.tables).map((table) => table.id)),
    [workspace]
  );
  const activeDatasetHistory = useMemo(() => activeDatasetTable
    ? historyItems.filter((item) => sqlStudioHistoryTargetsTable(item, activeDatasetTable))
    : [], [activeDatasetTable, historyItems]);
  const running = runPhase !== "idle";
  const analyticsTablesPath = sqlStudioAnalyticsTablesPath(workspace?.project.path);
  const dataSourceMode = sourceMode === "datasources";
  const pathHint = dataSourceMode && analyticsTablesPath ? sqlStudioPathHint(sql, analyticsTablesPath) : null;
  const outputTableSqlDraft = dataSourceMode && Boolean(analyticsTablesPath) && isSqlStudioOutputTableSql(sql, analyticsTablesPath);
  const outputTablePath = outputTableSqlDraft ? sqlStudioCreateTablePath(sql) : null;
  const outputTableName = outputTablePath?.split("/").filter(Boolean).pop() ?? savedAnalyticsTable?.name ?? "";
  const outputTableEditing = outputTableSqlDraft && Boolean(
    execution && !execution.cached && execution.savedTable?.id === execution.result.id
  );
  const sqlCapabilities = workspace?.capabilities;
  const canQueryExtended = sqlCapabilities?.query === true;
  const canRunSql = sourceMode === "objectTypes"
    || (runRowLimit > 1000
      ? canQueryExtended
      : sqlCapabilities?.preview === true || canQueryExtended);
  const sqlAiPermissionAllowed = sourceMode === "objectTypes"
    || sqlCapabilities?.preview === true
    || canQueryExtended;
  const sqlAiDisabledReason = !projectSelected
    ? i18n.t("sqlStudio.noProjectSelected")
    : !sqlAiPermissionAllowed
      ? i18n.t("sqlStudio.permission.queryRequired")
      : displayedAiModel?.source !== "aip-control"
        ? displayedAiModel?.error ?? i18n.t("sqlStudio.error.aiUnavailable")
        : undefined;
  const sqlAiEnabled = !sqlAiDisabledReason;
  const canWriteWorksheet = sqlCapabilities?.worksheetWrite === true;
  const canDownload = sqlCapabilities?.download === true;
  const collapseSidebarForOutputTable = outputTableEditing && activeTool === "datasources";
  const visibleWorksheets = projectSelected
    ? sqlStudioVisibleWorksheets(workspace?.worksheets ?? [], worksheetScope, visibleWorksheetIds)
    : [];
  const selectedWorksheet = projectSelected
    ? visibleWorksheets.find((worksheet) => worksheet.id === activeWorksheetId)
      ?? (hiddenSelectedWorksheetId === activeWorksheetId ? (workspace?.worksheets ?? []).find((worksheet) => worksheet.id === activeWorksheetId) ?? null : null)
    : null;
  const ontologyFunctionReadiness = useMemo(() => sqlStudioOntologyFunctionReadiness({
    sourceMode,
    worksheet: selectedWorksheet,
    worksheetDirty
  }), [selectedWorksheet, sourceMode, worksheetDirty]);
  const ontologyFunctionDisabledReason = ontologyFunctionReadiness.ready
    ? undefined
    : ontologyFunctionReadiness.message
      ?? (ontologyFunctionReadiness.reason === "object_mode"
        ? i18n.t("sqlStudio.function.readiness.object_mode")
        : ontologyFunctionReadiness.reason === "project_worksheet"
          ? i18n.t("sqlStudio.function.readiness.project_worksheet")
          : ontologyFunctionReadiness.reason === "unsaved"
            ? i18n.t("sqlStudio.function.readiness.unsaved")
            : i18n.t("sqlStudio.function.readiness.syntax"));
  const draftStageStatus = useSqlStudioDraftStaging({
    enabled: projectSelected && canWriteWorksheet && !savingWorksheet,
    path: scopedSqlStudioPath("/api/sql-studio/worksheet-drafts?view=summary"),
    sql,
    worksheet: selectedWorksheet,
    worksheetDirty,
    setWorkspace,
    onError: (message) => setNotice(message, "danger")
  });
  const saveEditorDisabled = !canWriteWorksheet
    || savingWorksheet
    || (selectedWorksheet ? !worksheetDirty : !sql.trim());
  const activeSqlContext: SqlStudioSqlContext = hasEditorSelection
    ? "selection"
    : selectedWorksheet
      ? "worksheet"
      : "scratchpad";
  const sourceLabel = sourceMode === "datasources" ? i18n.t("sqlStudio.mode.data") : i18n.t("sqlStudio.mode.object");
  const sourceEngineLabel = sourceMode === "datasources" ? i18n.t("sqlStudio.mode.engine.furnace") : i18n.t("sqlStudio.mode.engine.ontology");
  const sourceDescription = sourceMode === "datasources" ? i18n.t("sqlStudio.mode.dataDescription") : i18n.t("sqlStudio.mode.objectDescription");
  const sourceIcon = sourceMode === "datasources" ? "panel-table" : "cube";
  const objectModeFolders = useMemo<SqlStudioWorkspace["folders"]>(() => (
    workspace?.objectTypes?.length
      ? [{
          id: "object_types",
          name: i18n.t("sqlStudio.datasourceMode.objectTypes"),
          path: "ontology",
          tables: workspace.objectTypes
        }]
      : []
  ), [i18n, workspace?.objectTypes]);
  const completionTables = useMemo(() => (
    projectSelected
      ? (sourceMode === "objectTypes" ? objectModeFolders : workspace?.folders ?? []).flatMap((folder) => folder.tables)
      : []
  ), [objectModeFolders, projectSelected, sourceMode, workspace]);

  useEffect(() => {
    setSqlStudioCompletionContext({
      sourceMode,
      tables: completionTables.map((table) => ({
        columns: table.columns,
        name: table.name,
        path: table.path,
        rid: table.rid,
        tableFormat: table.tableFormat,
        references: table.snapshotSummary?.references ?? []
      }))
    });
  }, [completionTables, sourceMode]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!monaco || !model) return undefined;
    const owner = "sql-studio-mode";
    const currentSql = model.getValue();
    const firstLine = currentSql.split(/\r?\n/u).findIndex((line: string) => line.trim().length > 0) + 1;
    if (!worksheetRunDisabledReason || !currentSql.trim() || firstLine <= 0) {
      monaco.editor.setModelMarkers(model, owner, []);
      return undefined;
    }
    const lineContent = model.getLineContent(firstLine);
    monaco.editor.setModelMarkers(model, owner, [{
      severity: monaco.MarkerSeverity.Warning,
      message: worksheetRunDisabledReason,
      startLineNumber: firstLine,
      startColumn: 1,
      endLineNumber: firstLine,
      endColumn: Math.max(lineContent.length + 1, 2)
    }]);
    return () => {
      monaco.editor.setModelMarkers(model, owner, []);
    };
  }, [sql, worksheetRunDisabledReason]);

  const sqlAiContextResourceCount = sourceMode === "objectTypes"
    ? objectModeFolders.reduce((count, folder) => count + folder.tables.length, 0)
    : (workspace?.folders ?? []).reduce((count, folder) => count + folder.tables.length, 0);
  const visibleFolders = useMemo(() => {
    const term = search.trim().toLowerCase();
    const folders = sourceMode === "objectTypes"
      ? objectModeFolders
      : [...(workspace?.folders ?? [])].sort((left, right) => {
        const folderOrder = (id: string) => id === "analytics_tables" ? 0 : id === "raw_data" ? 1 : 2;
        return folderOrder(left.id) - folderOrder(right.id) || left.name.localeCompare(right.name);
      });
    return folders.map((folder) => ({
      ...folder,
      tables: term
        ? folder.tables.filter((table) => table.name.toLowerCase().includes(term) || table.path.toLowerCase().includes(term))
        : folder.tables
    })).filter((folder) => folder.tables.length);
  }, [objectModeFolders, search, sourceMode, workspace]);
  const selectedExplorerTable = workspace
    ? visibleFolders.flatMap((folder) => folder.tables).find((table) => table.id === selectedExplorerTableId) ?? null
    : null;

  useEffect(() => {
    if (!canQueryExtended && runRowLimit > 1000) setRunRowLimit(1000);
  }, [canQueryExtended, runRowLimit]);

  const {
    openWorkspaceRouteTarget, applyWorkspaceSession, selectProject, insertTableSnippet,
    hydrateDatasetTable, openExplorerTable, openWorksheet, closeWorksheetTab,
    browseAllProjectWorksheets, replaceEditorDocument, openScratchpadEditorDocument, openWorksheetEditorDocument,
    clearExecutionContext, updateSql, runSql, cancelRun,
    currentEditorSql, selectedSqlOrWorksheetSql, editorSqlContext, runSelectedOrWorksheetSql,
    runWorksheetSql, updateEditorSelectionState, saveWorksheet, saveCurrentWorksheet,
    saveScratchpadAsPrivateWorksheet, saveSelectedOrScratchpadWorksheet, openSqlAiPanel, askSqlAiForSelection,
    openExplorerPanel, requestAiSuggestion, applyAiSuggestion, appendAiSuggestion,
    insertAiSuggestion, openDataset, openResultDataset, openHistoryResultDataset,
    openSavedAnalyticsDataset, openBuild, openLineage, selectSourceMode,
    toggleFolder, toggleTableMenu, copyTableMetadataValue, copyTableMetadata,
    openSaveDialog, openNewWorksheetDialog, toggleDatasetConsole, openDatasetConsoleInStudio,
    runDatasetConsoleInStudio, saveDatasetConsoleAsWorksheet, editQuerySql, restoreWorksheetVersion,
    openHistorySql, runHistorySql
  } = useSqlStudioActions({
    activeBuild, activeDatasetTable, activeWorksheetId, aiExchanges,
    aiLoading, aiQuestion, datasetConsoleOpen, datasetTab,
    datasetTableLoadSerialRef, editorDocumentPath, editorDocumentPathRef, editorRef,
    editorSessionId, expandedFolders, hasEditorSelection, i18n,
    onNavigate, onProjectContextChange, onSelect, projectContextId,
    projectSelected, runAbortControllerRef, runFromEditorRef, runPhase,
    runRowLimit, runSerialRef, running, saveFromEditorRef,
    saveLocation, saveName, saveScope, saveWorksheetId,
    savedAnalyticsTable, savingWorksheet, scopedSqlStudioPath, scratchpadDocumentSerialRef,
    selectedWorksheet, setActiveTool, setActiveWorksheetId, setAiExchanges,
    setAiLoading, setAiModel, setAiQuestion, setDatasetConsoleFocusTick,
    setDatasetConsoleOpen, setDatasetTab, setDatasetTableId, setDatasetTableLoadingId,
    setEditorDocumentPath, setExecution, setExpandedFolders, setHasEditorSelection,
    setHiddenSelectedWorksheetId, setLastAiModel, setNotice, setProjectPickerOpen,
    setProjectSelected, setRowMenuTableId, setRunPhase, setRunRowLimit,
    setSaveLocation, setSaveName, setSaveOpen, setSaveScope,
    setSaveWorksheetId, setSavingWorksheet, setSearch, setSelectedEditorSql,
    setSelectedExplorerTableId, setSourceMenuOpen, setSourceMode, setSql,
    setSqlAiFocusTick, setToast, setView, setVisibleWorksheetIds,
    setWorksheetDirty, setWorksheetDrafts, setWorksheetScope, setWorkspace,
    sourceMode, sql, visibleResultTable, visibleWorksheets,
    worksheetDirty, worksheetDrafts, worksheetScope, workspace
  });

  const runWithPermission = () => {
    if (!canRunSql) {
      setNotice(i18n.t("sqlStudio.permission.queryRequired"), "danger");
      return;
    }
    return runSelectedOrWorksheetSql();
  };
  const runWorksheetWithPermission = () => {
    if (!canRunSql) {
      setNotice(i18n.t("sqlStudio.permission.queryRequired"), "danger");
      return;
    }
    return runWorksheetSql();
  };
  const saveWithPermission = () => {
    if (!canWriteWorksheet) {
      setNotice(i18n.t("sqlStudio.permission.worksheetWriteRequired"), "danger");
      return;
    }
    return saveSelectedOrScratchpadWorksheet();
  };
  runFromEditorRef.current = runWithPermission;
  saveFromEditorRef.current = saveWithPermission;

  if (loading) {
    return (
      <section aria-busy="true" className="sql-studio-app sql-studio-loading" role="status">
        <div className="sql-studio-loading__content">
          <Spinner />
          <strong>{i18n.t("section.sqlStudio.label")}</strong>
          <span>{projectContext?.name ?? i18n.t("sqlStudio.build.loading")}</span>
        </div>
      </section>
    );
  }

  return (
    <section className="sql-studio-app">
      <SqlStudioContextSlots
        activeDatasetTable={activeDatasetTable}
        canQueryExtended={canQueryExtended}
        canRunSql={canRunSql}
        canWriteWorksheet={canWriteWorksheet}
        datasetConsoleOpen={datasetConsoleOpen}
        datasetTab={datasetTab}
        hasActiveBuild={Boolean(activeBuild)}
        hasSelectedSql={hasEditorSelection}
        i18n={i18n}
        projectName={workspace?.project.name ?? sourceEngineLabel}
        primaryRunDisabledReason={primaryRunDisabledReason}
        resultTable={resultTable}
        runPhase={runPhase}
        runRowLimit={runRowLimit}
        selectedWorksheet={selectedWorksheet}
        selectedRunDisabledReason={selectedRunDisabledReason}
        sourceMode={sourceMode}
        view={view}
        worksheetRunDisabledReason={worksheetRunDisabledReason}
        onBuildOpen={openBuild}
        onDatasetConsoleToggle={toggleDatasetConsole}
        onDatasetTabChange={setDatasetTab}
        onLineageOpen={openLineage}
        onCancelRun={cancelRun}
        onRunSql={runWithPermission}
        onRunRowLimitChange={setRunRowLimit}
        onRunWorksheetSql={runWorksheetWithPermission}
        onSaveOpen={openSaveDialog}
        onViewChange={setView}
      />

      {notice ? (
        <div className={`sql-studio-notice ${noticeIntent}`} role={noticeIntent === "danger" ? "alert" : "status"}>
          <Icon icon={noticeIntent === "danger" ? "error" : "info-sign"} />
          <span>{notice}</span>
          <Button aria-label={i18n.t("sqlStudio.closeNotice")} icon="cross" minimal small onClick={() => setNotice(null)} />
        </div>
      ) : null}

      {toast ? (
        <div className="sql-studio-toast" role="status">
          <Icon icon="tick" />
          <span>{toast}</span>
          <Button aria-label={i18n.t("sqlStudio.closeToast")} icon="cross" minimal small onClick={() => setToast(null)} />
        </div>
      ) : null}

      {view === "dataset" && activeDatasetTable ? (
        datasetTableLoadingId === activeDatasetTable.id ? (
          <DatasetLoadingView
            activeTab={datasetTab}
            table={activeDatasetTable}
            onDatasetTabChange={setDatasetTab}
          />
        ) : <DatasetView
          build={activeBuild}
          consoleOpen={datasetConsoleOpen}
          consoleFocusTick={datasetConsoleFocusTick}
          datasetTab={datasetTab}
          history={activeDatasetHistory}
          table={activeDatasetTable}
          onBuildOpen={openBuild}
          onConsoleOpenChange={setDatasetConsoleOpen}
          onConsoleOpen={(starterSql, options) => {
            if (options?.run) {
              runDatasetConsoleInStudio(starterSql);
              return;
            }
            if (options?.save) {
              saveDatasetConsoleAsWorksheet(starterSql);
              return;
            }
            openDatasetConsoleInStudio(starterSql);
          }}
          onDatasetTabChange={setDatasetTab}
          onLineageOpen={openLineage}
        />
      ) : view === "build" && activeBuild ? (
        <BuildView build={activeBuild} table={activeDatasetTable ?? visibleResultTable} onDatasetOpen={() => setView("dataset")} onLineageOpen={openLineage} />
      ) : view === "lineage" ? (
        <LineageView workspace={workspace} table={activeDatasetTable} onBack={() => setView(activeDatasetTable ? "dataset" : "studio")} />
      ) : (
        <div className={`sql-studio-workbench ${collapseSidebarForOutputTable ? "is-editor-only" : ""}`}>
          <SqlStudioSidebar
            activeSqlContext={activeSqlContext}
            activeTool={activeTool}
            activeWorksheetId={activeWorksheetId}
            aiExchanges={aiExchanges}
            aiLoading={aiLoading}
            aiQuestion={aiQuestion}
            appendAiSuggestion={appendAiSuggestion}
            applyAiSuggestion={applyAiSuggestion}
            availableHistoryResultTableIds={availableHistoryResultTableIds}
            canWriteWorksheets={canWriteWorksheet}
            browseAllProjectWorksheets={browseAllProjectWorksheets}
            collapseSidebarForOutputTable={collapseSidebarForOutputTable}
            copyTableMetadata={copyTableMetadata}
            copyTableMetadataValue={copyTableMetadataValue}
            displayedAiModel={displayedAiModel}
            expandedFolders={expandedFolders}
            historyItems={historyItems}
            i18n={i18n}
            insertAiSuggestion={insertAiSuggestion}
            insertTableSnippet={insertTableSnippet}
            openDataset={openDataset}
            openExplorerPanel={openExplorerPanel}
            openExplorerTable={openExplorerTable}
            openHistoryResultDataset={openHistoryResultDataset}
            openHistorySql={openHistorySql}
            openNewWorksheetDialog={openNewWorksheetDialog}
            openSqlAiPanel={openSqlAiPanel}
            openWorksheet={openWorksheet}
            projectSelected={projectSelected}
            requestAiSuggestion={requestAiSuggestion}
            rowMenuTableId={rowMenuTableId}
            runHistorySql={(item) => {
              if (!canRunSql) {
                setNotice(i18n.t("sqlStudio.permission.queryRequired"), "danger");
                return;
              }
              runHistorySql(item);
            }}
            runPhase={runPhase}
            search={search}
            selectSourceMode={selectSourceMode}
            selectedExplorerTable={selectedExplorerTable}
            selectedExplorerTableId={selectedExplorerTableId}
            setActiveTool={setActiveTool}
            setAiQuestion={setAiQuestion}
            setProjectPickerOpen={setProjectPickerOpen}
            setSearch={setSearch}
            setSelectedExplorerTableId={setSelectedExplorerTableId}
            setSourceMenuOpen={setSourceMenuOpen}
            setWorksheetScope={setWorksheetScope}
            sourceDescription={sourceDescription}
            sourceEngineLabel={sourceEngineLabel}
            sourceIcon={sourceIcon}
            sourceLabel={sourceLabel}
            sourceMenuOpen={sourceMenuOpen}
            sourceMode={sourceMode}
            sqlAiDisabledReason={sqlAiDisabledReason}
            sqlAiEnabled={sqlAiEnabled}
            sqlAiContextResourceCount={sqlAiContextResourceCount}
            sqlAiFocusTick={sqlAiFocusTick}
            toggleFolder={toggleFolder}
            toggleTableMenu={toggleTableMenu}
            visibleFolders={visibleFolders}
            visibleWorksheets={visibleWorksheets}
            worksheetScope={worksheetScope}
            workspace={workspace}
          />
          <SqlStudioEditorSurface
            analyticsTablesPath={analyticsTablesPath}
            editorDocumentPath={editorDocumentPath}
            hasSelection={hasEditorSelection}
            i18n={i18n}
            outputTableName={outputTableName}
            outputTableSqlDraft={outputTableSqlDraft}
            publishFunctionVisible={sourceMode === "objectTypes"}
            publishFunctionDisabled={!ontologyFunctionReadiness.ready || publishingFunction}
            publishFunctionDisabledReason={ontologyFunctionDisabledReason}
            pathHint={pathHint}
            saveDisabled={saveEditorDisabled}
            saving={savingWorksheet}
            selectedModeSwitchLabel={selectedModeSwitchLabel}
            selectedModeSwitchTarget={selectedModeSwitchTarget}
            selectedRunDisabledReason={selectedRunDisabledReason}
            selectedSqlLineCount={selectedSqlLineCount}
            selectedWorksheet={selectedWorksheet}
            sql={sql}
            theme={theme}
            worksheetDirty={worksheetDirty}
            draftStageStatus={draftStageStatus}
            onAskSelection={askSqlAiForSelection}
            onCloseWorksheet={closeWorksheetTab}
            onEditorChange={updateSql}
            onEditorMount={(editor, monaco: SqlStudioMonacoInstance) => {
              editorRef.current = editor;
              monacoRef.current = monaco;
              editorSelectionDisposableRef.current?.dispose();
              editorSelectionDisposableRef.current = editor.onDidChangeCursorSelection(() => updateEditorSelectionState(editor));
              updateEditorSelectionState(editor);
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
                runFromEditorRef.current();
              });
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                saveFromEditorRef.current();
              });
            }}
            onOpenSavedAnalyticsDataset={openSavedAnalyticsDataset}
            onPublishFunction={() => {
              if (!currentProjectId || !selectedWorksheet || !ontologyFunctionReadiness.ready || !ontologyFunctionReadiness.source) return;
              setPublishError(null);
              setPublishTarget({
                projectId: currentProjectId, worksheetId: selectedWorksheet.id, worksheetVersion: selectedWorksheet.version,
                name: selectedWorksheet.name, parameterNames: ontologyFunctionReadiness.source.parameters.map(parameter => parameter.name)
              });
            }}
            onOpenSqlAi={openSqlAiPanel}
            onRestoreVersion={restoreWorksheetVersion}
            onRun={runWithPermission}
            onSave={() => {
              if (!canWriteWorksheet) {
                setNotice(i18n.t("sqlStudio.permission.worksheetWriteRequired"), "danger");
                return;
              }
              if (selectedWorksheet) void saveCurrentWorksheet();
              else void saveScratchpadAsPrivateWorksheet();
            }}
            onSourceModeChange={selectSourceMode}
            resultPane={(
              <ResultPane
                build={activeBuild}
                downloadAllowed={canDownload}
                draftSql={sql}
                execution={execution}
                result={activeResult}
                runningBuild={null}
                runPhase={runPhase}
                runAllowed={canRunSql}
                sourceMode={sourceMode}
                sqlContext={activeSqlContext}
                onBuildOpen={openBuild}
                onDatasetOpen={openResultDataset}
                onEditQuerySql={editQuerySql}
                onResultDatasetOpen={openDataset}
                onRunSql={runWithPermission}
                onSourceModeChange={selectSourceMode}
                onSqlAiOpen={openSqlAiPanel}
              />
            )}
          />
        </div>
      )}

      {projectPickerOpen && workspace ? (
        <ProjectPickerDialog
          workspace={workspace}
          onClose={() => setProjectPickerOpen(false)}
          onSelect={selectProject}
        />
      ) : null}

      {saveOpen ? (
        <SaveWorksheetDialog
          location={saveLocation}
          name={saveName}
          scope={saveScope}
          existingNames={[
            ...(saveScope === "project"
              ? ((workspace?.folders ?? [])
                .find((folder) => folder.id === saveLocation)?.tables.map((table) => table.name) ?? [])
              : (workspace?.worksheets ?? [])
                .filter((worksheet) => worksheet.scope === "private" && worksheet.location === saveLocation)
                .map((worksheet) => worksheet.name))
          ]}
          saving={savingWorksheet}
          onClose={() => {
            setSaveOpen(false);
            setSaveWorksheetId(null);
          }}
          onLocationChange={setSaveLocation}
          onNameChange={setSaveName}
          onScopeChange={setSaveScope}
          onSave={() => void saveWorksheet()}
        />
      ) : null}

      {publishTarget && publishTarget.projectId === currentProjectId ? (
        <SqlStudioPublishFunctionDialog
          defaultName={publishTarget.name}
          error={publishError}
          parameterNames={publishTarget.parameterNames}
          publishing={publishingFunction}
          onClose={() => {
            if (!publishingFunction) setPublishTarget(null);
          }}
          onPublish={(name, apiName) => {
            setPublishingFunction(true);
            setPublishError(null);
            void publishSqlStudioOntologyFunction(
              withProjectIdQuery("/api/sql-studio/ontology-functions", publishTarget.projectId),
              { worksheetId: publishTarget.worksheetId, worksheetVersion: publishTarget.worksheetVersion, name, apiName }
            ).then((response) => {
              setPublishTarget(null);
              setToast(i18n.t("sqlStudio.function.publishSuccess", {
                apiName: response.apiName,
                version: response.version
              }));
              setNotice(null);
            }).catch((error: unknown) => {
              const changed = error instanceof ApiError && error.status === 409
                && (error.body as { code?: string } | null)?.code === "sql_studio_worksheet_version_changed";
              setPublishError(changed ? i18n.t("sqlStudio.publishedSource.changedBeforePublish")
                : error instanceof Error ? error.message : i18n.t("sqlStudio.function.publishFailed"));
            }).finally(() => {
              setPublishingFunction(false);
            });
          }}
        />
      ) : null}
    </section>
  );
}
