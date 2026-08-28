import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type {
  NotepadDocumentNode,
  NotepadImageAlignment,
  NotepadImageWrapStyle,
  NotepadPageSetup
} from "#shared/notepad";
import {
  parseNotepadInterchange,
  serializeNotepadInterchange,
  type Editor,
  type JSONContent,
  type NotepadInterchangeFormat,
  type ProseMirrorNode
} from "#notepad-runtime/editor";
import type { MessageKey } from "../../../i18n";
import type { NotepadDocumentPatch } from "../model/notepadModel";
import type { NotepadDocument } from "../model/notepadProjectResources";
import type { UseNotepadYjsSessionResult } from "../runtime/useNotepadYjsSession";
import {
  NOTEPAD_DOCX_MAX_FILE_BYTES,
  downloadNotepadDocx,
  requestNotepadDocxExport,
  requestNotepadDocxImportPreview
} from "./notepadDocxClient";
import type { NotepadEditorDialogState } from "./useNotepadEditorDialogState";
import type { NotepadEditorSnapshot } from "./notepadEditorSnapshot";
import { uploadNotepadImage } from "./notepadImageUpload";
import {
  NOTEPAD_INTERCHANGE_MAX_FILE_BYTES,
  downloadNotepadInterchange,
  notepadInterchangeFileName,
  notepadInterchangeFormatForFile
} from "./notepadInterchangeFiles";

interface NotepadEditorDocumentIoCommandContext {
  editor: Editor | null;
  editorState: NotepadEditorSnapshot;
  activeDocument: NotepadDocument;
  collaboration: UseNotepadYjsSessionResult;
  dialogState: NotepadEditorDialogState;
  contentRef: MutableRefObject<NotepadDocument["content"]>;
  pageSetupRef: MutableRefObject<NotepadPageSetup>;
  updateRef: MutableRefObject<(patch: NotepadDocumentPatch) => void>;
  interchangeFileRef: MutableRefObject<HTMLInputElement | null>;
  docxFileRef: MutableRefObject<HTMLInputElement | null>;
  imageFileRef: MutableRefObject<HTMLInputElement | null>;
  setPageSetupRevision: Dispatch<SetStateAction<number>>;
  setRibbonTab: (tab: "layout") => void;
  isDocumentCurrent: () => boolean;
  translate: (key: MessageKey) => string;
}

/**
 * Owns browser-facing document interchange while keeping document mutations on
 * the governed editor/collaboration ports supplied by the composition layer.
 */
export function createNotepadEditorDocumentIoCommands(
  context: NotepadEditorDocumentIoCommandContext
) {
  const {
    editor,
    editorState,
    activeDocument,
    collaboration,
    dialogState,
    contentRef,
    pageSetupRef,
    updateRef,
    interchangeFileRef,
    docxFileRef,
    imageFileRef,
    setPageSetupRevision,
    setRibbonTab,
    isDocumentCurrent,
    translate
  } = context;
  const {
    interchangePreview,
    setInterchangePreview,
    setInterchangeError,
    docxPreview,
    setDocxPreview,
    setDocxError,
    setDocxBusy,
    imageUploading,
    setImageUploading,
    setImageUploadError
  } = dialogState;
  const i18n = { t: translate };

  function previewExport(format: NotepadInterchangeFormat): void {
    if (!editor) return;
    const exported = serializeNotepadInterchange(editor.state.doc, format);
    setInterchangeError(null);
    setInterchangePreview({
      direction: "export",
      format,
      fileName: notepadInterchangeFileName(activeDocument.title, format),
      content: exported.content,
      diagnostics: exported.diagnostics
    });
  }

  async function previewImportFile(file: File | undefined): Promise<void> {
    if (!file) return;
    const format = notepadInterchangeFormatForFile(file);
    if (!format) {
      setInterchangeError(i18n.t("notepad.interchange.unsupportedFile"));
      setInterchangePreview(null);
      return;
    }
    if (file.size > NOTEPAD_INTERCHANGE_MAX_FILE_BYTES) {
      setInterchangeError(i18n.t("notepad.interchange.fileTooLarge"));
      setInterchangePreview(null);
      return;
    }
    const content = await file.text();
    if (!isDocumentCurrent()) return;
    const parsed = parseNotepadInterchange(content, format);
    setInterchangeError(null);
    setInterchangePreview({
      direction: "import",
      format,
      fileName: file.name,
      content,
      document: parsed.document,
      diagnostics: parsed.diagnostics
    });
    if (interchangeFileRef.current) interchangeFileRef.current.value = "";
  }

  function applyInterchangePreview(): void {
    if (!interchangePreview || !editor) return;
    if (interchangePreview.direction === "export") {
      downloadNotepadInterchange(interchangePreview.content, interchangePreview.fileName, interchangePreview.format);
      setInterchangePreview(null);
      return;
    }
    if (!editor.isEditable || !interchangePreview.document) return;
    editor.commands.setContent(interchangePreview.document, { emitUpdate: true, errorOnInvalidContent: true });
    setInterchangePreview(null);
    editor.commands.focus();
  }

  async function previewDocxExport(): Promise<void> {
    if (!editor || !activeDocument.resourceId) return;
    setDocxBusy(true);
    setDocxError(null);
    try {
      const content = {
        ...contentRef.current,
        document: editor.getJSON() as NotepadDocumentNode
      };
      const preview = await requestNotepadDocxExport(
        activeDocument.projectId,
        activeDocument.resourceId,
        content,
        activeDocument.title
      );
      if (!isDocumentCurrent()) return;
      setDocxPreview(preview);
    } catch (error) {
      if (!isDocumentCurrent()) return;
      setDocxPreview(null);
      setDocxError(error instanceof Error ? error.message : i18n.t("notepad.docx.failed"));
    } finally {
      if (isDocumentCurrent()) setDocxBusy(false);
    }
  }

  async function previewDocxImport(file: File | undefined): Promise<void> {
    if (!file || !activeDocument.resourceId) return;
    if (!file.name.toLowerCase().endsWith(".docx")) {
      setDocxError(i18n.t("notepad.docx.unsupportedFile"));
      return;
    }
    if (!file.size || file.size > NOTEPAD_DOCX_MAX_FILE_BYTES) {
      setDocxError(i18n.t("notepad.docx.fileTooLarge"));
      return;
    }
    setDocxBusy(true);
    setDocxError(null);
    try {
      const preview = await requestNotepadDocxImportPreview(
        activeDocument.projectId,
        activeDocument.resourceId,
        file
      );
      if (!isDocumentCurrent()) return;
      setDocxPreview(preview);
    } catch (error) {
      if (!isDocumentCurrent()) return;
      setDocxPreview(null);
      setDocxError(error instanceof Error ? error.message : i18n.t("notepad.docx.failed"));
    } finally {
      if (isDocumentCurrent()) {
        setDocxBusy(false);
        if (docxFileRef.current) docxFileRef.current.value = "";
      }
    }
  }

  async function insertPicture(file: File | undefined): Promise<void> {
    if (!file || !editor?.isEditable || imageUploading) return;
    setImageUploading(true);
    setImageUploadError(null);
    try {
      const attributes = await uploadNotepadImage(
        activeDocument.projectId,
        activeDocument.resourceId ?? activeDocument.id,
        file
      );
      if (!isDocumentCurrent() || editor.isDestroyed) return;
      editor.chain().focus().insertContent({ type: "image", attrs: attributes }).run();
      editor.chain().focus().setNodeSelection(Math.max(0, editor.state.selection.from - 1)).run();
      setRibbonTab("layout");
    } catch (error) {
      if (!isDocumentCurrent()) return;
      setImageUploadError(error instanceof Error ? error.message : i18n.t("notepad.image.uploadFailed"));
    } finally {
      if (isDocumentCurrent()) {
        setImageUploading(false);
        if (imageFileRef.current) imageFileRef.current.value = "";
      }
    }
  }

  function updateSelectedImage(attributes: {
    alignment?: NotepadImageAlignment;
    widthMm?: number;
    wrapStyle?: NotepadImageWrapStyle;
  }): void {
    if (!editor || !editorState.image) return;
    const selection = editor.state.selection;
    const selectedNode = "node" in selection ? selection.node as ProseMirrorNode : null;
    const nodePosition = selectedNode?.type.name === "image" ? selection.from : null;
    editor.commands.updateAttributes("image", attributes);
    if (nodePosition !== null) editor.commands.setNodeSelection(nodePosition);
    editor.commands.focus();
  }

  function applyDocxPreview(): void {
    if (!docxPreview || !editor) return;
    if (docxPreview.kind === "foundry.notepad.docx.export") {
      try {
        downloadNotepadDocx(docxPreview);
        setDocxPreview(null);
      } catch (error) {
        setDocxError(error instanceof Error ? error.message : i18n.t("notepad.docx.failed"));
      }
      return;
    }
    if (!editor.isEditable) return;
    const pageSetup = docxPreview.pageSetup ?? contentRef.current.pageSetup;
    const previousSectionIds = contentRef.current.sectionOverrides.map((override) => override.sectionId);
    const content = {
      ...contentRef.current,
      document: docxPreview.document,
      pageSetup,
      sectionOverrides: []
    };
    contentRef.current = content;
    pageSetupRef.current = pageSetup;
    if (collaboration.mode === "collaborative") {
      collaboration.setPageSetup(pageSetup);
      for (const sectionId of previousSectionIds) collaboration.clearSectionOverrides(sectionId);
      collaboration.setDocumentRoot(docxPreview.document);
    }
    editor.commands.setContent(docxPreview.document as JSONContent, { emitUpdate: true, errorOnInvalidContent: true });
    setPageSetupRevision((revision) => revision + 1);
    updateRef.current({ content });
    setDocxPreview(null);
    editor.commands.focus();
  }

  return {
    previewExport,
    previewImportFile,
    applyInterchangePreview,
    previewDocxExport,
    previewDocxImport,
    insertPicture,
    updateSelectedImage,
    applyDocxPreview
  };
}
