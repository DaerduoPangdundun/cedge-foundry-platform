import type { SqlStudioAiSuggestionResponse } from "#shared/sql-studio";
import { applySqlStudioAiSuggestionToEditor } from "../editor/sqlStudioAiEdits";
import { sqlStudioExecutionErrorMessage } from "../model/sqlStudioExecution";
import { requestSqlStudioAiSuggestion } from "../services/sqlStudioService";
import type { SqlStudioActionsContext } from "./sqlStudioActionTypes";

type SqlStudioAiActionsContext = Pick<
  SqlStudioActionsContext,
  | "aiExchanges"
  | "aiLoading"
  | "aiQuestion"
  | "editorRef"
  | "hasEditorSelection"
  | "i18n"
  | "scopedSqlStudioPath"
  | "setActiveTool"
  | "setAiExchanges"
  | "setAiLoading"
  | "setAiModel"
  | "setAiQuestion"
  | "setExpandedFolders"
  | "setLastAiModel"
  | "setNotice"
  | "setRowMenuTableId"
  | "setSourceMenuOpen"
  | "setSql"
  | "setSqlAiFocusTick"
  | "setToast"
  | "setWorksheetDirty"
  | "sourceMode"
  | "workspace"
> & {
  clearExecutionContext: () => void;
  editorSqlContext: () => { sql: string; sqlContext: "selection" | "worksheet" };
  runSql: (sql: string) => Promise<void>;
};

export function createSqlStudioAiActions(context: SqlStudioAiActionsContext) {
  const {
    aiExchanges,
    aiLoading,
    aiQuestion,
    clearExecutionContext,
    editorRef,
    editorSqlContext,
    hasEditorSelection,
    i18n,
    runSql,
    scopedSqlStudioPath,
    setActiveTool,
    setAiExchanges,
    setAiLoading,
    setAiModel,
    setAiQuestion,
    setExpandedFolders,
    setLastAiModel,
    setNotice,
    setRowMenuTableId,
    setSourceMenuOpen,
    setSql,
    setSqlAiFocusTick,
    setToast,
    setWorksheetDirty,
    sourceMode,
    workspace
  } = context;

  function openSqlAiPanel() {
    setActiveTool("sqlAi");
    setSqlAiFocusTick((tick) => tick + 1);
    setSourceMenuOpen(false);
    setRowMenuTableId(null);
  }

  function openExplorerPanel() {
    setActiveTool("datasources");
    setSourceMenuOpen(false);
    setRowMenuTableId(null);
    setExpandedFolders(new Set());
  }

  async function requestAiSuggestion(questionOverride?: string) {
    const question = (questionOverride ?? aiQuestion).trim();
    if (!question) return;
    setActiveTool("sqlAi");
    const disabledReason = sqlAiDisabledReason();
    if (disabledReason) {
      setNotice(disabledReason, "danger");
      return;
    }
    if (aiLoading) return;
    const aiSqlContext = editorSqlContext();
    const exchangeId = `sql-ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setAiExchanges((current) => [...current, { id: exchangeId, question, suggestion: null }]);
    setAiQuestion("");
    setAiLoading(true);
    try {
      const response = await requestSqlStudioAiSuggestion(scopedSqlStudioPath("/api/sql-studio/ai"), {
        question,
        sql: aiSqlContext.sql,
        sqlContext: aiSqlContext.sqlContext,
        locale: i18n.locale,
        sourceMode,
        history: aiExchanges
          .filter((exchange) => exchange.suggestion)
          .slice(-4)
          .map((exchange) => ({
            question: exchange.question,
            summary: exchange.suggestion?.summary,
            sql: exchange.suggestion?.sql
          })),
        tables: (workspace?.folders ?? []).flatMap((folder) =>
          folder.tables.map((table) => ({
            id: table.id,
            name: table.name,
            path: table.path,
            columns: table.columns.map((column) => ({
              id: column.id,
              label: column.label,
              type: column.type
            }))
          }))
        )
      });
      setAiModel(response.model);
      setLastAiModel(response.model);
      setAiExchanges((current) => current.map((exchange) =>
        exchange.id === exchangeId ? { ...exchange, suggestion: response.suggestion } : exchange
      ));
    } catch (error) {
      setAiExchanges((current) => current.filter((exchange) => exchange.id !== exchangeId));
      setNotice(sqlStudioExecutionErrorMessage(error, i18n), "danger");
    } finally {
      setAiLoading(false);
    }
  }

  function sqlAiDisabledReason(): string | null {
    const capabilities = workspace?.capabilities;
    if (
      sourceMode !== "objectTypes"
      && capabilities?.preview !== true
      && capabilities?.query !== true
    ) {
      return i18n.t("sqlStudio.permission.queryRequired");
    }
    const model = workspace?.ai?.model;
    if (model?.source !== "aip-control") {
      return model?.error ?? i18n.t("sqlStudio.error.aiUnavailable");
    }
    return null;
  }

  function askSqlAiForSelection(question: string) {
    if (!hasEditorSelection) return;
    setActiveTool("sqlAi");
    void requestAiSuggestion(question);
  }

  function applyAiSuggestion(
    suggestion: SqlStudioAiSuggestionResponse["suggestion"],
    runAfterApply: boolean
  ) {
    const applied = applySqlStudioAiSuggestionToEditor(editorRef.current, suggestion.sql);
    clearExecutionContext();
    setSql(applied.sql);
    setWorksheetDirty(true);
    setToast(i18n.t(
      applied.replacedSelection
        ? "sqlStudio.toast.aiAppliedSelection"
        : "sqlStudio.toast.aiAppliedWorksheet"
    ));
    if (runAfterApply) void runSql(applied.sql);
  }

  function appendAiSuggestion(suggestion: SqlStudioAiSuggestionResponse["suggestion"]) {
    clearExecutionContext();
    setSql((current) => `${current.replace(/\s+$/u, "")}\n\n${suggestion.sql}`);
    setWorksheetDirty(true);
    setToast(i18n.t("sqlStudio.toast.aiAppended"));
  }

  function insertAiSuggestion(suggestion: SqlStudioAiSuggestionResponse["suggestion"]) {
    const editor = editorRef.current;
    const selection = editor?.getSelection();
    const model = editor?.getModel();
    if (editor && model && selection) {
      const text = selection.isEmpty() ? `\n\n${suggestion.sql}` : suggestion.sql;
      editor.executeEdits("sql-ai-insert", [{ range: selection, text, forceMoveMarkers: true }]);
      clearExecutionContext();
      setSql(model.getValue());
      setWorksheetDirty(true);
      setToast(i18n.t(
        selection.isEmpty()
          ? "sqlStudio.toast.aiInserted"
          : "sqlStudio.toast.aiAppliedSelection"
      ));
      editor.focus();
      return;
    }
    appendAiSuggestion(suggestion);
  }

  return {
    appendAiSuggestion,
    applyAiSuggestion,
    askSqlAiForSelection,
    insertAiSuggestion,
    openExplorerPanel,
    openSqlAiPanel,
    requestAiSuggestion
  };
}
