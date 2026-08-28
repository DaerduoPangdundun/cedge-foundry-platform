import { Button, Icon, InputGroup, Tag, type IconName } from "@blueprintjs/core";
import { WatsonxAi } from "@carbon/icons-react";
import type { Dispatch, MouseEvent, SetStateAction } from "react";
import type {
  SqlStudioAiModelSelection,
  SqlStudioAiSuggestionResponse,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import { EmptyWorksheets, HistoryPanel, SqlAiPanel, type SqlAiExchange, type SqlStudioSqlContext, worksheetDisplayVersion } from "../SqlStudioPanels";
import type { SqlStudioIcebergMetadataKind } from "../model/sqlStudioMetadataRelations";
import type { SqlStudioRunPhase, SqlStudioSourceMode, SqlStudioTool, SqlStudioWorksheetScope } from "../model/sqlStudioTypes";
import { SqlStudioResourceDetails } from "./SqlStudioResourceDetails";

export interface SqlStudioSidebarProps {
  activeSqlContext: SqlStudioSqlContext;
  activeTool: SqlStudioTool;
  activeWorksheetId: string | null;
  aiExchanges: SqlAiExchange[];
  aiLoading: boolean;
  aiQuestion: string;
  availableHistoryResultTableIds: Set<string>;
  canWriteWorksheets: boolean;
  collapseSidebarForOutputTable: boolean;
  displayedAiModel: SqlStudioAiModelSelection | null;
  expandedFolders: Set<string>;
  historyItems: SqlStudioHistoryItem[];
  i18n: I18nApi;
  projectSelected: boolean;
  rowMenuTableId: string | null;
  runPhase: SqlStudioRunPhase;
  search: string;
  selectedExplorerTable: SqlStudioTable | null;
  selectedExplorerTableId: string | null;
  sourceDescription: string;
  sourceEngineLabel: string;
  sourceIcon: IconName;
  sourceLabel: string;
  sourceMenuOpen: boolean;
  sourceMode: SqlStudioSourceMode;
  sqlAiDisabledReason?: string;
  sqlAiEnabled: boolean;
  sqlAiContextResourceCount: number;
  sqlAiFocusTick: number;
  visibleFolders: SqlStudioWorkspaceResponse["folders"];
  visibleWorksheets: SqlStudioWorksheet[];
  worksheetScope: SqlStudioWorksheetScope;
  workspace: SqlStudioWorkspaceResponse | null;
  appendAiSuggestion: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  applyAiSuggestion: (suggestion: SqlStudioAiSuggestionResponse["suggestion"], runAfterApply: boolean) => void;
  browseAllProjectWorksheets: () => void;
  copyTableMetadata: (event: MouseEvent, table: SqlStudioTable, kind: "path" | "rid") => void;
  copyTableMetadataValue: (table: SqlStudioTable, kind: "path" | "rid") => void;
  insertAiSuggestion: (suggestion: SqlStudioAiSuggestionResponse["suggestion"]) => void;
  insertTableSnippet: (table: SqlStudioTable, metadataKind?: SqlStudioIcebergMetadataKind) => void;
  openDataset: (table: SqlStudioTable | null) => void;
  openExplorerPanel: () => void;
  openExplorerTable: (table: SqlStudioTable) => void;
  openHistoryResultDataset: (item: SqlStudioHistoryItem) => void;
  openHistorySql: (item: SqlStudioHistoryItem) => void;
  openNewWorksheetDialog: () => void;
  openSqlAiPanel: () => void;
  openWorksheet: (worksheet: SqlStudioWorksheet) => void;
  requestAiSuggestion: (questionOverride?: string) => Promise<void>;
  runHistorySql: (item: SqlStudioHistoryItem) => void;
  selectSourceMode: (mode: SqlStudioSourceMode) => void;
  setActiveTool: (tool: SqlStudioTool) => void;
  setAiQuestion: (question: string) => void;
  setProjectPickerOpen: (open: boolean) => void;
  setSearch: (search: string) => void;
  setSelectedExplorerTableId: (tableId: string | null) => void;
  setSourceMenuOpen: Dispatch<SetStateAction<boolean>>;
  setWorksheetScope: (scope: SqlStudioWorksheetScope) => void;
  toggleFolder: (folderId: string) => void;
  toggleTableMenu: (event: MouseEvent, tableId: string) => void;
}

export function SqlStudioSidebar(props: SqlStudioSidebarProps) {
  const {
    activeSqlContext,
    activeTool,
    activeWorksheetId,
    aiExchanges,
    aiLoading,
    aiQuestion,
    appendAiSuggestion,
    applyAiSuggestion,
    availableHistoryResultTableIds,
    canWriteWorksheets,
    browseAllProjectWorksheets,
    collapseSidebarForOutputTable,
    copyTableMetadata,
    copyTableMetadataValue,
    displayedAiModel,
    expandedFolders,
    historyItems,
    i18n,
    insertAiSuggestion,
    insertTableSnippet,
    openDataset,
    openExplorerPanel,
    openExplorerTable,
    openHistoryResultDataset,
    openHistorySql,
    openNewWorksheetDialog,
    openSqlAiPanel,
    openWorksheet,
    projectSelected,
    requestAiSuggestion,
    rowMenuTableId,
    runHistorySql,
    runPhase,
    search,
    selectSourceMode,
    selectedExplorerTable,
    selectedExplorerTableId,
    setActiveTool,
    setAiQuestion,
    setProjectPickerOpen,
    setSearch,
    setSelectedExplorerTableId,
    setSourceMenuOpen,
    setWorksheetScope,
    sourceDescription,
    sourceEngineLabel,
    sourceIcon,
    sourceLabel,
    sourceMenuOpen,
    sourceMode,
    sqlAiDisabledReason,
    sqlAiEnabled,
    sqlAiContextResourceCount,
    sqlAiFocusTick,
    toggleFolder,
    toggleTableMenu,
    visibleFolders,
    visibleWorksheets,
    worksheetScope,
    workspace
  } = props;
  return (
    <>
          <aside className="sql-studio-mode-rail" aria-label={i18n.t("sqlStudio.toolsAria")}>
            <button aria-label={i18n.t("sqlStudio.tool.explorer")} className={activeTool === "datasources" ? "is-active" : ""} data-tooltip={i18n.t("sqlStudio.tool.explorer")} type="button" onClick={openExplorerPanel}>
              <Icon icon="console" />
            </button>
            <button aria-label={i18n.t("sqlStudio.tool.history")} className={activeTool === "history" ? "is-active" : ""} data-tooltip={i18n.t("sqlStudio.tool.history")} type="button" onClick={() => setActiveTool("history")}>
              <Icon icon="history" />
            </button>
            <button
              aria-label={i18n.t("sqlStudio.tool.sqlAi")}
              className={activeTool === "sqlAi" ? "is-active" : ""}
              data-tooltip={sqlAiDisabledReason ?? i18n.t("sqlStudio.tool.ai")}
              disabled={!sqlAiEnabled}
              title={sqlAiDisabledReason}
              type="button"
              onClick={openSqlAiPanel}
            >
              <WatsonxAi className="sql-studio-mode-rail-carbon-icon" />
            </button>
          </aside>

          {collapseSidebarForOutputTable ? null : (
          <aside className={`sql-studio-sidebar ${activeTool === "sqlAi" ? "is-ai" : ""}`}>
            {activeTool !== "sqlAi" ? (
            <div className="sql-studio-run-against">
              <strong>{i18n.t("sqlStudio.runQueriesAgainst")}</strong>
              <div className="sql-studio-source-picker">
                <Button
                  aria-expanded={sourceMenuOpen}
                  aria-haspopup="menu"
                  icon={sourceIcon}
                  onClick={() => setSourceMenuOpen((open) => !open)}
                  rightIcon="caret-down"
                  small
                >
                  {sourceLabel}
                </Button>
                {sourceMenuOpen ? (
                  <div className="sql-studio-source-menu" role="menu" aria-label={i18n.t("sqlStudio.runQueriesAgainst")}>
                    <button
                      className={sourceMode === "datasources" ? "is-active" : ""}
                      role="menuitem"
                      type="button"
                      onClick={() => selectSourceMode("datasources")}
                    >
                      <Icon icon="panel-table" />
                      <span>
                        <strong>{i18n.t("sqlStudio.mode.data")}</strong>
                        <small>{i18n.t("sqlStudio.mode.dataMenuDescription")}</small>
                      </span>
                    </button>
                    <button
                      className={sourceMode === "objectTypes" ? "is-active" : ""}
                      role="menuitem"
                      type="button"
                      onClick={() => selectSourceMode("objectTypes")}
                    >
                      <Icon icon="cube" />
                      <span>
                        <strong>{i18n.t("sqlStudio.mode.object")}</strong>
                        <small>{i18n.t("sqlStudio.mode.objectDescription")}</small>
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="sql-studio-source-engine">
                <Tag minimal icon={sourceIcon}>{sourceMode === "datasources" ? workspace?.project.name ?? sourceEngineLabel : sourceEngineLabel}</Tag>
                <span>{sourceDescription}</span>
              </div>
            </div>
            ) : null}
            {activeTool === "datasources" ? (
              <>
                {projectSelected ? (
                  <div className="sql-studio-tree-panel">
                    <div className="sql-studio-tree-search">
                      <InputGroup leftIcon="search" placeholder={i18n.t("sqlStudio.search")} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
                      <Button
                        aria-label={i18n.t("sqlStudio.browseProject")}
                        disabled={!workspace}
                        icon="briefcase"
                        small
                        onClick={() => setProjectPickerOpen(true)}
                      />
                    </div>
                    <div className="sql-studio-tree" role="tree">
                      <div className="sql-studio-tree-row project">
                        <Icon className="sql-studio-tree-chevron" icon="chevron-down" />
                        <Icon className="sql-studio-tree-folder-icon" icon="folder-open" />
                        <strong>{workspace?.project.name ?? "sql-studio"}</strong>
                      </div>
                      {visibleFolders.map((folder) => {
                        const expanded = expandedFolders.has(folder.id);
                        return (
                        <div className={`sql-studio-folder ${expanded ? "is-expanded" : ""}`} key={folder.id}>
                          <button
                            aria-expanded={expanded}
                            className="sql-studio-tree-row folder"
                            type="button"
                            onClick={() => toggleFolder(folder.id)}
                          >
                            <Icon className="sql-studio-tree-chevron" icon={expanded ? "chevron-down" : "chevron-right"} />
                            <Icon className="sql-studio-tree-folder-icon" icon="folder-close" />
                            <span>{folder.name}</span>
                            <span className="sql-studio-row-actions" aria-hidden="true">
                              <Icon icon="more" />
                            </span>
                          </button>
                          {expanded ? folder.tables.map((table) => (
                            <div
                              className={`sql-studio-tree-row table ${selectedExplorerTableId === table.id ? "is-active" : ""}`}
                              key={table.id}
                              onClick={() => openExplorerTable(table)}
                            >
                              <button
                                aria-pressed={selectedExplorerTableId === table.id}
                                className="sql-studio-tree-row-main"
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openExplorerTable(table);
                                }}
                              >
                                <span className="sql-studio-tree-spacer" aria-hidden="true" />
                                <Icon className="sql-studio-tree-table-icon" icon={sourceMode === "objectTypes" ? "cube" : "th"} />
                                <span>{table.name}</span>
                              </button>
                              <span className="sql-studio-row-actions">
                                <button
                                  aria-label={i18n.t(sourceMode === "objectTypes" ? "sqlStudio.objectMode.insertQuery" : "sqlStudio.insertIntoCode")}
                                  className="sql-studio-action-hit sql-studio-insert-action"
                                  type="button"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    insertTableSnippet(table);
                                  }}
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                  }}
                                >
                                  <Icon icon="add" />
                                  <span className="sql-studio-action-tooltip">
                                    {i18n.t(sourceMode === "objectTypes" ? "sqlStudio.objectMode.insertQuery" : "sqlStudio.insertIntoCode")}
                                  </span>
                                </button>
                                <button
                                  aria-expanded={rowMenuTableId === table.id}
                                  aria-label={i18n.t("sqlStudio.moreResourceActions")}
                                  className="sql-studio-action-hit"
                                  type="button"
                                  onClick={(event) => toggleTableMenu(event, table.id)}
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                  }}
                                >
                                  <Icon icon="more" />
                                </button>
                                {rowMenuTableId === table.id ? (
                                  <span className="sql-studio-row-copy-menu" role="menu">
                                    <button
                                      role="menuitem"
                                      type="button"
                                      onClick={(event) => copyTableMetadata(event, table, "rid")}
                                    >
                                      <Icon icon="clipboard" /> {i18n.t("sqlStudio.copyRid")}
                                    </button>
                                    <button
                                      role="menuitem"
                                      type="button"
                                      onClick={(event) => copyTableMetadata(event, table, "path")}
                                    >
                                      <Icon icon="clipboard" /> {i18n.t("sqlStudio.copyPath")}
                                    </button>
                                  </span>
                                ) : null}
                              </span>
                            </div>
                          )) : null}
                        </div>
                      )})}
                    </div>
                    {selectedExplorerTable ? (
                      <SqlStudioResourceDetails
                        i18n={i18n}
                        sourceMode={sourceMode}
                        table={selectedExplorerTable}
                        onClose={() => setSelectedExplorerTableId(null)}
                        onCopyMetadata={(kind) => copyTableMetadataValue(selectedExplorerTable, kind)}
                        onInsertMetadataRelation={(kind) => insertTableSnippet(selectedExplorerTable, kind)}
                        onInsertTable={() => insertTableSnippet(selectedExplorerTable)}
                        onOpenDataset={() => openDataset(selectedExplorerTable)}
                      />
                    ) : null}
                  </div>
                ) : (
                  <div className="sql-studio-empty-project">
                    <Icon icon="archive" size={52} />
                    <strong>{i18n.t("sqlStudio.noProjectSelected")}</strong>
                    <Button icon="add" onClick={() => setProjectPickerOpen(true)}>{i18n.t("sqlStudio.selectProject")}</Button>
                  </div>
                )}
              </>
            ) : activeTool === "history" ? (
              <HistoryPanel
                availableResultTableIds={availableHistoryResultTableIds}
                history={historyItems}
                onDatasetOpen={openHistoryResultDataset}
                onSqlOpen={openHistorySql}
                onSqlRun={runHistorySql}
              />
            ) : (
              <SqlAiPanel
                loading={aiLoading}
                applyRunning={runPhase !== "idle"}
                exchanges={aiExchanges}
                question={aiQuestion}
                model={displayedAiModel}
                enabled={sqlAiEnabled}
                disabledReason={sqlAiDisabledReason}
                focusTick={sqlAiFocusTick}
                contextResourceCount={sqlAiContextResourceCount}
                sqlContext={activeSqlContext}
                sourceMode={sourceMode}
                onApply={(suggestion) => applyAiSuggestion(suggestion, false)}
                onApplyAndRun={(suggestion) => applyAiSuggestion(suggestion, true)}
                onAppend={appendAiSuggestion}
                onInsert={insertAiSuggestion}
                onQuestionChange={setAiQuestion}
                onSuggestedQuestion={(nextQuestion) => void requestAiSuggestion(nextQuestion)}
                onSubmit={() => void requestAiSuggestion()}
              />
            )}

            {activeTool !== "sqlAi" ? (
            <div className="sql-studio-worksheets">
              <div className="sql-studio-worksheets-head">
                <span>{i18n.t("sqlStudio.sqlWorksheets")}</span>
                <Button
                  disabled={!canWriteWorksheets}
                  icon="add"
                  small
                  title={!canWriteWorksheets ? i18n.t("sqlStudio.permission.worksheetWriteRequired") : undefined}
                  onClick={openNewWorksheetDialog}
                >
                  {worksheetScope === "project" ? i18n.t("sqlStudio.newWorksheetInProject") : i18n.t("sqlStudio.newPrivateWorksheet")}
                </Button>
              </div>
              <div className="sql-studio-segment">
                <button
                  aria-pressed={worksheetScope === "private"}
                  className={worksheetScope === "private" ? "is-active" : ""}
                  type="button"
                  onClick={() => setWorksheetScope("private")}
                >
                  {i18n.t("sqlStudio.scope.private")}
                </button>
                <button
                  aria-pressed={worksheetScope === "project"}
                  className={worksheetScope === "project" ? "is-active" : ""}
                  type="button"
                  onClick={() => setWorksheetScope("project")}
                >
                  {i18n.t("sqlStudio.scope.project")}
                </button>
              </div>
              <div className="sql-studio-worksheet-list">
                {visibleWorksheets.length ? (
                  <>
                    {worksheetScope === "project" ? <span className="sql-studio-recent-heading">{i18n.t("sqlStudio.recentlyViewed")}</span> : null}
                    {visibleWorksheets.map((worksheet) => (
                  <button
                    className={worksheet.id === activeWorksheetId ? "is-active" : ""}
                    key={worksheet.id}
                    type="button"
                    onClick={() => openWorksheet(worksheet)}
                  >
                    <Icon icon="document" />
                    <span>{worksheet.name}</span>
                    <small>v{worksheetDisplayVersion(worksheet)}</small>
                    <span className="sql-studio-worksheet-edit" aria-hidden="true"><Icon icon="edit" /></span>
                  </button>
                    ))}
                  </>
                ) : (
                  <EmptyWorksheets scope={worksheetScope} onBrowseAll={browseAllProjectWorksheets} />
                )}
              </div>
            </div>
            ) : null}
          </aside>
          )}

    </>
  );
}
