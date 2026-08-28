import { useEffect, useState } from "react";
import type {
  NotepadColumnLayoutDraft,
  NotepadFontDialogDraft,
  NotepadFontDialogField,
  NotepadFontDialogTab,
  NotepadInterchangePreview,
  NotepadLineNumberDraft,
  NotepadPageSetupDialogTab,
  NotepadPageSetupDraft,
  NotepadParagraphDecorationDialogDraft,
  NotepadParagraphDecorationDialogField,
  NotepadParagraphDecorationDialogTab,
  NotepadParagraphDialogDraft,
  NotepadParagraphDialogField,
  NotepadParagraphDialogTab,
  NotepadTabStopDialogDraft
} from "./NotepadEditorSupport";
import {
  emptyColumnLayoutDraft,
  emptyFontDialogDraft,
  emptyLineNumberDraft,
  emptyPageSetupDraft,
  emptyParagraphDecorationDialogDraft,
  emptyParagraphDialogDraft,
  emptyTabStopDialogDraft
} from "./NotepadEditorSupport";
import type {
  NotepadDocxExportPreview,
  NotepadDocxImportPreview
} from "./notepadDocxClient";

/**
 * Owns modal and transient operation state for one document.
 *
 * Dialog drafts are deliberately reset on document navigation so a pending
 * import, layout change, or formatting draft cannot be confirmed against a
 * document other than the one that produced it.
 */
export function useNotepadEditorDialogState(documentId: string) {
  const [advancedFontOpen, setAdvancedFontOpen] = useState(false);
  const [fontDialogTab, setFontDialogTab] = useState<NotepadFontDialogTab>("font");
  const [fontDialogDraft, setFontDialogDraft] =
    useState<NotepadFontDialogDraft>(emptyFontDialogDraft);
  const [fontDialogDirtyFields, setFontDialogDirtyFields] =
    useState<readonly NotepadFontDialogField[]>([]);
  const [fontDialogError, setFontDialogError] = useState<string | null>(null);
  const [paragraphDecorationDialogOpen, setParagraphDecorationDialogOpen] = useState(false);
  const [paragraphDecorationDialogTab, setParagraphDecorationDialogTab] =
    useState<NotepadParagraphDecorationDialogTab>("borders");
  const [paragraphDecorationDialogDraft, setParagraphDecorationDialogDraft] =
    useState<NotepadParagraphDecorationDialogDraft>(emptyParagraphDecorationDialogDraft);
  const [paragraphDecorationDialogDirtyFields, setParagraphDecorationDialogDirtyFields] =
    useState<readonly NotepadParagraphDecorationDialogField[]>([]);
  const [insertTableToolsOpen, setInsertTableToolsOpen] = useState(false);
  const [sortDialogOpen, setSortDialogOpen] = useState(false);
  const [sortDirection, setSortDirection] =
    useState<"ascending" | "descending">("ascending");
  const [paragraphDialogOpen, setParagraphDialogOpen] = useState(false);
  const [paragraphDialogTab, setParagraphDialogTab] =
    useState<NotepadParagraphDialogTab>("indentsSpacing");
  const [paragraphDialogDraft, setParagraphDialogDraft] =
    useState<NotepadParagraphDialogDraft>(emptyParagraphDialogDraft);
  const [paragraphDialogDirtyFields, setParagraphDialogDirtyFields] =
    useState<readonly NotepadParagraphDialogField[]>([]);
  const [paragraphDialogError, setParagraphDialogError] = useState<string | null>(null);
  const [tabStopDialogOpen, setTabStopDialogOpen] = useState(false);
  const [tabStopDialogDraft, setTabStopDialogDraft] =
    useState<NotepadTabStopDialogDraft>(emptyTabStopDialogDraft);
  const [tabStopDialogError, setTabStopDialogError] = useState<string | null>(null);
  const [pageSetupDialogOpen, setPageSetupDialogOpen] = useState(false);
  const [pageSetupDialogTab, setPageSetupDialogTab] =
    useState<NotepadPageSetupDialogTab>("margins");
  const [pageSetupDraft, setPageSetupDraft] =
    useState<NotepadPageSetupDraft>(emptyPageSetupDraft);
  const [pageSetupError, setPageSetupError] = useState<string | null>(null);
  const [lineNumberDialogOpen, setLineNumberDialogOpen] = useState(false);
  const [lineNumberDraft, setLineNumberDraft] =
    useState<NotepadLineNumberDraft>(emptyLineNumberDraft);
  const [lineNumberError, setLineNumberError] = useState<string | null>(null);
  const [columnDialogOpen, setColumnDialogOpen] = useState(false);
  const [columnLayoutDraft, setColumnLayoutDraft] =
    useState<NotepadColumnLayoutDraft>(emptyColumnLayoutDraft);
  const [columnLayoutError, setColumnLayoutError] = useState<string | null>(null);
  const [statisticsDialogOpen, setStatisticsDialogOpen] = useState(false);
  const [interchangePreview, setInterchangePreview] =
    useState<NotepadInterchangePreview | null>(null);
  const [interchangeError, setInterchangeError] = useState<string | null>(null);
  const [docxPreview, setDocxPreview] =
    useState<NotepadDocxExportPreview | NotepadDocxImportPreview | null>(null);
  const [docxError, setDocxError] = useState<string | null>(null);
  const [docxBusy, setDocxBusy] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);

  useEffect(() => {
    setAdvancedFontOpen(false);
    setFontDialogTab("font");
    setFontDialogDraft(emptyFontDialogDraft);
    setFontDialogDirtyFields([]);
    setFontDialogError(null);
    setParagraphDecorationDialogOpen(false);
    setParagraphDecorationDialogTab("borders");
    setParagraphDecorationDialogDraft(emptyParagraphDecorationDialogDraft);
    setParagraphDecorationDialogDirtyFields([]);
    setInsertTableToolsOpen(false);
    setSortDialogOpen(false);
    setSortDirection("ascending");
    setParagraphDialogOpen(false);
    setParagraphDialogTab("indentsSpacing");
    setParagraphDialogDraft(emptyParagraphDialogDraft);
    setParagraphDialogDirtyFields([]);
    setParagraphDialogError(null);
    setTabStopDialogOpen(false);
    setTabStopDialogDraft(emptyTabStopDialogDraft);
    setTabStopDialogError(null);
    setPageSetupDialogOpen(false);
    setPageSetupDialogTab("margins");
    setPageSetupDraft(emptyPageSetupDraft);
    setPageSetupError(null);
    setLineNumberDialogOpen(false);
    setLineNumberDraft(emptyLineNumberDraft);
    setLineNumberError(null);
    setColumnDialogOpen(false);
    setColumnLayoutDraft(emptyColumnLayoutDraft);
    setColumnLayoutError(null);
    setStatisticsDialogOpen(false);
    setInterchangePreview(null);
    setInterchangeError(null);
    setDocxPreview(null);
    setDocxError(null);
    setDocxBusy(false);
    setImageUploading(false);
    setImageUploadError(null);
  }, [documentId]);

  return {
    advancedFontOpen, setAdvancedFontOpen,
    fontDialogTab, setFontDialogTab,
    fontDialogDraft, setFontDialogDraft,
    fontDialogDirtyFields, setFontDialogDirtyFields,
    fontDialogError, setFontDialogError,
    paragraphDecorationDialogOpen, setParagraphDecorationDialogOpen,
    paragraphDecorationDialogTab, setParagraphDecorationDialogTab,
    paragraphDecorationDialogDraft, setParagraphDecorationDialogDraft,
    paragraphDecorationDialogDirtyFields, setParagraphDecorationDialogDirtyFields,
    insertTableToolsOpen, setInsertTableToolsOpen,
    sortDialogOpen, setSortDialogOpen,
    sortDirection, setSortDirection,
    paragraphDialogOpen, setParagraphDialogOpen,
    paragraphDialogTab, setParagraphDialogTab,
    paragraphDialogDraft, setParagraphDialogDraft,
    paragraphDialogDirtyFields, setParagraphDialogDirtyFields,
    paragraphDialogError, setParagraphDialogError,
    tabStopDialogOpen, setTabStopDialogOpen,
    tabStopDialogDraft, setTabStopDialogDraft,
    tabStopDialogError, setTabStopDialogError,
    pageSetupDialogOpen, setPageSetupDialogOpen,
    pageSetupDialogTab, setPageSetupDialogTab,
    pageSetupDraft, setPageSetupDraft,
    pageSetupError, setPageSetupError,
    lineNumberDialogOpen, setLineNumberDialogOpen,
    lineNumberDraft, setLineNumberDraft,
    lineNumberError, setLineNumberError,
    columnDialogOpen, setColumnDialogOpen,
    columnLayoutDraft, setColumnLayoutDraft,
    columnLayoutError, setColumnLayoutError,
    statisticsDialogOpen, setStatisticsDialogOpen,
    interchangePreview, setInterchangePreview,
    interchangeError, setInterchangeError,
    docxPreview, setDocxPreview,
    docxError, setDocxError,
    docxBusy, setDocxBusy,
    imageUploading, setImageUploading,
    imageUploadError, setImageUploadError
  };
}

export type NotepadEditorDialogState = ReturnType<typeof useNotepadEditorDialogState>;
