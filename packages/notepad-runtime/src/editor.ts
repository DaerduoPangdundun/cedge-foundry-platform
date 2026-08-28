import type { Extensions } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import type { EditorState } from "@tiptap/pm/state";
import { yUndoPluginKey } from "y-prosemirror";
import type * as Y from "yjs";
import { createNotepadSchemaExtensions } from "./schema.js";
import {
  NotepadPagination,
  setNotepadPaginationDecorations,
  type NotepadPaginationDecoration,
  type NotepadPaginationSplitDecoration,
  type NotepadPaginationTableHeaderCell,
  type NotepadPaginationTableHeaderRow
} from "./pagination.js";
import { NotepadTabStops } from "./tab-stops.js";
import { NotepadFormattingMarks } from "./formatting-marks.js";
import {
  NotepadInlineAi,
  setNotepadInlineAiSuggestion,
  type NotepadInlineAiSuggestion
} from "./inline-ai.js";

export { Editor, getSchema } from "@tiptap/core";
export type { JSONContent } from "@tiptap/core";
export { DOMParser as ProseMirrorDOMParser } from "@tiptap/pm/model";
export type { Node as ProseMirrorNode } from "@tiptap/pm/model";
export { EditorState, TextSelection } from "@tiptap/pm/state";
export { setNotepadPaginationDecorations };
export { setNotepadInlineAiSuggestion };
export type { NotepadInlineAiSuggestion };
export { resolveNotepadTabWidthMm } from "./tab-stops.js";
export {
  applyNotepadClipboardSnapshotTransaction,
  captureNotepadClipboardSnapshot,
  captureNotepadExternalClipboardSnapshot
} from "./clipboard.js";
export type { NotepadClipboardSnapshot } from "./clipboard.js";

export function subscribeNotepadHistoryState(
  state: EditorState,
  listener: () => void
): () => void {
  const undoManager = yUndoPluginKey.getState(state)?.undoManager as Y.UndoManager | undefined;
  if (!undoManager) return () => undefined;
  const refresh = () => listener();
  undoManager.on("stack-item-added", refresh);
  undoManager.on("stack-item-popped", refresh);
  undoManager.on("stack-cleared", refresh);
  return () => {
    undoManager.off("stack-item-added", refresh);
    undoManager.off("stack-item-popped", refresh);
    undoManager.off("stack-cleared", refresh);
  };
}
export {
  notepadSelectionIsSortable,
  notepadSortSelectionTransaction
} from "./sorting.js";
export type { NotepadSortDirection } from "./sorting.js";
export { notepadTextStatistics } from "./statistics.js";
export type {
  NotepadTextStatistics,
  NotepadTextStatisticsRange
} from "./statistics.js";
export {
  parseNotepadInterchange,
  serializeNotepadInterchange
} from "./interchange.js";
export type {
  NotepadInterchangeDiagnostic,
  NotepadInterchangeDocument,
  NotepadInterchangeFormat,
  NotepadInterchangeText
} from "./interchange.js";
export type {
  NotepadPaginationDecoration,
  NotepadPaginationSplitDecoration,
  NotepadPaginationTableHeaderCell,
  NotepadPaginationTableHeaderRow
};
export {
  findNotepadTextMatches,
  formatBibliographySource,
  formatInlineCitation,
  notepadCaptionEntries,
  notepadCitationSources,
  notepadCitationTransaction,
  notepadAddCommentTransaction,
  notepadCommentDiagnostics,
  notepadCommentThreads,
  notepadDecideTrackedChangeTransaction,
  notepadCrossReferenceTransaction,
  notepadDocumentOutline,
  notepadHeadingNumberingConfig,
  notepadHeadingNumberingTransaction,
  notepadNoteEntries,
  notepadReferenceTargets,
  notepadRenumberCaptionsTransaction,
  notepadSetCitationSourcesTransaction,
  notepadReplyCommentTransaction,
  notepadResolveCommentTransaction,
  notepadTrackReplacementTransaction,
  notepadTrackedChangeDiagnostics,
  notepadTrackedChanges,
  notepadSetCommentThreadsTransaction,
  notepadRenumberNotesTransaction,
  notepadReplaceTextTransaction
} from "./navigation.js";
export {
  applyNotepadFormatPainterTransaction,
  captureNotepadFormatPainterSnapshot,
  notepadAdjustFirstLineIndentTransaction,
  notepadAdjustHangingIndentTransaction,
  notepadAdjustParagraphIndentTransaction,
  notepadClearAllFormattingTransaction,
  notepadClearDirectParagraphFormattingTransaction,
  notepadClearDirectTextFormattingTransaction,
  notepadChangeCaseTransaction,
  notepadNextWordCaseMode,
  notepadNudgeFontSizeTransaction,
  notepadStepFontSizeTransaction,
  notepadCaptionIndexTransaction,
  notepadBlankPageInsertionAvailable,
  notepadBlankPageInsertionTransaction,
  notepadParagraphLayoutTransaction,
  notepadSelectionHasDirectParagraphFormatting,
  notepadSelectionHasDirectTextFormatting,
  notepadSelectionUniformMarkAttribute,
  notepadSelectionUniformMarkPresence,
  notepadSelectionUniformListAttribute,
  notepadSelectionUniformListKind,
  notepadAllSelectionListToggleTransaction,
  notepadMultilevelListTransaction,
  notepadSelectionUniformParagraphAttribute,
  notepadUniformMarkToggleTransaction,
  notepadTableOfContentsTransaction,
  notepadToggleParagraphSpaceBeforeTransaction
} from "./schema.js";
export type { NotepadChangeCaseMode, NotepadFormatPainterSnapshot } from "./schema.js";
export type {
  NotepadOutlineItem,
  NotepadCrossReferenceDiagnostic,
  NotepadCaptionEntry,
  NotepadCitationDiagnostic,
  NotepadCommentDiagnostic,
  NotepadTrackedChangeDiagnostic,
  NotepadReferenceTarget,
  NotepadNoteEntry,
  NotepadTextMatch,
  NotepadTextSearchOptions
} from "./navigation.js";

export interface NotepadCollaborationBinding {
  document: Y.Doc;
  provider: HocuspocusProvider;
  field?: string;
  user: {
    id: string;
    name: string;
    color: string;
  };
}

export function createNotepadEditorExtensions(
  collaboration?: NotepadCollaborationBinding
): Extensions {
  const extensions = createNotepadSchemaExtensions({
    undoRedo: !collaboration
  });
  extensions.push(NotepadFormattingMarks);
  extensions.push(NotepadTabStops);
  extensions.push(NotepadPagination);
  extensions.push(NotepadInlineAi);
  if (collaboration) {
    extensions.push(
      Collaboration.configure({
        document: collaboration.document,
        field: collaboration.field ?? "default"
      }),
      CollaborationCaret.configure({
        provider: collaboration.provider,
        user: collaboration.user,
        render: (user) => notepadCollaborationCaret(user, collaboration.user.id),
        selectionRender: (user) => notepadCollaborationSelection(user, collaboration.user.id)
      })
    );
  }
  return extensions;
}

function notepadCollaborationCaret(user: Record<string, unknown>, localUserId: string): HTMLElement {
  const cursor = document.createElement("span");
  if (user.id === localUserId) {
    cursor.setAttribute("aria-hidden", "true");
    return cursor;
  }
  const color = typeof user.color === "string" ? user.color : "#0f6cbd";
  const name = typeof user.name === "string" ? user.name : "Collaborator";
  cursor.classList.add("collaboration-carets__caret");
  cursor.style.borderColor = color;
  const label = document.createElement("div");
  label.classList.add("collaboration-carets__label");
  label.style.backgroundColor = color;
  label.textContent = name;
  cursor.append(label);
  return cursor;
}

function notepadCollaborationSelection(user: Record<string, unknown>, localUserId: string) {
  if (user.id === localUserId) {
    return { class: "collaboration-carets__selection", style: "background-color: transparent" };
  }
  const color = typeof user.color === "string" ? user.color : "#0f6cbd";
  return { class: "collaboration-carets__selection", style: `background-color: ${color}70` };
}
