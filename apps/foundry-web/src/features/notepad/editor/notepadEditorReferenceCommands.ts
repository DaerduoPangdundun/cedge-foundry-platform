import type { Dispatch, SetStateAction } from "react";
import type {
  NotepadCaptionIndexEntry,
  NotepadCaptionKind,
  NotepadCitationSource,
  NotepadTableOfContentsEntry
} from "#shared/notepad";
import {
  formatInlineCitation,
  notepadCaptionEntries,
  notepadCaptionIndexTransaction,
  notepadCitationSources,
  notepadCitationTransaction,
  notepadCrossReferenceTransaction,
  notepadDocumentOutline,
  notepadNoteEntries,
  notepadReferenceTargets,
  notepadSetCitationSourcesTransaction,
  notepadTableOfContentsTransaction,
  type Editor
} from "#notepad-runtime/editor";
import {
  captionIndexTitleKey,
  createCitationSourceId,
  createNoteId
} from "./NotepadEditorSupport";
import type { MessageKey } from "../../../i18n";
import type { NotepadReferencePanel } from "./notepadEditorContracts";
import type { NotepadEditorReferenceState } from "./useNotepadEditorReferenceState";

type OutlineItems = ReturnType<typeof notepadDocumentOutline>;
type ReferenceTargets = ReturnType<typeof notepadReferenceTargets>;
type NoteEntries = ReturnType<typeof notepadNoteEntries>;
type CaptionEntries = ReturnType<typeof notepadCaptionEntries>;
type CitationSources = ReturnType<typeof notepadCitationSources>;

export interface NotepadEditorReferenceCommandContext {
  editor: Editor | null;
  inlineInsertionAvailable: boolean;
  outlineItems: OutlineItems;
  referenceTargets: ReferenceTargets;
  noteEntries: NoteEntries;
  captionEntries: CaptionEntries;
  citationSources: CitationSources;
  referenceState: NotepadEditorReferenceState;
  pageNumberForPosition: (position: number) => number;
  translate: (key: MessageKey) => string;
  setActiveReferencePanel: Dispatch<SetStateAction<NotepadReferencePanel | null>>;
  setReferencePanelFocusRequest: Dispatch<SetStateAction<number>>;
  setNavigationOpen: Dispatch<SetStateAction<boolean>>;
}

/**
 * Reference authoring is a single domain boundary: outline navigation, tables
 * of contents, bookmarks, notes, captions, and citations all project semantic
 * document nodes and refresh them through governed ProseMirror transactions.
 *
 * Keeping these commands stateless avoids another state owner while removing
 * a large, unrelated command cluster from the editor composition hook.
 */
export function createNotepadEditorReferenceCommands(
  context: NotepadEditorReferenceCommandContext
) {
  const {
    editor,
    inlineInsertionAvailable,
    outlineItems,
    referenceTargets,
    noteEntries,
    captionEntries,
    citationSources,
    referenceState,
    pageNumberForPosition,
    translate,
    setActiveReferencePanel,
    setReferencePanelFocusRequest,
    setNavigationOpen
  } = context;
  const {
    bookmarkName,
    setBookmarkName,
    referenceTargetId,
    referenceDisplayMode,
    noteKind,
    noteText,
    setNoteText,
    captionKind,
    captionText,
    setCaptionText,
    citationTitle,
    setCitationTitle,
    citationAuthors,
    setCitationAuthors,
    citationYear,
    setCitationYear,
    citationStyle,
    citationSourceId,
    setCitationSourceId,
    citationLocator
  } = referenceState;

  function selectOutlinePosition(position: number): void {
    editor?.chain().focus().setTextSelection(position).scrollIntoView().run();
  }

  function numberedOutlineTitle(item: OutlineItems[number]): string {
    const heading = editor?.state.doc.nodeAt(Math.max(0, item.position - 1));
    const number = typeof heading?.attrs.outlineNumber === "string"
      ? heading.attrs.outlineNumber
      : "";
    return number ? `${number} ${item.title}` : item.title;
  }

  function tableOfContentsEntries(): NotepadTableOfContentsEntry[] {
    if (!editor) return [];
    return outlineItems.flatMap((item) => {
      if (!item.nodeId) return [];
      return [{
        targetNodeId: item.nodeId,
        title: numberedOutlineTitle(item),
        level: item.level,
        pageNumber: pageNumberForPosition(item.position)
      }];
    });
  }

  function insertTableOfContents(): void {
    if (!editor?.isEditable) return;
    editor.chain().focus().insertContent({
      type: "tableOfContents",
      attrs: {
        title: translate("notepad.toc.defaultTitle"),
        maxLevel: 3,
        includePageNumbers: true,
        entries: tableOfContentsEntries()
      }
    }).run();
  }

  function openReferencePanel(panel: NotepadReferencePanel): void {
    setActiveReferencePanel(panel);
    setReferencePanelFocusRequest((request) => request + 1);
    setNavigationOpen(true);
  }

  function updateTableOfContents(): void {
    if (!editor?.isEditable) return;
    const transaction = notepadTableOfContentsTransaction(editor.state, tableOfContentsEntries());
    if (transaction) editor.view.dispatch(transaction);
  }

  function insertBookmark(): void {
    const name = bookmarkName.trim();
    if (!editor?.isEditable || !inlineInsertionAvailable || !name) return;
    if (referenceTargets.some((target) => target.kind === "bookmark"
      && target.title.toLocaleLowerCase() === name.toLocaleLowerCase())) return;
    if (editor.chain().focus().insertContent({ type: "bookmark", attrs: { name } }).run()) {
      setBookmarkName("");
    }
  }

  function refreshCrossReferences(): void {
    if (!editor?.isEditable) return;
    const targets = notepadReferenceTargets(editor.state.doc, pageNumberForPosition);
    const result = notepadCrossReferenceTransaction(editor.state, targets);
    if (result.transaction) editor.view.dispatch(result.transaction);
  }

  function insertCrossReference(): void {
    if (!editor?.isEditable || !inlineInsertionAvailable) return;
    const targetNodeId = referenceTargetId || referenceTargets[0]?.nodeId;
    if (!targetNodeId) return;
    const inserted = editor.chain().focus().insertContent({
      type: "crossReference",
      attrs: {
        targetNodeId,
        displayMode: referenceDisplayMode,
        resolvedText: "",
        fallbackText: translate("notepad.reference.missingFallback"),
        targetStatus: "missing"
      }
    }).run();
    if (inserted) refreshCrossReferences();
  }

  function insertNote(): void {
    const text = noteText.trim();
    if (!editor?.isEditable || !inlineInsertionAvailable || !text) return;
    const number = noteEntries.filter((entry) => entry.noteKind === noteKind).length + 1;
    if (editor.chain().focus().insertContent({
      type: "noteReference",
      attrs: { noteId: createNoteId(), noteKind, number, noteText: text }
    }).run()) setNoteText("");
  }

  function insertCaption(): void {
    const text = captionText.trim();
    if (!editor?.isEditable || !text) return;
    const number = captionEntries.filter((entry) => entry.captionKind === captionKind).length + 1;
    if (editor.chain().focus().insertContent({
      type: "caption",
      attrs: { captionKind, number },
      content: [{ type: "text", text }]
    }).run()) setCaptionText("");
  }

  function captionIndexEntriesByKind(): Record<NotepadCaptionKind, NotepadCaptionIndexEntry[]> {
    const entries: Record<NotepadCaptionKind, NotepadCaptionIndexEntry[]> = {
      figure: [],
      table: [],
      equation: []
    };
    for (const caption of captionEntries) {
      entries[caption.captionKind].push({
        targetNodeId: caption.nodeId,
        number: caption.number,
        title: caption.title,
        pageNumber: pageNumberForPosition(caption.position)
      });
    }
    return entries;
  }

  function insertCaptionIndex(): void {
    if (!editor?.isEditable) return;
    editor.chain().focus().insertContent({
      type: "captionIndex",
      attrs: {
        captionKind,
        title: translate(captionIndexTitleKey(captionKind)),
        entries: captionIndexEntriesByKind()[captionKind]
      }
    }).run();
  }

  function updateCaptionIndexes(): void {
    if (!editor?.isEditable) return;
    const transaction = notepadCaptionIndexTransaction(editor.state, captionIndexEntriesByKind());
    if (transaction) editor.view.dispatch(transaction);
  }

  function addCitationSource(): void {
    if (!editor?.isEditable) return;
    const title = citationTitle.trim();
    const authors = citationAuthors.split(/[;；]/u).map((author) => author.trim()).filter(Boolean);
    const year = citationYear.trim() ? Number(citationYear) : null;
    if (!title || !authors.length || (year !== null
      && (!Number.isInteger(year) || year < 1000 || year > 9999))) return;
    const source: NotepadCitationSource = {
      sourceId: createCitationSourceId(citationSources),
      title,
      authors,
      year
    };
    const transaction = notepadSetCitationSourcesTransaction(editor.state, [...citationSources, source]);
    if (transaction) editor.view.dispatch(transaction);
    setCitationSourceId(source.sourceId);
    setCitationTitle("");
    setCitationAuthors("");
    setCitationYear("");
  }

  function insertCitation(): void {
    if (!editor?.isEditable || !inlineInsertionAvailable) return;
    const sourceId = citationSourceId || citationSources[0]?.sourceId;
    const index = citationSources.findIndex((source) => source.sourceId === sourceId);
    const source = citationSources[index];
    if (!source) return;
    editor.chain().focus().insertContent({
      type: "citation",
      attrs: {
        sourceId,
        citationStyle,
        locator: citationLocator.trim() || null,
        resolvedText: formatInlineCitation(source, index + 1, citationStyle, citationLocator),
        sourceStatus: "resolved"
      }
    }).run();
  }

  function refreshCitations(): void {
    if (!editor?.isEditable) return;
    const result = notepadCitationTransaction(editor.state);
    if (result.transaction) editor.view.dispatch(result.transaction);
  }

  function insertBibliography(): void {
    if (!editor?.isEditable) return;
    editor.chain().focus().insertContent({
      type: "bibliography",
      attrs: {
        title: translate("notepad.citation.bibliographyTitle"),
        citationStyle,
        entries: []
      }
    }).run();
    refreshCitations();
  }

  return {
    selectOutlinePosition,
    numberedOutlineTitle,
    insertTableOfContents,
    openReferencePanel,
    updateTableOfContents,
    insertBookmark,
    insertCrossReference,
    refreshCrossReferences,
    insertNote,
    insertCaption,
    insertCaptionIndex,
    updateCaptionIndexes,
    addCitationSource,
    insertCitation,
    insertBibliography,
    refreshCitations
  };
}
