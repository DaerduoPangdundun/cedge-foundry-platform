export interface SqlStudioAiEditSelection {
  endColumn: number;
  endLineNumber: number;
  isEmpty(): boolean;
  startColumn: number;
  startLineNumber: number;
}

export interface SqlStudioAiEditModel {
  getValue(): string;
}

export interface SqlStudioAiEditEditor<TSelection extends SqlStudioAiEditSelection = SqlStudioAiEditSelection> {
  executeEdits(
    source: string | null | undefined,
    edits: Array<{ range: TSelection; text: string; forceMoveMarkers: boolean }>
  ): unknown;
  focus?(): unknown;
  getModel(): SqlStudioAiEditModel | null | undefined;
  getSelection(): TSelection | null | undefined;
}

export interface SqlStudioAiApplyResult {
  replacedSelection: boolean;
  sql: string;
}

export function applySqlStudioAiSuggestionToEditor<TSelection extends SqlStudioAiEditSelection>(
  editor: SqlStudioAiEditEditor<TSelection> | null | undefined,
  suggestionSql: string
): SqlStudioAiApplyResult {
  const selection = editor?.getSelection();
  const model = editor?.getModel();
  if (editor && model && selection && !selection.isEmpty()) {
    editor.executeEdits("sql-ai-apply", [{ range: selection, text: suggestionSql, forceMoveMarkers: true }]);
    editor.focus?.();
    return {
      replacedSelection: true,
      sql: model.getValue()
    };
  }
  return {
    replacedSelection: false,
    sql: suggestionSql
  };
}
