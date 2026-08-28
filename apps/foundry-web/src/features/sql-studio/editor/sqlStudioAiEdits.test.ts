import { describe, expect, it, vi } from "vitest";
import { applySqlStudioAiSuggestionToEditor, type SqlStudioAiEditEditor } from "./sqlStudioAiEdits";

interface FakeSelection {
  end: number;
  endColumn: number;
  endLineNumber: number;
  isEmpty(): boolean;
  start: number;
  startColumn: number;
  startLineNumber: number;
}

function fakeEditor(sql: string, selection: FakeSelection | null): SqlStudioAiEditEditor<FakeSelection> & { focused: boolean } {
  let value = sql;
  return {
    focused: false,
    executeEdits: vi.fn((_source, edits) => {
      const edit = edits[0];
      if (!edit) return;
      value = `${value.slice(0, edit.range.start)}${edit.text}${value.slice(edit.range.end)}`;
    }),
    focus() {
      this.focused = true;
    },
    getModel: () => ({ getValue: () => value }),
    getSelection: () => selection
  };
}

describe("applySqlStudioAiSuggestionToEditor", () => {
  it("replaces the active SQL selection before returning the full editor SQL", () => {
    const editor = fakeEditor("SELECT old_column\nFROM visits", {
      start: 7,
      end: 17,
      startLineNumber: 1,
      startColumn: 8,
      endLineNumber: 1,
      endColumn: 18,
      isEmpty: () => false
    });

    const result = applySqlStudioAiSuggestionToEditor(editor, "new_column");

    expect(result).toEqual({
      replacedSelection: true,
      sql: "SELECT new_column\nFROM visits"
    });
    expect(editor.executeEdits).toHaveBeenCalledWith("sql-ai-apply", [{
      forceMoveMarkers: true,
      range: expect.any(Object),
      text: "new_column"
    }]);
    expect(editor.focused).toBe(true);
  });

  it("falls back to whole-editor replacement when there is no active selection", () => {
    const editor = fakeEditor("SELECT old_column\nFROM visits", {
      start: 0,
      end: 0,
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 1,
      isEmpty: () => true
    });

    const result = applySqlStudioAiSuggestionToEditor(editor, "SELECT new_column\nFROM visits");

    expect(result).toEqual({
      replacedSelection: false,
      sql: "SELECT new_column\nFROM visits"
    });
    expect(editor.executeEdits).not.toHaveBeenCalled();
    expect(editor.focused).toBe(false);
  });
});
