import type { Dispatch, SetStateAction } from "react";
import {
  findNotepadTextMatches,
  notepadReplaceTextTransaction,
  type Editor,
  type NotepadTextMatch
} from "#notepad-runtime/editor";
import type { NotepadReferencePanel } from "./notepadEditorContracts";
import type { NotepadNavigationSearchTarget } from "./useNotepadEditorWorkspaceState";

export interface NotepadEditorFindCommandContext {
  editor: Editor | null;
  findMatches: readonly NotepadTextMatch[];
  findQuery: string;
  replaceValue: string;
  findCaseSensitive: boolean;
  findWholeWord: boolean;
  activeMatchIndex: number;
  setActiveMatchIndex: Dispatch<SetStateAction<number>>;
  setActiveReferencePanel: Dispatch<SetStateAction<NotepadReferencePanel | null>>;
  setNavigationOpen: Dispatch<SetStateAction<boolean>>;
  setNavigationSearchFocus: Dispatch<SetStateAction<NotepadNavigationSearchTarget>>;
}

export function createNotepadEditorFindCommands(context: NotepadEditorFindCommandContext) {
  const {
    editor,
    findMatches,
    findQuery,
    replaceValue,
    findCaseSensitive,
    findWholeWord,
    activeMatchIndex,
    setActiveMatchIndex,
    setActiveReferencePanel,
    setNavigationOpen,
    setNavigationSearchFocus
  } = context;

  function openNavigationSearch(target: "find" | "replace"): void {
    setActiveReferencePanel(null);
    setNavigationOpen(true);
    setNavigationSearchFocus((current) => ({
      target,
      request: (current?.request ?? 0) + 1
    }));
  }

  function closeNavigationSearch(): void {
    setActiveReferencePanel(null);
    setNavigationOpen(false);
    editor?.chain().focus().run();
  }

  function selectFindMatch(index: number): void {
    if (!editor || !findMatches.length) return;
    const normalized = ((index % findMatches.length) + findMatches.length) % findMatches.length;
    const match = findMatches[normalized]!;
    editor.chain().focus().setTextSelection({
      from: match.from,
      to: match.to
    }).scrollIntoView().run();
    setActiveMatchIndex(normalized);
  }

  function replaceMatches(matches: readonly NotepadTextMatch[]): void {
    if (!editor?.isEditable || !matches.length) return;
    const transaction = notepadReplaceTextTransaction(editor.state, matches, replaceValue);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    setActiveMatchIndex(-1);
  }

  function replaceCurrentMatchAndSelectNext(): void {
    if (!editor?.isEditable || !findMatches.length) return;
    const currentIndex = activeMatchIndex >= 0 ? activeMatchIndex : 0;
    const match = findMatches[currentIndex]!;
    const transaction = notepadReplaceTextTransaction(editor.state, [match], replaceValue);
    if (!transaction) {
      if (replaceValue === match.text) selectFindMatch(currentIndex + 1);
      return;
    }
    const nextMatches = findNotepadTextMatches(transaction.doc, findQuery, {
      caseSensitive: findCaseSensitive,
      wholeWord: findWholeWord
    });
    const nextBoundary = match.from + replaceValue.length;
    let nextIndex = nextMatches.findIndex((candidate) => candidate.from >= nextBoundary);
    if (nextIndex < 0 && nextMatches.length) nextIndex = 0;
    editor.view.dispatch(transaction);
    if (nextIndex >= 0) {
      const next = nextMatches[nextIndex]!;
      editor.chain().focus().setTextSelection({
        from: next.from,
        to: next.to
      }).scrollIntoView().run();
    }
    setActiveMatchIndex(nextIndex);
  }

  return {
    openNavigationSearch,
    closeNavigationSearch,
    selectFindMatch,
    replaceMatches,
    replaceCurrentMatchAndSelectNext
  };
}

export type NotepadEditorFindCommands = ReturnType<typeof createNotepadEditorFindCommands>;
