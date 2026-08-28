import { Button, Icon, Spinner } from "@blueprintjs/core";
import type { EditorProps } from "@monaco-editor/react";
import { FoundryMonacoEditor } from "../../../vendor/FoundryMonacoEditor";
import type { ReactNode } from "react";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import type { ThemeMode } from "../../../shared/types";
import { registerSqlStudioCompletions } from "../editor/sqlStudioCompletions";
import type { SqlStudioSourceMode } from "../model/sqlStudioTypes";
import type { sqlStudioPathHint } from "../model/sqlStudioPaths";
import { SqlStudioWorksheetVersionHistory } from "./SqlStudioWorksheetVersionHistory";
import type { SqlStudioDraftStageStatus } from "../controller/useSqlStudioDraftStaging";

export interface SqlStudioEditorSurfaceProps {
  i18n: I18nApi;
  selectedWorksheet: SqlStudioWorksheet | null;
  saveDisabled: boolean;
  saving: boolean;
  worksheetDirty: boolean;
  draftStageStatus: SqlStudioDraftStageStatus;
  hasSelection: boolean;
  selectedSqlLineCount: number;
  selectedRunDisabledReason: string | null;
  selectedModeSwitchTarget: SqlStudioSourceMode | null;
  selectedModeSwitchLabel: string | null;
  editorDocumentPath: string;
  theme: ThemeMode;
  sql: string;
  outputTableSqlDraft: boolean;
  outputTableName: string;
  publishFunctionVisible: boolean;
  publishFunctionDisabled: boolean;
  publishFunctionDisabledReason?: string;
  analyticsTablesPath: string;
  pathHint: ReturnType<typeof sqlStudioPathHint>;
  resultPane: ReactNode;
  onCloseWorksheet: () => void;
  onSave: () => void;
  onRestoreVersion: (version: NonNullable<SqlStudioWorksheet["versions"]>[number]) => void;
  onOpenSqlAi: () => void;
  onAskSelection: (prompt: string) => void;
  onRun: () => void;
  onSourceModeChange: (mode: SqlStudioSourceMode) => void;
  onEditorChange: (value: string, documentPath: string) => void;
  onEditorMount: NonNullable<EditorProps["onMount"]>;
  onOpenSavedAnalyticsDataset: () => void;
  onPublishFunction: () => void;
}

export function SqlStudioEditorSurface(props: SqlStudioEditorSurfaceProps) {
  const {
    i18n,
    selectedWorksheet,
    saveDisabled,
    saving,
    worksheetDirty,
    draftStageStatus,
    hasSelection,
    selectedSqlLineCount,
    selectedRunDisabledReason,
    selectedModeSwitchTarget,
    selectedModeSwitchLabel,
    editorDocumentPath,
    theme,
    sql,
    outputTableSqlDraft,
    outputTableName,
    publishFunctionVisible,
    publishFunctionDisabled,
    publishFunctionDisabledReason,
    analyticsTablesPath,
    pathHint,
    resultPane,
    onCloseWorksheet,
    onSave,
    onRestoreVersion,
    onOpenSqlAi,
    onAskSelection,
    onRun,
    onSourceModeChange,
    onEditorChange,
    onEditorMount,
    onOpenSavedAnalyticsDataset,
    onPublishFunction
  } = props;

  return (
    <main className="sql-studio-editor-area">
      <div className="sql-studio-editor-toolbar">
        {selectedWorksheet ? (
          <div className="sql-studio-editor-tab">
            <Icon icon="document" />
            <span>{selectedWorksheet.name}</span>
            <button aria-label={i18n.t("sqlStudio.closeWorksheetTab")} type="button" onClick={onCloseWorksheet}>
              <Icon icon="cross" size={12} />
            </button>
          </div>
        ) : (
          <Button icon="edit" rightIcon="caret-down" small>{i18n.t("sqlStudio.scratchpad")}</Button>
        )}
        <Button
          aria-label={selectedWorksheet ? i18n.t("sqlStudio.saveWorksheet") : i18n.t("sqlStudio.saveScratchpadAsPrivate")}
          className="sql-studio-editor-save"
          data-tooltip={selectedWorksheet ? i18n.t("sqlStudio.saveWorksheet") : i18n.t("sqlStudio.saveScratchpadAsPrivate")}
          disabled={saveDisabled}
          icon="floppy-disk"
          loading={saving}
          small
          onClick={onSave}
        />
        {selectedWorksheet ? (
          <span className={`sql-studio-saved-status ${worksheetDirty ? "is-dirty" : ""}`}>
            {worksheetDirty ? <span className="sql-studio-dirty-dot" aria-hidden="true" /> : <Icon icon="tick" size={13} />}
            {worksheetDirty
              ? i18n.t(
                  draftStageStatus === "staging"
                    ? "common.saving"
                    : draftStageStatus === "error"
                      ? "sqlStudio.unsavedChangesStageFailed"
                      : "sqlStudio.unsavedChangesStaged"
                )
              : i18n.t("sqlStudio.allChangesSaved")}
          </span>
        ) : null}
        {selectedWorksheet ? (
          <SqlStudioWorksheetVersionHistory worksheet={selectedWorksheet} onRestore={onRestoreVersion} />
        ) : null}
        {publishFunctionVisible ? (
          <Button
            disabled={publishFunctionDisabled}
            icon="cloud-upload"
            intent="primary"
            small
            title={publishFunctionDisabledReason}
            onClick={onPublishFunction}
          >
            {i18n.t("sqlStudio.function.publish")}
          </Button>
        ) : null}
      </div>

      <div className="sql-studio-editor">
        {hasSelection ? (
          <div
            className="sql-studio-selection-assist"
            role="toolbar"
            aria-label={i18n.t("sqlStudio.selectionAssist.label", { count: selectedSqlLineCount.toLocaleString() })}
          >
            <span>
              <Icon icon="selection" size={13} />
              {i18n.t("sqlStudio.selectionAssist.label", { count: selectedSqlLineCount.toLocaleString() })}
            </span>
            <Button icon="help" minimal small onClick={onOpenSqlAi}>
              {i18n.t("sqlStudio.selectionAssist.ask")}
            </Button>
            <Button icon="chat" minimal small onClick={() => onAskSelection(i18n.t("sqlStudio.ai.suggestion.selectionExplain"))}>
              {i18n.t("sqlStudio.selectionAssist.explain")}
            </Button>
            <Button icon="diagnosis" minimal small onClick={() => onAskSelection(i18n.t("sqlStudio.ai.suggestion.selectionDebug"))}>
              {i18n.t("sqlStudio.selectionAssist.check")}
            </Button>
            <Button icon="edit" minimal small onClick={() => onAskSelection(i18n.t("sqlStudio.ai.suggestion.selectionRewrite"))}>
              {i18n.t("sqlStudio.selectionAssist.rewrite")}
            </Button>
            {selectedRunDisabledReason ? (
              <span className="sql-studio-selection-assist-warning" title={selectedRunDisabledReason}>
                <Icon icon="warning-sign" size={13} />
                {i18n.t("sqlStudio.selectionAssist.modeMismatch")}
              </span>
            ) : null}
            <Button
              disabled={Boolean(selectedRunDisabledReason)}
              icon="play"
              intent="primary"
              small
              title={selectedRunDisabledReason ?? i18n.t("sqlStudio.runSelectedSql")}
              onClick={onRun}
            >
              {i18n.t("sqlStudio.selectionAssist.run")}
            </Button>
            {selectedModeSwitchTarget && selectedModeSwitchLabel ? (
              <Button
                icon="exchange"
                intent="warning"
                small
                title={selectedRunDisabledReason ?? undefined}
                onClick={() => onSourceModeChange(selectedModeSwitchTarget)}
              >
                {selectedModeSwitchLabel}
              </Button>
            ) : null}
          </div>
        ) : null}
        <FoundryMonacoEditor
          height="100%"
          language="sql"
          loading={<div className="sql-studio-editor-loading"><Spinner size={18} /></div>}
          path={editorDocumentPath}
          theme={theme === "dark" ? "vs-dark" : "vs"}
          value={sql}
          beforeMount={registerSqlStudioCompletions}
          onChange={(value) => onEditorChange(value ?? "", editorDocumentPath)}
          onMount={onEditorMount}
          options={{
            automaticLayout: true,
            autoIndent: "none",
            cursorBlinking: "smooth",
            formatOnPaste: false,
            formatOnType: false,
            fontFamily: "\"IBM Plex Mono\", Consolas, \"Courier New\", monospace",
            fontSize: 13,
            guides: { indentation: false },
            lineHeight: 24,
            minimap: { enabled: false },
            renderLineHighlight: "line",
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            tabSize: 2,
            wordWrap: "off"
          }}
        />
        {outputTableSqlDraft && selectedWorksheet?.scope === "project" && worksheetDirty ? (
          <button className="sql-studio-output-dataset-token" type="button" onClick={onOpenSavedAnalyticsDataset}>
            <Icon icon="panel-table" size={13} />
            <span>{outputTableName}</span>
            <span className="sql-studio-output-dataset-popover" role="tooltip">
              <Icon icon="panel-table" size={14} />
              <span>
                <strong>{outputTableName}</strong>
                <small>{analyticsTablesPath}</small>
              </span>
            </span>
          </button>
        ) : null}
        {pathHint ? (
          <div className={`sql-studio-path-completion ${pathHint.kind === "empty" ? "is-empty" : ""}`}>
            <Icon icon={pathHint.kind === "empty" ? "database" : "folder-close"} />
            <span>
              <strong>{pathHint.label}</strong>
              {pathHint.path ? <small>{pathHint.path}</small> : null}
            </span>
          </div>
        ) : null}
      </div>
      {resultPane}
    </main>
  );
}
