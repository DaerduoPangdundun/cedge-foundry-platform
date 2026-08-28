import { useEffect, useRef, useState } from "react";
import {
  applyNotepadClipboardSnapshotTransaction,
  applyNotepadFormatPainterTransaction,
  captureNotepadClipboardSnapshot,
  captureNotepadFormatPainterSnapshot,
  type Editor,
  type NotepadClipboardSnapshot,
  type NotepadFormatPainterSnapshot
} from "#notepad-runtime/editor";
import { captureNotepadExternalHtmlClipboardSnapshot } from "./notepadExternalClipboard";
import type { NotepadEditorSnapshot } from "./notepadEditorSnapshot";
import type { NotepadEditorEditingDraftState } from "./useNotepadEditorEditingDraftState";
import {
  insertClipboardPlainText,
  readNotepadSystemClipboard,
  type NotepadSystemClipboardContent
} from "./NotepadEditorSupport";

interface NotepadEditorClipboardCommandContext {
  documentId: string;
  editor: Editor | null;
  editorState: NotepadEditorSnapshot;
  editingDraftState: NotepadEditorEditingDraftState;
}

/**
 * Owns the complete clipboard and format-painter session for one document.
 *
 * Browser clipboard data, internal ProseMirror slices, selection bookmarks and
 * copied formatting are intentionally reset at the document boundary so none
 * of those transient capabilities can leak into another Notepad document.
 */
export function useNotepadEditorClipboardCommands({
  documentId,
  editor,
  editorState,
  editingDraftState
}: NotepadEditorClipboardCommandContext) {
  const {
    setPasteSpecialOpen,
    pasteSpecialMode,
    setPasteSpecialMode
  } = editingDraftState;
  const [internalClipboardAvailable, setInternalClipboardAvailable] = useState(false);
  const [formatPainterActive, setFormatPainterActive] = useState(false);
  const [formatPainterLocked, setFormatPainterLocked] = useState(false);
  const clipboardSnapshotRef = useRef<NotepadClipboardSnapshot | null>(null);
  const pasteSpecialSelectionRef = useRef<{ from: number; to: number } | null>(null);
  const formatPainterSnapshotRef = useRef<NotepadFormatPainterSnapshot | null>(null);
  const formatPainterSourceSelectionRef = useRef<{ from: number; to: number } | null>(null);
  const formatPainterLockedRef = useRef(false);
  const copiedFormatSnapshotRef = useRef<NotepadFormatPainterSnapshot | null>(null);

  function cancelFormatPainter(): void {
    formatPainterSnapshotRef.current = null;
    formatPainterSourceSelectionRef.current = null;
    formatPainterLockedRef.current = false;
    setFormatPainterActive(false);
    setFormatPainterLocked(false);
  }

  function hasPendingFormatPainter(): boolean {
    return formatPainterSnapshotRef.current !== null;
  }

  function resetClipboardSession(): void {
    cancelFormatPainter();
    clipboardSnapshotRef.current = null;
    pasteSpecialSelectionRef.current = null;
    copiedFormatSnapshotRef.current = null;
    setInternalClipboardAvailable(false);
    setPasteSpecialOpen(false);
  }

  useEffect(() => {
    resetClipboardSession();
  }, [documentId]);

  function applyPendingFormatPainter(currentEditor: Editor): void {
    const snapshot = formatPainterSnapshotRef.current;
    const sourceSelection = formatPainterSourceSelectionRef.current;
    const locked = formatPainterLockedRef.current;
    const selection = currentEditor.state.selection;
    if (!snapshot || !currentEditor.isEditable || selection.empty) return;
    if (sourceSelection && selection.from === sourceSelection.from && selection.to === sourceSelection.to) return;
    if (!locked) cancelFormatPainter();
    const transaction = applyNotepadFormatPainterTransaction(currentEditor.state, snapshot);
    if (transaction) currentEditor.view.dispatch(transaction);
  }

  function copySelectedFormatting(currentEditor: Editor): void {
    const snapshot = captureNotepadFormatPainterSnapshot(currentEditor.state);
    if (snapshot) copiedFormatSnapshotRef.current = snapshot;
  }

  function pasteSelectedFormatting(currentEditor: Editor): void {
    const snapshot = copiedFormatSnapshotRef.current;
    if (!snapshot || !currentEditor.isEditable || currentEditor.state.selection.empty) return;
    const transaction = applyNotepadFormatPainterTransaction(currentEditor.state, snapshot);
    if (transaction) currentEditor.view.dispatch(transaction);
  }

  function startFormatPainter(locked: boolean): void {
    if (!editor?.isEditable || !editorState.paragraphStyleAvailable) return;
    const snapshot = captureNotepadFormatPainterSnapshot(editor.state);
    if (!snapshot) return;
    formatPainterSnapshotRef.current = snapshot;
    formatPainterSourceSelectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to
    };
    formatPainterLockedRef.current = locked;
    setFormatPainterActive(true);
    setFormatPainterLocked(locked);
    editor.view.focus();
  }

  function toggleFormatPainter(): void {
    if (formatPainterActive) {
      if (formatPainterLockedRef.current) {
        cancelFormatPainter();
        return;
      }
      const sourceSelection = formatPainterSourceSelectionRef.current;
      const selection = editor?.state.selection;
      if (editor && selection && !selection.empty && sourceSelection
        && (selection.from !== sourceSelection.from || selection.to !== sourceSelection.to)) {
        applyPendingFormatPainter(editor);
      } else {
        cancelFormatPainter();
      }
      return;
    }
    startFormatPainter(false);
  }

  function rememberClipboardSelection(currentEditor: Editor): NotepadClipboardSnapshot | null {
    const snapshot = captureNotepadClipboardSnapshot(currentEditor.state);
    if (!snapshot) return null;
    clipboardSnapshotRef.current = snapshot;
    setInternalClipboardAvailable(true);
    return snapshot;
  }

  async function copyOrCutSelection(command: "copy" | "cut"): Promise<void> {
    if (!editor || editor.state.selection.empty || (command === "cut" && !editor.isEditable)) return;
    const snapshot = rememberClipboardSelection(editor);
    if (!snapshot) return;
    let systemWrite: Promise<void> | undefined;
    try {
      systemWrite = navigator.clipboard?.writeText(snapshot.plainText);
    } catch {
      systemWrite = undefined;
    }
    if (command === "cut" && editor.isEditable) {
      editor.chain().focus().deleteSelection().run();
    }
    try {
      await systemWrite;
    } catch {
      // The governed in-memory snapshot remains available even when the
      // browser denies system clipboard access.
    }
  }

  function pasteClipboardContent(
    currentEditor: Editor,
    snapshot: NotepadClipboardSnapshot | null,
    systemClipboard: NotepadSystemClipboardContent,
    forcePlainText = false
  ): void {
    const { plainText, html, readSucceeded } = systemClipboard;
    const systemClipboardChanged = Boolean(snapshot && readSucceeded
      && (Boolean(html) || plainText !== snapshot.plainText));
    if (systemClipboardChanged) {
      clipboardSnapshotRef.current = null;
      setInternalClipboardAvailable(false);
    }
    if (forcePlainText) {
      const value = readSucceeded ? plainText : snapshot?.plainText;
      if (value) insertClipboardPlainText(currentEditor, value);
      return;
    }
    if (snapshot && (!readSucceeded || (!html && plainText === snapshot.plainText))) {
      const transaction = applyNotepadClipboardSnapshotTransaction(currentEditor.state, snapshot);
      if (transaction) {
        currentEditor.view.dispatch(transaction);
        return;
      }
      insertClipboardPlainText(currentEditor, snapshot.plainText);
      return;
    }
    if (!readSucceeded) return;
    if (html) {
      const externalSnapshot = captureNotepadExternalHtmlClipboardSnapshot(
        currentEditor.state,
        html,
        plainText ?? ""
      );
      if (externalSnapshot) {
        const transaction = applyNotepadClipboardSnapshotTransaction(currentEditor.state, externalSnapshot);
        if (transaction) {
          currentEditor.view.dispatch(transaction);
          return;
        }
      }
    }
    if (plainText) insertClipboardPlainText(currentEditor, plainText);
  }

  async function pasteClipboard(): Promise<void> {
    if (!editor?.isEditable) return;
    const snapshot = clipboardSnapshotRef.current;
    const systemClipboard = await readNotepadSystemClipboard();
    pasteClipboardContent(editor, snapshot, systemClipboard);
  }

  function openPasteSpecial(currentEditor: Editor): void {
    pasteSpecialSelectionRef.current = {
      from: currentEditor.state.selection.from,
      to: currentEditor.state.selection.to
    };
    setPasteSpecialMode("formatted");
    setPasteSpecialOpen(true);
  }

  function closePasteSpecial(): void {
    const selection = pasteSpecialSelectionRef.current;
    setPasteSpecialOpen(false);
    pasteSpecialSelectionRef.current = null;
    if (editor && selection && selection.to <= editor.state.doc.content.size) {
      editor.chain().setTextSelection(selection).focus().run();
    }
  }

  async function applyPasteSpecial(): Promise<void> {
    if (!editor?.isEditable) return;
    const snapshot = clipboardSnapshotRef.current;
    const systemClipboard = await readNotepadSystemClipboard();
    const selection = pasteSpecialSelectionRef.current;
    if (selection && selection.to <= editor.state.doc.content.size) {
      editor.commands.setTextSelection(selection);
    }
    pasteClipboardContent(editor, snapshot, systemClipboard, pasteSpecialMode === "plain");
    setPasteSpecialOpen(false);
    pasteSpecialSelectionRef.current = null;
  }

  function handleNativeCopyOrCut(
    currentEditor: Editor,
    event: ClipboardEvent,
    command: "copy" | "cut"
  ): boolean {
    if (currentEditor.state.selection.empty || (command === "cut" && !currentEditor.isEditable)) return false;
    const snapshot = rememberClipboardSelection(currentEditor);
    if (!snapshot) return false;
    event.preventDefault();
    event.clipboardData?.setData("text/plain", snapshot.plainText);
    if (command === "cut") currentEditor.commands.deleteSelection();
    return true;
  }

  function handleNativePaste(currentEditor: Editor, event: ClipboardEvent): boolean {
    if (!currentEditor.isEditable) return false;
    event.preventDefault();
    pasteClipboardContent(
      currentEditor,
      clipboardSnapshotRef.current,
      {
        plainText: event.clipboardData?.getData("text/plain") ?? "",
        html: event.clipboardData?.getData("text/html") || undefined,
        readSucceeded: true
      }
    );
    return true;
  }

  return {
    internalClipboardAvailable,
    formatPainterActive,
    formatPainterLocked,
    cancelFormatPainter,
    hasPendingFormatPainter,
    resetClipboardSession,
    applyPendingFormatPainter,
    copySelectedFormatting,
    pasteSelectedFormatting,
    startFormatPainter,
    toggleFormatPainter,
    copyOrCutSelection,
    pasteClipboard,
    openPasteSpecial,
    closePasteSpecial,
    applyPasteSpecial,
    handleNativeCopyOrCut,
    handleNativePaste
  };
}
