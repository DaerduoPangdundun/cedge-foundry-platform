import type { MouseEvent } from "react";
import type {
  SqlStudioBuildRecord,
  SqlStudioExecution, SqlStudioHistoryItem, SqlStudioTable, SqlStudioWorksheet,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";
import { withProjectIdQuery } from "../../../shared/project-query";
import { sqlStudioScratchpadEditorPath, sqlStudioWorksheetEditorPath } from "../editor/sqlStudioEditorDocument";
import { copySqlStudioTextToClipboard } from "../model/sqlStudioClipboard";
import {
  isSqlStudioAbortError, isSqlStudioObjectModeRunnableSql, isSqlStudioObjectModeSql,
  sqlStudioExecutionErrorMessage, sqlStudioObjectTypeQuery
} from "../model/sqlStudioExecution";
import { sqlStudioTablePreviewTable, tableToProjectResource } from "../model/sqlStudioFormatters";
import {
  consumeSqlStudioTableRouteTarget, consumeSqlStudioWorksheetRouteTarget, setSqlStudioTableRouteTarget,
  sqlStudioStarterQueryForTable
} from "../model/sqlStudioRoute";
import {
  isSqlStudioRunRowLimit, isSqlStudioSourceMode, isSqlStudioTool, isWorksheetScope,
  readSqlStudioSession, sqlStudioActiveWorksheetForSession, sqlStudioPrivateWorksheetName,
  sqlStudioWorksheetEditorState
} from "../model/sqlStudioSession";
import {
  DEFAULT_SQL, type SqlStudioRunRowLimit, type SqlStudioSourceMode, type SqlStudioWorksheetScope
} from "../model/sqlStudioTypes";
import {
  sqlStudioMetadataRelationPath,
  type SqlStudioIcebergMetadataKind
} from "../model/sqlStudioMetadataRelations";
import {
  executeSqlStudioQuery, loadSqlStudioTable,
  saveSqlStudioWorksheet, workspaceFromSqlStudioExecutionError
} from "../services/sqlStudioService";
import { sqlStudioDatasetStarterQuery, worksheetDisplayVersion } from "../SqlStudioPanels";
import { hydrateSqlStudioWorkspaceTable } from "../model/sqlStudioResultData";
import type { SqlStudioActionsContext, SqlStudioEditorInstance } from "./sqlStudioActionTypes";
import { createSqlStudioAiActions } from "./createSqlStudioAiActions";

export type { SqlStudioActionsContext } from "./sqlStudioActionTypes";

export function useSqlStudioActions(context: SqlStudioActionsContext) {
  const {
    activeBuild, activeDatasetTable, activeWorksheetId, datasetConsoleOpen, datasetTab,
    datasetTableLoadSerialRef, editorDocumentPath, editorDocumentPathRef, editorRef,
    editorSessionId, expandedFolders,
    i18n, onNavigate, onProjectContextChange, onSelect, projectContextId,
    projectSelected, runAbortControllerRef, runFromEditorRef, runPhase, runRowLimit,
    runSerialRef, running, saveFromEditorRef, saveLocation, saveName,
    saveScope, saveWorksheetId, savedAnalyticsTable, savingWorksheet, scopedSqlStudioPath,
    scratchpadDocumentSerialRef, selectedWorksheet, setActiveTool, setActiveWorksheetId, setAiExchanges,
    setAiLoading, setAiModel, setAiQuestion, setDatasetConsoleFocusTick, setDatasetConsoleOpen,
    setDatasetTab, setDatasetTableId, setDatasetTableLoadingId, setEditorDocumentPath, setExecution,
    setExpandedFolders, setHasEditorSelection, setHiddenSelectedWorksheetId, setNotice,
    setProjectPickerOpen, setProjectSelected, setRowMenuTableId, setRunPhase, setRunRowLimit,
    setSaveLocation, setSaveName, setSaveOpen, setSaveScope, setSaveWorksheetId,
    setSavingWorksheet, setSearch, setSelectedEditorSql, setSelectedExplorerTableId, setSourceMenuOpen,
    setSourceMode, setSql, setToast, setView,
    setVisibleWorksheetIds, setWorksheetDirty, setWorksheetDrafts, setWorksheetScope, setWorkspace,
    sourceMode, sql, visibleResultTable, visibleWorksheets, worksheetDirty,
    worksheetDrafts, worksheetScope, workspace
  } = context;

  function openWorkspaceRouteTarget(response: SqlStudioWorkspace) {
    const target = consumeSqlStudioWorksheetRouteTarget(response);
    if (!target) {
      openTableRouteTarget(response);
      return;
    }
    if (!target.worksheet) {
      setNotice(i18n.t("sqlStudio.routeWorksheetUnavailable", { worksheet: target.worksheetId }));
      return;
    }
    const worksheet = target.worksheet;
    setProjectSelected(true);
    if (isSqlStudioObjectModeSql(worksheet.sql)) setSourceMode("objectTypes");
    setWorksheetScope(worksheet.scope);
    setVisibleWorksheetIds((current) => new Set(current).add(worksheet.id));
    openWorksheet(worksheet, {});
  }

  function openTableRouteTarget(response: SqlStudioWorkspace): boolean {
    const routeTarget = consumeSqlStudioTableRouteTarget(response);
    if (!routeTarget) return false;
    const { table, tableTarget } = routeTarget;
    if (!table) {
      setNotice(i18n.t("sqlStudio.routeTableUnavailable", { table: tableTarget }));
      return false;
    }
    const starterSql = sqlStudioStarterQueryForTable(table);
    setProjectSelected(true);
    openScratchpadEditorDocument(starterSql, `route-${table.id}`);
    setHiddenSelectedWorksheetId(null);
    setWorksheetDirty(false);
    setSaveName(`${table.name} Query`);
    setSaveLocation(table.folder || "raw_data");
    setRunRowLimit(1000);
    setActiveTool("datasources");
    setSourceMode("datasources");
    setExpandedFolders((previous) => new Set(previous).add(table.folder));
    setView("studio");
    setDatasetTableId(null);
    setSearch("");
    setRowMenuTableId(null);
    setSelectedExplorerTableId(table.id);
    setAiExchanges([]);
    setAiQuestion("");
    setAiLoading(false);
    setSelectedEditorSql("");
    setHasEditorSelection(false);
    clearExecutionContext();
    setNotice(null);
    return true;
  }

  function applyWorkspaceSession(response: SqlStudioWorkspace, options: { forceProjectSelected?: boolean } = {}) {
    const persisted = readSqlStudioSession(response.project.id);
    const activeWorksheet = sqlStudioActiveWorksheetForSession(persisted, response.worksheets);
    const nextWorksheetScope = isWorksheetScope(persisted?.worksheetScope)
      ? persisted.worksheetScope
      : activeWorksheet?.scope ?? "private";
    const persistedVisibleWorksheetIds = Array.isArray(persisted?.visibleWorksheetIds)
      ? persisted.visibleWorksheetIds.filter((id): id is string => typeof id === "string")
      : [];
    const defaultVisibleWorksheetIds = response.worksheets
      .filter((worksheet) => worksheet.scope === nextWorksheetScope)
      .map((worksheet) => worksheet.id);
    const nextVisibleWorksheetIds = persistedVisibleWorksheetIds.length
      ? persistedVisibleWorksheetIds
      : defaultVisibleWorksheetIds;
    const nextActiveWorksheetId = activeWorksheet?.id ?? persisted?.activeWorksheetId ?? null;
    const activeIsVisible = nextActiveWorksheetId ? nextVisibleWorksheetIds.includes(nextActiveWorksheetId) : false;
    const stagedDrafts = Object.fromEntries(response.worksheets
      .filter((worksheet) => worksheet.staged)
      .map((worksheet) => [worksheet.id, worksheet.staged!.sql]));

    setProjectSelected(options.forceProjectSelected || Boolean(projectContextId) || persisted?.projectSelected === true || Boolean(response.project.id));
    setActiveWorksheetId(nextActiveWorksheetId);
    setHiddenSelectedWorksheetId(activeIsVisible ? null : persisted?.hiddenSelectedWorksheetId ?? nextActiveWorksheetId);
    setVisibleWorksheetIds(new Set(nextVisibleWorksheetIds));
    setWorksheetDrafts(stagedDrafts);
    setWorksheetScope(nextWorksheetScope);
    if (activeWorksheet) {
      const editorState = sqlStudioWorksheetEditorState(activeWorksheet, stagedDrafts);
      openWorksheetEditorDocument(activeWorksheet.id, editorState.sql);
      setWorksheetDirty(editorState.dirty);
    } else {
      openScratchpadEditorDocument(DEFAULT_SQL, "workspace-session");
      setWorksheetDirty(false);
    }
    setSaveName(typeof persisted?.saveName === "string" ? persisted.saveName : activeWorksheet?.name ?? "Monthly Visits");
    setSaveLocation(typeof persisted?.saveLocation === "string" ? persisted.saveLocation : activeWorksheet?.location ?? "analytics_tables");
    setRunRowLimit(isSqlStudioRunRowLimit(persisted?.runRowLimit) ? persisted.runRowLimit : 1000);
    setActiveTool(isSqlStudioTool(persisted?.activeTool) ? persisted.activeTool : "datasources");
    setSourceMode(isSqlStudioSourceMode(persisted?.sourceMode) ? persisted.sourceMode : "datasources");
    setExpandedFolders(new Set(Array.isArray(persisted?.expandedFolders) ? persisted.expandedFolders.filter((id): id is string => typeof id === "string") : []));
    setView("studio");
    setDatasetTableId(null);
    openWorkspaceRouteTarget(response);
  }


  function selectProject() {
    if (!workspace) return;
    onProjectContextChange({
      id: workspace.project.id,
      kind: "project",
      name: workspace.project.name,
      role: "member",
      icon: "folder-open",
      section: "sqlStudio",
      payload: workspace.project
    });
    setProjectSelected(true);
    setProjectPickerOpen(false);
    setNotice(null);
    applyWorkspaceSession(workspace, { forceProjectSelected: true });
    setActiveTool("datasources");
    setView("studio");
    setDatasetTableId(null);
    setSearch("");
    clearExecutionContext();
    setRowMenuTableId(null);
    setSelectedExplorerTableId(null);
    setAiExchanges([]);
    setAiQuestion("");
    setAiLoading(false);
  }

  function insertTableSnippet(table: SqlStudioTable, metadataKind?: SqlStudioIcebergMetadataKind) {
    const objectMode = sourceMode === "objectTypes";
    const relation = metadataKind ? sqlStudioMetadataRelationPath(table, metadataKind) : `\`${table.rid}\``;
    const snippet = objectMode ? sqlStudioObjectTypeQuery(table) : `SELECT *\nFROM ${relation};`;
    const currentSql = currentEditorSql();
    const nextSql = objectMode
      ? snippet
      : currentSql.trim()
        ? `${currentSql.replace(/\s+$/u, "")}\n\n${snippet}`
        : snippet;
    if (objectMode) {
      openScratchpadEditorDocument(nextSql, `object-type-${table.id}`);
      setHiddenSelectedWorksheetId(null);
      setWorksheetDirty(false);
    } else {
      editorRef.current?.getModel()?.setValue(nextSql);
      updateSql(nextSql);
      setSelectedEditorSql("");
      setHasEditorSelection(false);
      setWorksheetDirty(Boolean(selectedWorksheet));
    }
    if (!objectMode && selectedWorksheet?.scope === "project") {
      setHiddenSelectedWorksheetId(null);
      setVisibleWorksheetIds((previous) => new Set(previous).add(selectedWorksheet.id));
    }
    setView("studio");
    setDatasetTableId(null);
    setActiveTool("datasources");
    setRowMenuTableId(null);
    setSelectedExplorerTableId(table.id);
    setNotice(null);
    clearExecutionContext();
  }

  async function hydrateDatasetTable(table: SqlStudioTable) {
    if (!projectContextId || table.rowCount <= 0 || table.rows.length > 0) return;
    const loadSerial = datasetTableLoadSerialRef.current + 1;
    datasetTableLoadSerialRef.current = loadSerial;
    setDatasetTableLoadingId(table.id);
    try {
      const search = new URLSearchParams({ tableId: table.id });
      if (table.resourceId) search.set("resourceId", table.resourceId);
      const response = await loadSqlStudioTable(withProjectIdQuery(`/api/sql-studio/table?${search.toString()}`, projectContextId));
      if (datasetTableLoadSerialRef.current !== loadSerial || response.projectId !== projectContextId) return;
      setWorkspace((current) => current ? hydrateSqlStudioWorkspaceTable(current, response.table) : current);
    } catch (error) {
      if (datasetTableLoadSerialRef.current !== loadSerial) return;
      setNotice(error instanceof Error ? error.message : i18n.t("sqlStudio.unavailable"), "danger");
    } finally {
      if (datasetTableLoadSerialRef.current === loadSerial) setDatasetTableLoadingId(null);
    }
  }

  function openExplorerTable(table: SqlStudioTable) {
    setSelectedExplorerTableId(table.id);
    setRowMenuTableId(null);
    setNotice(null);
    if (sourceMode === "objectTypes") {
      setDatasetTableId(null);
      clearExecutionContext();
      setView("studio");
      return;
    }
    setDatasetTableId(table.id);
    setDatasetTab("preview");
    setDatasetConsoleOpen(false);
    clearExecutionContext();
    setView("dataset");
    void hydrateDatasetTable(table);
  }

  function openWorksheet(worksheet: SqlStudioWorksheet, drafts = worksheetDrafts) {
    const nextEditorState = sqlStudioWorksheetEditorState(worksheet, drafts);
    openWorksheetEditorDocument(worksheet.id, nextEditorState.sql);
    setHiddenSelectedWorksheetId(null);
    setSaveName(worksheet.name);
    setSaveLocation(worksheet.location);
    setWorksheetDirty(nextEditorState.dirty);
    setView("studio");
    setDatasetTableId(null);
    clearExecutionContext();
  }

  function closeWorksheetTab() {
    if (!selectedWorksheet) return;
    const nextWorksheet = visibleWorksheets.find((worksheet) => worksheet.id !== selectedWorksheet.id) ?? null;
    setVisibleWorksheetIds((previous) => {
      const next = new Set(previous);
      next.delete(selectedWorksheet.id);
      return next;
    });
    setHiddenSelectedWorksheetId(null);
    setWorksheetDirty(false);
    clearExecutionContext();
    setView("studio");
    setDatasetTableId(null);
    if (nextWorksheet) {
      const nextEditorState = sqlStudioWorksheetEditorState(nextWorksheet, worksheetDrafts);
      openWorksheetEditorDocument(nextWorksheet.id, nextEditorState.sql);
      setSaveName(nextWorksheet.name);
      setSaveLocation(nextWorksheet.location);
      setWorksheetDirty(nextEditorState.dirty);
      return;
    }
    openScratchpadEditorDocument(DEFAULT_SQL, "worksheet-closed");
  }

  function browseAllProjectWorksheets() {
    if (!projectSelected || !workspace) return;
    const projectWorksheets = workspace.worksheets.filter((worksheet) => worksheet.scope === "project");
    setWorksheetScope("project");
    setVisibleWorksheetIds((previous) => {
      const next = new Set(previous);
      projectWorksheets.forEach((worksheet) => next.add(worksheet.id));
      return next;
    });
    if (!selectedWorksheet && projectWorksheets[0]) {
      openWorksheet(projectWorksheets[0]);
    }
  }

  function replaceEditorDocument(path: string, nextSql: string) {
    editorDocumentPathRef.current = path;
    setEditorDocumentPath(path);
    setSql(nextSql);
    setSelectedEditorSql("");
    setHasEditorSelection(false);
  }

  function openScratchpadEditorDocument(nextSql: string, origin: string) {
    scratchpadDocumentSerialRef.current += 1;
    setActiveWorksheetId(null);
    replaceEditorDocument(
      sqlStudioScratchpadEditorPath(editorSessionId, scratchpadDocumentSerialRef.current, origin),
      nextSql
    );
  }

  function openWorksheetEditorDocument(worksheetId: string, nextSql: string) {
    setActiveWorksheetId(worksheetId);
    replaceEditorDocument(sqlStudioWorksheetEditorPath(editorSessionId, worksheetId), nextSql);
  }

  function clearExecutionContext() {
    runAbortControllerRef.current?.abort();
    runAbortControllerRef.current = null;
    runSerialRef.current += 1;
    setExecution(null);
    setRunPhase("idle");
  }

  function updateSql(nextSql: string, documentPath = editorDocumentPath) {
    if (documentPath !== editorDocumentPathRef.current) return;
    setSql(nextSql);
    if (!selectedWorksheet) return;
    if (nextSql !== selectedWorksheet.sql) {
      setWorksheetDirty(true);
      setWorksheetDrafts((previous) => ({
        ...previous,
        [selectedWorksheet.id]: nextSql
      }));
      if (selectedWorksheet.scope === "project") {
        setHiddenSelectedWorksheetId(null);
        setVisibleWorksheetIds((previous) => new Set(previous).add(selectedWorksheet.id));
      }
    } else {
      setWorksheetDirty(false);
      setWorksheetDrafts((previous) => {
        if (!(selectedWorksheet.id in previous)) return previous;
        const next = { ...previous };
        delete next[selectedWorksheet.id];
        return next;
      });
    }
  }

  async function runSql(nextSql = sql) {
    if (!nextSql.trim() || running) return;
    setExecution(null);
    setNotice(null);
    if (sourceMode === "objectTypes" && !isSqlStudioObjectModeRunnableSql(nextSql)) {
      setNotice(i18n.t("sqlStudio.objectMode.readOnlyNotice"));
      return;
    }
    if (sourceMode === "datasources" && isSqlStudioObjectModeSql(nextSql)) {
      setNotice(i18n.t("sqlStudio.mode.objectSqlInDataNotice"));
      return;
    }
    const runId = runSerialRef.current + 1;
    runSerialRef.current = runId;
    const controller = new AbortController();
    runAbortControllerRef.current = controller;
    const isCurrentRun = () => runSerialRef.current === runId && runAbortControllerRef.current === controller;
    setRunPhase("executing");
    try {
      const response = await executeSqlStudioQuery(scopedSqlStudioPath("/api/sql-studio/execute?view=summary"), {
        rowLimit: runRowLimit,
        sql: nextSql,
        sourceMode,
        worksheetId: activeWorksheetId
      }, controller.signal);
      if (!isCurrentRun()) return;
      setWorkspace(response.workspace);
      setAiModel(response.workspace.ai?.model ?? null);
      setExecution(response.execution);
      setView("studio");
    } catch (error) {
      if (isCurrentRun() && !isSqlStudioAbortError(error)) {
        const errorWorkspace = workspaceFromSqlStudioExecutionError(error, workspace);
        if (errorWorkspace) {
          setWorkspace(errorWorkspace);
          setAiModel(errorWorkspace.ai?.model ?? null);
        }
        setNotice(sqlStudioExecutionErrorMessage(error, i18n), "danger");
      }
    } finally {
      if (isCurrentRun()) {
        runAbortControllerRef.current = null;
        setRunPhase("idle");
      }
    }
  }

  function cancelRun() {
    if (runPhase === "idle") return;
    runAbortControllerRef.current?.abort();
    runAbortControllerRef.current = null;
    runSerialRef.current += 1;
    setRunPhase("idle");
    setNotice(null);
    setToast(i18n.t("sqlStudio.toast.queryCanceled"));
  }

  function currentEditorSql() {
    return editorRef.current?.getModel()?.getValue() ?? sql;
  }

  function selectedSqlOrWorksheetSql() {
    return editorSqlContext().sql;
  }

  function editorSqlContext(): { sql: string; sqlContext: "selection" | "worksheet" } {
    const editor = editorRef.current;
    const selection = editor?.getSelection();
    const model = editor?.getModel();
    if (selection && model && !selection.isEmpty()) {
      const selectedSql = model.getValueInRange(selection);
      if (selectedSql.trim()) return { sql: selectedSql, sqlContext: "selection" };
    }
    return { sql: currentEditorSql(), sqlContext: "worksheet" };
  }

  function runSelectedOrWorksheetSql() {
    void runSql(selectedSqlOrWorksheetSql());
  }

  runFromEditorRef.current = runSelectedOrWorksheetSql;

  function runWorksheetSql() {
    void runSql(currentEditorSql());
  }

  function updateEditorSelectionState(editor: SqlStudioEditorInstance) {
    const selection = editor.getSelection();
    const model = editor.getModel();
    const selectedSql = selection && model && !selection.isEmpty()
      ? model.getValueInRange(selection)
      : "";
    const trimmedSelectedSql = selectedSql.trim();
    setSelectedEditorSql(trimmedSelectedSql ? selectedSql : "");
    setHasEditorSelection(Boolean(trimmedSelectedSql));
  }

  async function saveWorksheet() {
    const nextSql = currentEditorSql();
    if (!saveName.trim() || !nextSql.trim()) return;
    const nextScope = saveScope;
    const sourceWorksheet = saveWorksheetId
      ? workspace?.worksheets.find((worksheet) => worksheet.id === saveWorksheetId) ?? null
      : null;
    setSavingWorksheet(true);
    setNotice(null);
    try {
      const response = await saveSqlStudioWorksheet(scopedSqlStudioPath("/api/sql-studio/worksheets?view=summary"), {
        ...(saveWorksheetId ? { id: saveWorksheetId } : {}),
        ...(sourceWorksheet ? { baseVersion: sourceWorksheet.version } : {}),
        name: saveName,
        location: saveLocation,
        scope: nextScope,
        sql: nextSql
      });
      setWorkspace(response.workspace);
      setAiModel(response.workspace.ai?.model ?? null);
      openWorksheetEditorDocument(response.worksheet.id, response.worksheet.sql);
      setHiddenSelectedWorksheetId(response.worksheet.scope === "project" ? response.worksheet.id : null);
      setWorksheetScope(response.worksheet.scope);
      setVisibleWorksheetIds((previous) => {
        if (response.worksheet.scope === "private") return new Set(previous).add(response.worksheet.id);
        return new Set([...previous].filter((id) => id !== response.worksheet.id));
      });
      setSaveName(response.worksheet.name);
      setSaveLocation(response.worksheet.location);
      setWorksheetDrafts((previous) => {
        if (!(response.worksheet.id in previous)) return previous;
        const next = { ...previous };
        delete next[response.worksheet.id];
        return next;
      });
      setWorksheetDirty(false);
      setSaveOpen(false);
      setSaveWorksheetId(null);
      setToast(i18n.t(
        sourceWorksheet && sourceWorksheet.scope !== response.worksheet.scope
          ? "sqlStudio.toast.worksheetMovedToProject"
          : response.worksheet.scope === "private"
            ? "sqlStudio.toast.privateWorksheetCreated"
            : "sqlStudio.toast.projectWorksheetCreated",
        { name: response.worksheet.name }
      ));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("sqlStudio.error.worksheetSaveFailed"));
    } finally {
      setSavingWorksheet(false);
    }
  }

  async function saveCurrentWorksheet() {
    if (!selectedWorksheet || !worksheetDirty || savingWorksheet) return;
    const nextSql = currentEditorSql();
    if (!nextSql.trim()) return;
    setSavingWorksheet(true);
    setNotice(null);
    try {
      const response = await saveSqlStudioWorksheet(scopedSqlStudioPath("/api/sql-studio/worksheets?view=summary"), {
        id: selectedWorksheet.id,
        baseVersion: selectedWorksheet.version,
        name: selectedWorksheet.name,
        location: selectedWorksheet.location,
        scope: selectedWorksheet.scope,
        sql: nextSql
      });
      setWorkspace(response.workspace);
      setAiModel(response.workspace.ai?.model ?? null);
      openWorksheetEditorDocument(response.worksheet.id, response.worksheet.sql);
      setHiddenSelectedWorksheetId(null);
      setWorksheetScope(response.worksheet.scope);
      setVisibleWorksheetIds((previous) => new Set(previous).add(response.worksheet.id));
      setSaveName(response.worksheet.name);
      setSaveLocation(response.worksheet.location);
      setWorksheetDrafts((previous) => {
        if (!(response.worksheet.id in previous)) return previous;
        const next = { ...previous };
        delete next[response.worksheet.id];
        return next;
      });
      setWorksheetDirty(false);
      setToast(i18n.t("sqlStudio.toast.worksheetSaved", { name: response.worksheet.name }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("sqlStudio.error.worksheetSaveFailed"));
    } finally {
      setSavingWorksheet(false);
    }
  }

  async function saveScratchpadAsPrivateWorksheet() {
    const nextSql = currentEditorSql();
    if (!nextSql.trim() || savingWorksheet) return;
    setSavingWorksheet(true);
    setNotice(null);
    try {
      const response = await saveSqlStudioWorksheet(scopedSqlStudioPath("/api/sql-studio/worksheets?view=summary"), {
        name: sqlStudioPrivateWorksheetName(
          i18n.locale,
          i18n.t("sqlStudio.saveDialog.defaultWorksheetName")
        ),
        location: "analytics_tables",
        scope: "private",
        sql: nextSql
      });
      setWorkspace(response.workspace);
      setAiModel(response.workspace.ai?.model ?? null);
      openWorksheetEditorDocument(response.worksheet.id, response.worksheet.sql);
      setHiddenSelectedWorksheetId(null);
      setWorksheetScope("private");
      setVisibleWorksheetIds((previous) => new Set(previous).add(response.worksheet.id));
      setSaveName(response.worksheet.name);
      setSaveLocation(response.worksheet.location);
      setWorksheetDrafts((previous) => {
        if (!(response.worksheet.id in previous)) return previous;
        const next = { ...previous };
        delete next[response.worksheet.id];
        return next;
      });
      setWorksheetDirty(false);
      clearExecutionContext();
      setActiveTool("datasources");
      setSourceMode("datasources");
      setSourceMenuOpen(false);
      setExpandedFolders(new Set());
      setRowMenuTableId(null);
      setSaveOpen(false);
      setToast(i18n.t("sqlStudio.toast.privateWorksheetCreated", { name: response.worksheet.name }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("sqlStudio.error.worksheetSaveFailed"));
    } finally {
      setSavingWorksheet(false);
    }
  }

  function saveSelectedOrScratchpadWorksheet() {
    if (selectedWorksheet) {
      void saveCurrentWorksheet();
    } else {
      void saveScratchpadAsPrivateWorksheet();
    }
  }

  saveFromEditorRef.current = saveSelectedOrScratchpadWorksheet;

  const aiActions = createSqlStudioAiActions({
    ...context,
    clearExecutionContext,
    editorSqlContext,
    runSql
  });

  function openDataset(table: SqlStudioTable | null) {
    if (!table) return;
    const resource = tableToProjectResource(table, workspace?.project.id ?? "sql-studio");
    onSelect({
      type: "sqlStudioDataset",
      id: table.id,
      payload: {
        ...resource,
        previewTable: sqlStudioTablePreviewTable(table)
      }
    });
    setSqlStudioTableRouteTarget(table.id);
    onNavigate("datasetPreview");
  }

  function openResultDataset() {
    openDataset(visibleResultTable);
  }

  function openHistoryResultDataset(item: SqlStudioHistoryItem) {
    const resultTable = item.resultTableId
      ? (workspace?.folders ?? []).flatMap((folder) => folder.tables).find((table) => table.id === item.resultTableId) ?? null
      : null;
    openDataset(resultTable);
  }

  function openSavedAnalyticsDataset() {
    openDataset(savedAnalyticsTable);
  }

  function openBuild() {
    if (!activeBuild) return;
    setView("build");
  }

  function openLineage() {
    setView("lineage");
  }

  function selectSourceMode(nextMode: SqlStudioSourceMode) {
    if (nextMode === sourceMode) {
      setSourceMenuOpen(false);
      return;
    }
    setSourceMode(nextMode);
    setSourceMenuOpen(false);
    setActiveTool("datasources");
    clearExecutionContext();
    setDatasetTableId(null);
    setRowMenuTableId(null);
    setSelectedExplorerTableId(null);
    setNotice(null);
    setView("studio");
  }

  function toggleFolder(folderId: string) {
    setRowMenuTableId(null);
    if (expandedFolders.has(folderId)) {
      setExpandedFolders((previous) => {
        const next = new Set(previous);
        next.delete(folderId);
        return next;
      });
      return;
    }
    setExpandedFolders((previous) => new Set(previous).add(folderId));
  }

  function toggleTableMenu(event: MouseEvent, tableId: string) {
    event.preventDefault();
    event.stopPropagation();
    setRowMenuTableId((current) => current === tableId ? null : tableId);
  }

  function copyTableMetadataValue(table: SqlStudioTable, kind: "path" | "rid") {
    const value = kind === "rid" ? table.rid : table.path;
    setRowMenuTableId(null);
    void copySqlStudioTextToClipboard(value)
      .then(() => {
        setToast(i18n.t(kind === "rid" ? "sqlStudio.copiedRid" : "sqlStudio.copiedPath", { name: table.name }));
      })
      .catch(() => {
        setNotice(i18n.t("sqlStudio.copyFailed"));
      });
  }

  function copyTableMetadata(event: MouseEvent, table: SqlStudioTable, kind: "path" | "rid") {
    event.preventDefault();
    event.stopPropagation();
    copyTableMetadataValue(table, kind);
  }

  function openSaveDialog(targetScope?: SqlStudioWorksheetScope) {
    setToast(null);
    setSaveWorksheetId(selectedWorksheet?.id ?? null);
    setSaveScope(targetScope ?? selectedWorksheet?.scope ?? worksheetScope);
    if (selectedWorksheet) {
      setSaveName(selectedWorksheet.name);
      setSaveLocation(selectedWorksheet.location);
    }
    setSaveOpen(true);
  }

  function openNewWorksheetDialog() {
    setToast(null);
    setSaveWorksheetId(null);
    setSaveScope(worksheetScope);
    setSaveName(i18n.t("sqlStudio.saveDialog.defaultWorksheetName"));
    setSaveLocation("analytics_tables");
    setSaveOpen(true);
  }

  function toggleDatasetConsole() {
    setDatasetTab("preview");
    if (datasetTab !== "preview" || !datasetConsoleOpen) {
      setDatasetConsoleOpen(true);
      setDatasetConsoleFocusTick((tick) => tick + 1);
      return;
    }
    setDatasetConsoleOpen(false);
  }

  function openDatasetConsoleInStudio(starterSql = activeDatasetTable ? sqlStudioDatasetStarterQuery(activeDatasetTable) : sql) {
    const sourceTable = activeDatasetTable;
    openScratchpadEditorDocument(
      starterSql,
      sourceTable ? `dataset-${sourceTable.id}` : "dataset-console"
    );
    setHiddenSelectedWorksheetId(null);
    setWorksheetDirty(false);
    clearExecutionContext();
    setNotice(null);
    setSourceMode("datasources");
    setActiveTool("datasources");
    setSearch("");
    if (sourceTable) {
      setExpandedFolders((previous) => new Set(previous).add(sourceTable.folder));
      setSelectedExplorerTableId(sourceTable.id);
      setRowMenuTableId(null);
    }
    setView("studio");
  }

  function runDatasetConsoleInStudio(starterSql: string) {
    openDatasetConsoleInStudio(starterSql);
    void runSql(starterSql);
  }

  function saveDatasetConsoleAsWorksheet(starterSql: string) {
    const sourceTable = activeDatasetTable;
    openDatasetConsoleInStudio(starterSql);
    clearExecutionContext();
    setSaveName(sourceTable ? `${sourceTable.name} Query` : i18n.t("sqlStudio.saveDialog.defaultWorksheetName"));
    setSaveLocation("analytics_tables");
    setSaveScope("private");
    setSaveWorksheetId(null);
    setSaveOpen(true);
  }

  function editQuerySql(querySql: string) {
    updateSql(querySql);
    clearExecutionContext();
    setView("studio");
    setToast(i18n.t("sqlStudio.toast.queryLoadedForEditing"));
    window.setTimeout(() => editorRef.current?.focus(), 0);
  }

  function restoreWorksheetVersion(version: NonNullable<SqlStudioWorksheet["versions"]>[number]) {
    if (!selectedWorksheet) return;
    updateSql(version.sql);
    clearExecutionContext();
    setWorksheetDirty(version.sql !== selectedWorksheet.sql);
    setToast(i18n.t("sqlStudio.toast.worksheetVersionRestored", {
      version: i18n.number(worksheetDisplayVersion({ ...selectedWorksheet, version: version.version }))
    }));
    window.setTimeout(() => editorRef.current?.focus(), 0);
  }

  function openHistorySql(item: SqlStudioHistoryItem) {
    const historySql = item.sql?.trim();
    if (!historySql) return;
    updateSql(historySql);
    clearExecutionContext();
    setView("studio");
    setToast(i18n.t("sqlStudio.toast.historySqlLoadedForEditing"));
    window.setTimeout(() => editorRef.current?.focus(), 0);
  }

  function runHistorySql(item: SqlStudioHistoryItem) {
    const historySql = item.sql?.trim();
    if (!historySql) return;
    openHistorySql(item);
    void runSql(historySql);
  }


  return {
    openWorkspaceRouteTarget,
    applyWorkspaceSession,
    selectProject,
    insertTableSnippet,
    hydrateDatasetTable,
    openExplorerTable,
    openWorksheet,
    closeWorksheetTab,
    browseAllProjectWorksheets,
    replaceEditorDocument,
    openScratchpadEditorDocument,
    openWorksheetEditorDocument,
    clearExecutionContext,
    updateSql,
    runSql,
    cancelRun,
    currentEditorSql,
    selectedSqlOrWorksheetSql,
    editorSqlContext,
    runSelectedOrWorksheetSql,
    runWorksheetSql,
    updateEditorSelectionState,
    saveWorksheet,
    saveCurrentWorksheet,
    saveScratchpadAsPrivateWorksheet,
    saveSelectedOrScratchpadWorksheet,
    ...aiActions,
    openDataset,
    openResultDataset,
    openHistoryResultDataset,
    openSavedAnalyticsDataset,
    openBuild,
    openLineage,
    selectSourceMode,
    toggleFolder,
    toggleTableMenu,
    copyTableMetadataValue,
    copyTableMetadata,
    openSaveDialog,
    openNewWorksheetDialog,
    toggleDatasetConsole,
    openDatasetConsoleInStudio,
    runDatasetConsoleInStudio,
    saveDatasetConsoleAsWorksheet,
    editQuerySql,
    restoreWorksheetVersion,
    openHistorySql,
    runHistorySql
  };
}
