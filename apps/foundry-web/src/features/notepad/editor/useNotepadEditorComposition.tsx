import { Icon, Tag } from "@blueprintjs/core";
import {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type { CSSProperties } from "react";
import {
  NOTEPAD_ROOT_SECTION_ID,
  notepadPageRegionProperty, pruneNotepadSectionOverrides, resolveNotepadPageDecoration,
  resolveNotepadPageNumbering, resolveNotepadLineNumbering, resolveNotepadColumnWidthsPercent,
  selectNotepadPageRegionVariant,
  type NotepadUnderlineStyle,
  type NotepadHeadingNumberingConfig,
  type NotepadDocumentNode,
  type NotepadPageSetup,
  type NotepadTabStopAlignment,
  type NotepadTabStopLeader
} from "#shared/notepad";
import {
  Editor, createNotepadEditorExtensions,
  findNotepadTextMatches, notepadCaptionEntries,
  notepadCitationSources, notepadCitationTransaction,
  notepadCommentDiagnostics, notepadCommentThreads,
  notepadCrossReferenceTransaction, notepadDocumentOutline,
  notepadHeadingNumberingConfig, notepadHeadingNumberingTransaction, notepadNoteEntries,
  notepadReferenceTargets, notepadTrackedChangeDiagnostics,
  notepadTrackedChanges,
  notepadSelectionIsSortable, notepadSortSelectionTransaction,
  notepadTextStatistics, subscribeNotepadHistoryState, type JSONContent,
  type NotepadTextStatistics,
} from "#notepad-runtime/editor";
import { useProductContextActions, useProductContextCrumb } from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { notepadYjsSessionAllowsEditing } from "../runtime/notepadYjsSession";
import { useNotepadYjsSession } from "../runtime/useNotepadYjsSession";
import { pageIndexForPosition } from "./notepadPagination";
import { useNotepadPagination } from "./useNotepadPagination";
import { useNotepadLineNumbers } from "./useNotepadLineNumbers";
import { createNotepadDocumentCommandPort } from "./notepadDocumentCommandPort";
import { emptyNotepadEditorSnapshot, notepadEditorSnapshot } from "./notepadEditorSnapshot";
import {
  type NotepadColumnLayoutDraft, wordFontSizePresets, notepadWordRibbonTabs, RibbonGroup,
  StatisticsRow, FontDialogSelect, ParagraphDialogMetricField, notepadEditorContextSnapshot,
  createNotepadAiInlineSuggestionPort, ParagraphFormatSelect, ParagraphFormatNumberInput,
  type NotepadParagraphBorderQuickStyle,
  EMPTY_TEXT_STATISTICS, pageNumberForDocumentPosition, notepadPageRegionDisplayText, notepadLogicalPageNumbers,
  paragraphStyleQuickOptions, paragraphStyleMoreOptions, bulletListStyleOptions, numberingStyleOptions,
  sectionOverrideStates, resolveSectionPageRegionOptionsFromStates, resolveSectionPageSetupFromStates,
  resolveSectionRegionSource, sectionRegionDocument,
  pageRegionVariantForPaginationPage,
  pageSetupStyle, pageFrameStyle, pageRegionLayerStyle, watermarkStyle,
  pageMarginPreset, collaborationIntent, collaborationLabel,
} from "./NotepadEditorSupport";
import type { NotepadEditorProps } from "./notepadEditorContracts";
import { useNotepadEditorWorkspaceState } from "./useNotepadEditorWorkspaceState";
import { useNotepadEditorReferenceState } from "./useNotepadEditorReferenceState";
import { useNotepadEditorEditingDraftState } from "./useNotepadEditorEditingDraftState";
import { useNotepadEditorDialogState } from "./useNotepadEditorDialogState";
import { createNotepadEditorReviewCommands } from "./notepadEditorReviewCommands";
import { createNotepadEditorFindCommands } from "./notepadEditorFindCommands";
import { createNotepadEditorReferenceCommands } from "./notepadEditorReferenceCommands";
import { createNotepadEditorPageCommands } from "./notepadEditorPageCommands";
import { createNotepadEditorFormattingCommands } from "./notepadEditorFormattingCommands";
import { useNotepadEditorClipboardCommands } from "./useNotepadEditorClipboardCommands";
import { createNotepadEditorDocumentIoCommands } from "./notepadEditorDocumentIoCommands";

export function useNotepadEditorComposition({
  activeDocument,
  bottomAccessory,
  collaborationUser,
  notice,
  onBack,
  onAiInlineSuggestionPortChange,
  onCommandPortChange,
  onContextChange,
  onUpdateDocument
}: NotepadEditorProps) {
  const i18n = useI18n();
  const editorAriaLabel = i18n.t("notepad.editorAria");
  const collaboration = useNotepadYjsSession(activeDocument, collaborationUser);
  const collaborativeDocumentAttributes = collaboration.mode === "collaborative"
    ? collaboration.snapshot.documentAttributes
    : null;
  const collaborativeDocumentAttributesSignature = JSON.stringify(collaborativeDocumentAttributes);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorState, setEditorState] = useState(emptyNotepadEditorSnapshot);
  const dialogState = useNotepadEditorDialogState(activeDocument.id);
  const {
    ribbonTab,
    setRibbonTab,
    showFormattingMarks,
    setShowFormattingMarks,
    showRuler,
    setShowRuler,
    viewMode,
    setViewMode,
    zoom,
    setZoom,
    navigationOpen,
    setNavigationOpen,
    navigationSearchFocus,
    setNavigationSearchFocus,
    activeReferencePanel,
    setActiveReferencePanel,
    referencePanelFocusRequest,
    setReferencePanelFocusRequest,
    activePageRegionTarget,
    setActivePageRegionTarget,
    pageRegionFocusRequest,
    setPageRegionFocusRequest,
    reviewOpen,
    setReviewOpen
  } = useNotepadEditorWorkspaceState(activeDocument.id);
  const {
    advancedFontOpen,
    fontDialogTab, setFontDialogTab,
    fontDialogDraft,
    fontDialogError,
    paragraphDecorationDialogOpen,
    paragraphDecorationDialogTab, setParagraphDecorationDialogTab,
    paragraphDecorationDialogDraft,
    insertTableToolsOpen, setInsertTableToolsOpen,
    sortDialogOpen, setSortDialogOpen,
    sortDirection, setSortDirection,
    paragraphDialogOpen,
    paragraphDialogTab, setParagraphDialogTab,
    paragraphDialogDraft, setParagraphDialogDraft,
    paragraphDialogError,
    tabStopDialogOpen,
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
    docxBusy,
    imageUploading,
    imageUploadError
  } = dialogState;
  const [quickParagraphShadingColor, setQuickParagraphShadingColor] = useState("#fff3cd");
  const [quickParagraphBorder, setQuickParagraphBorder] = useState<NotepadParagraphBorderQuickStyle>({
    paragraphBorderStyle: "solid",
    paragraphBorderColor: "#5f6b7c",
    paragraphBorderWidthPt: 1,
    paragraphPaddingPt: 4
  });
  const [quickFontColor, setQuickFontColor] = useState<string | null>("#20252b");
  const [quickHighlightColor, setQuickHighlightColor] = useState<string | null>("#fff2a8");
  const [quickUnderlineStyle, setQuickUnderlineStyle] = useState<NotepadUnderlineStyle>("single");
  const [fontSizeDraft, setFontSizeDraft] = useState("");
  const [tabStopAlignment, setTabStopAlignment] = useState<NotepadTabStopAlignment>("left");
  const [tabStopLeader, setTabStopLeader] = useState<NotepadTabStopLeader>("none");
  const editingDraftState = useNotepadEditorEditingDraftState(activeDocument.id);
  const {
    linkDialogOpen,
    linkText,
    setLinkText,
    linkUrl,
    setLinkUrl,
    linkTitle,
    setLinkTitle,
    linkTargetBlank,
    setLinkTargetBlank,
    linkError,
    setLinkError,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    trackedReplacement,
    setTrackedReplacement,
    findQuery,
    setFindQuery,
    replaceValue,
    setReplaceValue,
    findCaseSensitive,
    setFindCaseSensitive,
    findWholeWord,
    setFindWholeWord,
    activeMatchIndex,
    setActiveMatchIndex,
    rubyAnnotation,
    setRubyAnnotation,
    pasteSpecialOpen,
    pasteSpecialMode,
    setPasteSpecialMode
  } = editingDraftState;
  const [, setPageSetupRevision] = useState(0);
  const {
    bookmarkName,
    setBookmarkName,
    referenceTargetId,
    setReferenceTargetId,
    referenceDisplayMode,
    setReferenceDisplayMode,
    noteKind,
    setNoteKind,
    noteText,
    setNoteText,
    captionKind,
    setCaptionKind,
    captionText,
    setCaptionText,
    citationTitle,
    setCitationTitle,
    citationAuthors,
    setCitationAuthors,
    citationYear,
    setCitationYear,
    citationStyle,
    setCitationStyle,
    citationSourceId,
    setCitationSourceId,
    citationLocator,
    setCitationLocator
  } = useNotepadEditorReferenceState(activeDocument.id);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const fontFamilySelectRef = useRef<HTMLSelectElement | null>(null);
  const fontSizeInputRef = useRef<HTMLInputElement | null>(null);
  const interchangeFileRef = useRef<HTMLInputElement | null>(null);
  const docxFileRef = useRef<HTMLInputElement | null>(null);
  const imageFileRef = useRef<HTMLInputElement | null>(null);
  const activeDocumentRef = useRef(activeDocument);
  const contentRef = useRef(activeDocument.content);
  const pageSetupRef = useRef<NotepadPageSetup>(activeDocument.content.pageSetup);
  const textFormatSelectionRef = useRef<{ from: number; to: number } | null>(null);
  const compositionInputRef = useRef(false);
  const crossReferencePanelRef = useRef<HTMLElement | null>(null);
  const notePanelRef = useRef<HTMLElement | null>(null);
  const captionPanelRef = useRef<HTMLElement | null>(null);
  const citationPanelRef = useRef<HTMLElement | null>(null);
  const loadedDocumentIdRef = useRef(activeDocument.id);
  const updateRef = useRef(onUpdateDocument);
  const contextChangeRef = useRef(onContextChange);
  const commandPortChangeRef = useRef(onCommandPortChange);
  const aiInlineSuggestionPortChangeRef = useRef(onAiInlineSuggestionPortChange);
  const collaborationEditable = collaboration.mode === "local"
    || (collaboration.mode === "collaborative"
      && notepadYjsSessionAllowsEditing(collaboration.descriptor.access, collaboration.snapshot.status));

  if (loadedDocumentIdRef.current !== activeDocument.id) {
    loadedDocumentIdRef.current = activeDocument.id;
    contentRef.current = activeDocument.content;
    pageSetupRef.current = activeDocument.content.pageSetup;
  }
  activeDocumentRef.current = activeDocument;
  updateRef.current = onUpdateDocument;
  contextChangeRef.current = onContextChange;
  commandPortChangeRef.current = onCommandPortChange;
  aiInlineSuggestionPortChangeRef.current = onAiInlineSuggestionPortChange;

  const {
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
  } = useNotepadEditorClipboardCommands({
    documentId: activeDocument.id,
    editor,
    editorState,
    editingDraftState
  });

  const {
    previewExport,
    previewImportFile,
    applyInterchangePreview,
    previewDocxExport,
    previewDocxImport,
    insertPicture,
    updateSelectedImage,
    applyDocxPreview
  } = createNotepadEditorDocumentIoCommands({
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
    isDocumentCurrent: () => activeDocumentRef.current.id === activeDocument.id,
    translate: i18n.t
  });

  useEffect(() => {
    if (!editorHostRef.current || collaboration.mode === "loading" || collaboration.mode === "error") return;
    const isCollaborative = collaboration.mode === "collaborative";
    const contextDocument = isCollaborative ? collaboration.binding.document : undefined;
    let disposed = false;
    let instance: Editor;
    instance = new Editor({
      element: editorHostRef.current,
      extensions: createNotepadEditorExtensions(isCollaborative ? collaboration.binding : undefined),
      ...(isCollaborative ? {} : { content: activeDocumentRef.current.content.document as JSONContent }),
      editable: collaborationEditable,
      editorProps: {
        attributes: {
          class: "notepad-prosemirror",
          "aria-label": editorAriaLabel
        },
        handleDOMEvents: {
          compositionstart: () => {
            compositionInputRef.current = true;
            contextChangeRef.current?.(notepadEditorContextSnapshot(instance, contextDocument, true));
            return false;
          },
          compositionend: () => {
            compositionInputRef.current = false;
            globalThis.queueMicrotask(() => {
              if (disposed || instance.isDestroyed) return;
              contextChangeRef.current?.(notepadEditorContextSnapshot(instance, contextDocument, false));
            });
            return false;
          },
          copy: (_view, event) => handleNativeCopyOrCut(instance, event as ClipboardEvent, "copy"),
          cut: (_view, event) => handleNativeCopyOrCut(instance, event as ClipboardEvent, "cut"),
          paste: (_view, event) => handleNativePaste(instance, event as ClipboardEvent),
          keydown: (_view, event) => {
            const keyboardEvent = event as KeyboardEvent;
            const commandKey = (keyboardEvent.ctrlKey || keyboardEvent.metaKey)
              && !keyboardEvent.altKey && !keyboardEvent.shiftKey;
            const formatCommandKey = (keyboardEvent.ctrlKey || keyboardEvent.metaKey)
              && !keyboardEvent.altKey && keyboardEvent.shiftKey;
            const pasteSpecialCommandKey = (keyboardEvent.ctrlKey || keyboardEvent.metaKey)
              && keyboardEvent.altKey && !keyboardEvent.shiftKey;
            const key = keyboardEvent.key.toLowerCase();
            if (keyboardEvent.key === "Escape" && hasPendingFormatPainter()) {
              keyboardEvent.preventDefault();
              cancelFormatPainter();
              return true;
            }
            if (pasteSpecialCommandKey && key === "v") {
              keyboardEvent.preventDefault();
              if (instance.isEditable) openPasteSpecial(instance);
              return true;
            }
            if (formatCommandKey && (key === "8" || keyboardEvent.code === "Digit8")) {
              keyboardEvent.preventDefault();
              setShowFormattingMarks((visible) => !visible);
              return true;
            }
            if (formatCommandKey && (key === "c" || key === "v")) {
              keyboardEvent.preventDefault();
              if (key === "c") copySelectedFormatting(instance);
              else pasteSelectedFormatting(instance);
              return true;
            }
            if (formatCommandKey && (key === "f" || key === "p")) {
              keyboardEvent.preventDefault();
              rememberTextFormatSelection();
              if (key === "f") {
                fontFamilySelectRef.current?.focus();
              } else {
                fontSizeInputRef.current?.focus();
                fontSizeInputRef.current?.select();
              }
              return true;
            }
            if (commandKey && key === "d") {
              keyboardEvent.preventDefault();
              openAdvancedFontDialog(instance);
              return true;
            }
            if (commandKey && key === "k") {
              keyboardEvent.preventDefault();
              if (instance.isEditable) openLinkDialogForEditor(instance);
              return true;
            }
            if (commandKey && (key === "f" || key === "h")) {
              keyboardEvent.preventDefault();
              openNavigationSearch(key === "f" ? "find" : "replace");
              return true;
            }
            return false;
          },
          mouseup: () => {
            applyPendingFormatPainter(instance);
            return false;
          },
          touchend: () => {
            applyPendingFormatPainter(instance);
            return false;
          },
          keyup: (_view, event) => {
            if (event.key === "Escape") cancelFormatPainter();
            else applyPendingFormatPainter(instance);
            return false;
          }
        }
      },
      onUpdate: ({ editor: currentEditor }) => {
        const document = currentEditor.getJSON() as NotepadDocumentNode;
        const content = {
          ...contentRef.current,
          document,
          sectionOverrides: pruneNotepadSectionOverrides(
            document,
            contentRef.current.sectionOverrides
          )
        };
        contentRef.current = content;
        setEditorState(notepadEditorSnapshot(currentEditor));
        if (collaboration.mode === "collaborative") collaboration.setDocumentRoot(document);
        updateRef.current({ content });
      },
      onSelectionUpdate: ({ editor: currentEditor }) => {
        if (currentEditor.view.hasFocus()) textFormatSelectionRef.current = null;
        setEditorState(notepadEditorSnapshot(currentEditor));
      },
      onTransaction: ({ editor: currentEditor }) => {
        setEditorState(notepadEditorSnapshot(currentEditor));
        contextChangeRef.current?.(notepadEditorContextSnapshot(
          currentEditor,
          contextDocument,
          compositionInputRef.current || currentEditor.view.composing
        ));
      }
    });
    setEditor(instance);
    setEditorState(notepadEditorSnapshot(instance));
    contextChangeRef.current?.(notepadEditorContextSnapshot(
      instance,
      contextDocument,
      false
    ));
    commandPortChangeRef.current?.(createNotepadDocumentCommandPort(
      instance,
      isCollaborative ? collaboration.binding.document : undefined
    ));
    aiInlineSuggestionPortChangeRef.current?.(createNotepadAiInlineSuggestionPort(instance));
    const unsubscribeHistoryState = isCollaborative
      ? subscribeNotepadHistoryState(instance.state, () => setEditorState(notepadEditorSnapshot(instance)))
      : () => undefined;
    return () => {
      disposed = true;
      compositionInputRef.current = false;
      unsubscribeHistoryState();
      resetClipboardSession();
      contextChangeRef.current?.(null);
      commandPortChangeRef.current?.(null);
      aiInlineSuggestionPortChangeRef.current?.(null);
      setEditor(null);
      instance.destroy();
      editorHostRef.current?.replaceChildren();
    };
  }, [activeDocument.id, collaboration.binding, collaboration.mode]);

  useEffect(() => {
    editor?.view.dom.setAttribute("aria-label", editorAriaLabel);
  }, [editor, editorAriaLabel]);

  useEffect(() => {
    editor?.setEditable(collaborationEditable);
  }, [collaborationEditable, editor]);

  useEffect(() => {
    setFontSizeDraft(editorState.fontSizePt === null ? "" : String(editorState.fontSizePt));
  }, [editorState.fontSizePt]);

  useEffect(() => {
    if (!navigationOpen || !activeReferencePanel) return;
    const target = {
      crossReference: { panel: crossReferencePanelRef.current, selector: "select:not(:disabled)" },
      note: { panel: notePanelRef.current, selector: "textarea:not(:disabled)" },
      caption: { panel: captionPanelRef.current, selector: "input:not(:disabled)" },
      citation: { panel: citationPanelRef.current, selector: "input:not(:disabled)" }
    }[activeReferencePanel];
    const { panel, selector } = target;
    if (!panel) return;
    const frame = window.requestAnimationFrame(() => {
      panel.scrollIntoView({ block: "nearest" });
      const control = panel.querySelector<HTMLElement>(selector);
      control?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeReferencePanel, navigationOpen, referencePanelFocusRequest]);

  useEffect(() => {
    if (!navigationOpen || activeReferencePanel || !navigationSearchFocus) return;
    const frame = window.requestAnimationFrame(() => {
      const input = navigationSearchFocus.target === "find" ? findInputRef.current : replaceInputRef.current;
      input?.focus();
      input?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeReferencePanel, navigationOpen, navigationSearchFocus]);

  useEffect(() => {
    if (!editor || !collaborativeDocumentAttributes) return;
    const keys = ["citationSources", "commentThreads", "trackedChanges", "headingNumbering"] as const;
    const changed = keys.some((key) => JSON.stringify(editor.state.doc.attrs[key])
      !== JSON.stringify(collaborativeDocumentAttributes[key]));
    if (!changed) return;
    const transaction = editor.state.tr.setMeta("notepadRootMetadataSync", true);
    for (const key of keys) transaction.setDocAttribute(key, structuredClone(collaborativeDocumentAttributes[key]));
    editor.view.dispatch(transaction);
  }, [collaborativeDocumentAttributesSignature, editor]);

  const readOnly = !collaborationEditable;
  const pageRegionBinding = collaboration.mode === "collaborative"
    ? collaboration.binding
    : collaboration.mode === "local" ? null : undefined;
  const sectionStates = collaboration.mode === "collaborative"
    ? collaboration.snapshot.sectionOverrides
    : sectionOverrideStates(contentRef.current.sectionOverrides);
  const currentSectionId = editorState.currentSectionId;
  const basePageSetup = collaboration.mode === "collaborative"
    ? collaboration.snapshot.pageSetup ?? contentRef.current.pageSetup
    : contentRef.current.pageSetup;
  const pageSetup = resolveSectionPageSetupFromStates(
    basePageSetup,
    contentRef.current.document,
    sectionStates,
    currentSectionId
  );
  pageSetupRef.current = pageSetup;
  const pagination = useNotepadPagination(
    editor,
    contentRef.current,
    viewMode === "page"
  );
  const lineNumberMarkers = useNotepadLineNumbers(
    editor,
    pagination,
    viewMode === "page",
    editorState,
    zoom
  );
  const currentPageIndex = pageIndexForPosition(
    pagination,
    editorState.currentBlockIndex,
    editorState.currentBlockOffset
  );
  const currentPage = pagination.pages[currentPageIndex] ?? pagination.pages[0]!;
  const currentBlockPlacement = pagination.placements.find((placement) => (
    placement.blockIndex === editorState.currentBlockIndex
  ));
  const rulerContentLeftMm = currentBlockPlacement
    ? (currentBlockPlacement.leftPx - currentPage.leftPx) * 25.4 / 96
    : undefined;
  const rulerContentWidthMm = currentBlockPlacement
    ? currentBlockPlacement.widthPx * 25.4 / 96
    : undefined;
  const basePageRegionOptions = collaboration.mode === "collaborative"
    ? collaboration.snapshot.pageRegionOptions ?? contentRef.current.pageRegionOptions
    : contentRef.current.pageRegionOptions;
  const pageRegionOptions = resolveSectionPageRegionOptionsFromStates(
    basePageRegionOptions,
    contentRef.current.document,
    sectionStates,
    currentSectionId
  );
  const currentSectionPageIndex = pagination.pages
    .slice(0, currentPageIndex)
    .filter((page) => page.sectionId === currentPage.sectionId).length;
  const currentPageRegionVariant = selectNotepadPageRegionVariant(
    pageRegionOptions,
    currentPageIndex,
    currentSectionPageIndex
  );
  const headerProperty = notepadPageRegionProperty("header", currentPageRegionVariant);
  const footerProperty = notepadPageRegionProperty("footer", currentPageRegionVariant);
  const headerSourceSectionId = resolveSectionRegionSource(
    contentRef.current.document,
    sectionStates,
    currentSectionId,
    "header",
    currentPageRegionVariant
  );
  const footerSourceSectionId = resolveSectionRegionSource(
    contentRef.current.document,
    sectionStates,
    currentSectionId,
    "footer",
    currentPageRegionVariant
  );
  const headerContent = sectionRegionDocument(contentRef.current, currentSectionId, "header", currentPageRegionVariant);
  const footerContent = sectionRegionDocument(contentRef.current, currentSectionId, "footer", currentPageRegionVariant);
  const currentSectionState = sectionStates.find((state) => state.sectionId === currentSectionId);
  const headerLinked = currentSectionId !== NOTEPAD_ROOT_SECTION_ID && !currentSectionState?.[headerProperty];
  const footerLinked = currentSectionId !== NOTEPAD_ROOT_SECTION_ID && !currentSectionState?.[footerProperty];
  const collaborationStatusLabel = collaborationLabel(collaboration, i18n);
  const collaborationStatusIntent = collaborationIntent(collaboration);
  const marginPreset = pageMarginPreset(pageSetup);
  const columnLayout = pageSetup.columnLayout ?? { count: 1 as const, gapMm: 10, separator: false };
  const columnWidthsPct = resolveNotepadColumnWidthsPercent(columnLayout);
  const columnEqualWidths = columnLayout.count === 1
    || (columnLayout.count === 2 && columnWidthsPct[0] === 50 && columnWidthsPct[1] === 50)
    || (columnLayout.count === 3 && columnWidthsPct[0] === 33 && columnWidthsPct[1] === 34 && columnWidthsPct[2] === 33);
  const columnWidthPreset: NotepadColumnLayoutDraft["widthPreset"] = columnEqualWidths
    ? "equal"
    : columnWidthsPct[0] === (columnLayout.count === 2 ? 35 : 20)
      ? "leftNarrow"
      : columnWidthsPct.at(-1) === (columnLayout.count === 2 ? 35 : 20)
        ? "rightNarrow"
        : "custom";
  const columnMenuValue = columnLayout.count === 1
    ? "one"
    : columnLayout.count === 2 && columnWidthPreset === "leftNarrow"
      ? "left"
      : columnLayout.count === 2 && columnWidthPreset === "rightNarrow"
        ? "right"
        : columnLayout.count === 2 && columnWidthPreset === "equal"
          ? "two"
          : columnLayout.count === 3 && columnWidthPreset === "equal" ? "three" : "custom";
  const pageDecoration = resolveNotepadPageDecoration(pageSetup);
  const pageNumbering = resolveNotepadPageNumbering(pageSetup);
  const lineNumbering = resolveNotepadLineNumbering(pageSetup);
  const logicalPageNumbers = notepadLogicalPageNumbers(pagination.pages, contentRef.current);
  const workspaceStyle = { "--notepad-zoom": String(zoom / 100) } as CSSProperties;
  const findMatches = useMemo(() => editor && findQuery
    ? findNotepadTextMatches(editor.state.doc, findQuery, {
        caseSensitive: findCaseSensitive,
        wholeWord: findWholeWord
      })
    : [], [editor, editorState, findCaseSensitive, findQuery, findWholeWord]);
  const {
    openNavigationSearch,
    closeNavigationSearch,
    selectFindMatch,
    replaceMatches,
    replaceCurrentMatchAndSelectNext
  } = createNotepadEditorFindCommands({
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
  });
  const documentStatistics = useMemo<NotepadTextStatistics>(() => editor
    ? notepadTextStatistics(editor.state.doc)
    : EMPTY_TEXT_STATISTICS, [editor, editorState]);
  const selectionStatistics = useMemo<NotepadTextStatistics | null>(() => {
    if (!editor || editor.state.selection.empty) return null;
    return notepadTextStatistics(editor.state.doc, {
      from: editor.state.selection.from,
      to: editor.state.selection.to
    });
  }, [editor, editorState]);
  const outlineItems = useMemo(
    () => editor ? notepadDocumentOutline(editor.state.doc) : [],
    [editor, editorState]
  );
  const referenceTargets = useMemo(() => editor
    ? notepadReferenceTargets(
        editor.state.doc,
        (position) => pageNumberForDocumentPosition(editor.state.doc, pagination, position)
      )
    : [], [editor, editorState, pagination]);
  const referenceDiagnostics = useMemo(
    () => editor ? notepadCrossReferenceTransaction(editor.state, referenceTargets).diagnostics : [],
    [editor, editorState, referenceTargets]
  );
  const noteEntries = useMemo(
    () => editor ? notepadNoteEntries(editor.state.doc) : [],
    [editor, editorState]
  );
  const captionEntries = useMemo(
    () => editor ? notepadCaptionEntries(editor.state.doc) : [],
    [editor, editorState]
  );
  const citationSources = useMemo(
    () => editor ? notepadCitationSources(editor.state.doc) : [],
    [editor, editorState]
  );
  const citationDiagnostics = useMemo(
    () => editor ? notepadCitationTransaction(editor.state).diagnostics : [],
    [editor, editorState, citationSources]
  );
  const commentThreads = useMemo(
    () => editor ? notepadCommentThreads(editor.state.doc) : [],
    [editor, editorState]
  );
  const commentDiagnostics = useMemo(
    () => editor ? notepadCommentDiagnostics(editor.state.doc) : [],
    [editor, editorState]
  );
  const trackedChanges = useMemo(
    () => editor ? notepadTrackedChanges(editor.state.doc) : [],
    [editor, editorState]
  );
  const trackedChangeDiagnostics = useMemo(
    () => editor ? notepadTrackedChangeDiagnostics(editor.state.doc) : [],
    [editor, editorState]
  );
  const pendingTrackedChanges = trackedChanges.filter((change) => change.status === "pending");
  const currentPendingTrackedChange = editor ? pendingTrackedChanges.find((change) => {
    const diagnostic = trackedChangeDiagnostics.find((item) => item.changeId === change.changeId);
    if (diagnostic?.status !== "tracked" || diagnostic.from === null || diagnostic.to === null) return false;
    const { from, to, empty } = editor.state.selection;
    return empty
      ? from >= diagnostic.from && from <= diagnostic.to
      : from < diagnostic.to && to > diagnostic.from;
  }) : undefined;
  const {
    addComment,
    replyToComment,
    toggleCommentResolved,
    selectCommentAnchor,
    trackChange,
    decideTrackedChange,
    selectTrackedChange,
    selectNextTrackedChange
  } = createNotepadEditorReviewCommands({
    editor,
    collaborationUser,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    commentThreads,
    commentDiagnostics,
    trackedReplacement,
    setTrackedReplacement,
    trackedChanges,
    trackedChangeDiagnostics,
    pendingTrackedChanges,
    setReviewOpen
  });
  const headingNumbering = useMemo(
    () => editor ? notepadHeadingNumberingConfig(editor.state.doc) : { enabled: false, style: "decimal" as const, maxLevel: 3 as const },
    [editor, editorState]
  );

  const {
    openAdvancedFontDialog,
    closeAdvancedFontDialog,
    updateFontDialogDraft,
    applyFontDialog,
    openParagraphDecorationDialog,
    closeParagraphDecorationDialog,
    updateParagraphDecorationDialogDraft,
    selectParagraphBorderSetting,
    applyParagraphDecorationDialog,
    updateTextStyle,
    updateTextHighlight,
    chooseFontColor,
    chooseHighlightColor,
    changeTextCase,
    stepFontSize,
    commitFontSizeDraft,
    applyFontSizePreset,
    updateParagraphFormat,
    applyQuickParagraphSpacing,
    openParagraphDialog,
    closeParagraphDialog,
    updateParagraphDialogDraft,
    markParagraphDialogFieldsDirty,
    applyParagraphDialog,
    openTabStopDialog,
    closeTabStopDialog,
    selectTabStop,
    setTabStop,
    clearSelectedTabStop,
    applyTabStopDialog,
    changeParagraphIndent,
    chooseUnderlineStyle,
    toggleQuickUnderline,
    toggleUniformMark,
    updateStrike,
    updateDropCap,
    updateTextFlow,
    applyRubyAnnotation,
    toggleQuickParagraphShading,
    toggleQuickParagraphBorder,
    updateParagraphStyle,
    applyBulletListStyle,
    applyNumberingListStyle,
    applyMultilevelList,
    rememberTextFormatSelection,
    openLinkDialogForEditor,
    openLinkDialog,
    closeLinkDialog,
    applyLink,
    removeLink
  } = createNotepadEditorFormattingCommands({
    editor,
    editorState,
    dialogState,
    editingDraftState,
    textFormatSelectionRef,
    fontSizeDraft,
    setFontSizeDraft,
    setQuickFontColor,
    setQuickHighlightColor,
    quickUnderlineStyle,
    setQuickUnderlineStyle,
    quickParagraphShadingColor,
    setQuickParagraphShadingColor,
    quickParagraphBorder,
    setQuickParagraphBorder,
    tabStopAlignment,
    setTabStopAlignment,
    tabStopLeader,
    setTabStopLeader,
    setRibbonTab,
    translate: i18n.t
  });


  const {
    updatePageSetup,
    updatePageDecoration,
    updatePageNumbering,
    updatePaperSize,
    updateWatermark,
    updatePageRegion,
    togglePageRegionLink,
    updatePageRegionOptions,
    insertLayoutBreak,
    deleteSelectedColumnBreak,
    deleteSelectedSectionBreak,
    insertBlankPage,
    applyMarginPreset,
    openPageSetupDialog,
    applyPageSetupDraft,
    openLineNumberDialog,
    applyLineNumberDraft,
    applyColumnMenuPreset,
    applyColumnLayoutDraft,
    changeZoom,
    openPageRegionTarget
  } = createNotepadEditorPageCommands({
    editor,
    readOnly,
    columnBreakSelected: editorState.columnBreak,
    sectionBreakSelected: editorState.sectionBreak,
    collaboration,
    currentSectionId,
    currentSectionHasPageSetup: Boolean(currentSectionState?.pageSetup),
    sectionStates,
    pageSetup,
    pageRegionOptions,
    pageNumbering,
    columnLayout,
    columnWidthPreset,
    columnWidthsPct,
    contentRef,
    pageSetupRef,
    updateRef,
    setPageSetupRevision,
    pageSetupDraft,
    setPageSetupDraft,
    setPageSetupDialogOpen,
    setPageSetupDialogTab,
    setPageSetupError,
    lineNumberDraft,
    setLineNumberDraft,
    setLineNumberDialogOpen,
    setLineNumberError,
    columnLayoutDraft,
    setColumnLayoutDraft,
    setColumnDialogOpen,
    setColumnLayoutError,
    setActivePageRegionTarget,
    setPageRegionFocusRequest,
    setZoom,
    translate: i18n.t
  });


  const {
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
  } = createNotepadEditorReferenceCommands({
    editor,
    inlineInsertionAvailable: editorState.inlineInsertionAvailable,
    outlineItems,
    referenceTargets,
    noteEntries,
    captionEntries,
    citationSources,
    referenceState: {
      bookmarkName,
      setBookmarkName,
      referenceTargetId,
      setReferenceTargetId,
      referenceDisplayMode,
      setReferenceDisplayMode,
      noteKind,
      setNoteKind,
      noteText,
      setNoteText,
      captionKind,
      setCaptionKind,
      captionText,
      setCaptionText,
      citationTitle,
      setCitationTitle,
      citationAuthors,
      setCitationAuthors,
      citationYear,
      setCitationYear,
      citationStyle,
      setCitationStyle,
      citationSourceId,
      setCitationSourceId,
      citationLocator,
      setCitationLocator
    },
    pageNumberForPosition: (position) => editor
      ? pageNumberForDocumentPosition(editor.state.doc, pagination, position)
      : 1,
    translate: i18n.t,
    setActiveReferencePanel,
    setReferencePanelFocusRequest,
    setNavigationOpen
  });

  function openSortDialog(): void {
    if (!editor?.isEditable || !notepadSelectionIsSortable(editor.state)) return;
    setSortDirection("ascending");
    setSortDialogOpen(true);
  }

  function applySort(): void {
    if (!editor?.isEditable) return;
    const transaction = notepadSortSelectionTransaction(editor.state, sortDirection);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    editor.commands.focus();
    setSortDialogOpen(false);
  }

  function updateHeadingNumbering(patch: Partial<NotepadHeadingNumberingConfig>): void {
    if (!editor?.isEditable) return;
    const transaction = notepadHeadingNumberingTransaction(editor.state, { ...headingNumbering, ...patch });
    if (transaction) editor.view.dispatch(transaction);
  }

  const crumb = useMemo(() => (
    <div className="notepad-editor-context-crumb">
      <button
        aria-label={i18n.t("notepad.backToHome")}
        className="notepad-editor-context-crumb__home"
        title={i18n.t("notepad.backToHome")}
        type="button"
        onClick={onBack}
      >
        <Icon icon="box" />
        <span>{`/Projects/${activeDocument.projectName}/${i18n.t("notepad.title")}`}</span>
      </button>
      <Icon icon="chevron-right" size={12} />
      <strong>{activeDocument.title}</strong>
    </div>
  ), [activeDocument.projectName, activeDocument.title, i18n, onBack]);
  const contextActions = useMemo(() => (
    <div className="notepad-editor-actions">
      <Tag minimal intent={collaborationStatusIntent}>{collaborationStatusLabel}</Tag>
    </div>
  ), [collaborationStatusIntent, collaborationStatusLabel]);
  useProductContextCrumb(crumb);
  useProductContextActions(contextActions);
  return {
    activeDocument,
    bottomAccessory,
    notice,
    onBack,
    i18n,
    collaboration,
    editor,
    editorState,
    ribbonTab,
    setRibbonTab,
    advancedFontOpen,
    fontDialogTab,
    setFontDialogTab,
    fontDialogDraft,
    fontDialogError,
    paragraphDecorationDialogOpen,
    paragraphDecorationDialogTab,
    setParagraphDecorationDialogTab,
    paragraphDecorationDialogDraft,
    quickFontColor,
    quickHighlightColor,
    fontSizeDraft,
    setFontSizeDraft,
    insertTableToolsOpen,
    setInsertTableToolsOpen,
    tabStopAlignment,
    setTabStopAlignment,
    tabStopLeader,
    setTabStopLeader,
    showFormattingMarks,
    setShowFormattingMarks,
    showRuler,
    setShowRuler,
    sortDialogOpen,
    setSortDialogOpen,
    sortDirection,
    setSortDirection,
    paragraphDialogOpen,
    paragraphDialogTab,
    setParagraphDialogTab,
    paragraphDialogDraft,
    setParagraphDialogDraft,
    paragraphDialogError,
    tabStopDialogOpen,
    tabStopDialogDraft,
    setTabStopDialogDraft,
    tabStopDialogError,
    setTabStopDialogError,
    pageSetupDialogOpen,
    setPageSetupDialogOpen,
    pageSetupDialogTab,
    setPageSetupDialogTab,
    pageSetupDraft,
    setPageSetupDraft,
    pageSetupError,
    lineNumberDialogOpen,
    setLineNumberDialogOpen,
    lineNumberDraft,
    setLineNumberDraft,
    lineNumberError,
    columnDialogOpen,
    setColumnDialogOpen,
    columnLayoutDraft,
    setColumnLayoutDraft,
    columnLayoutError,
    statisticsDialogOpen,
    setStatisticsDialogOpen,
    interchangePreview,
    setInterchangePreview,
    interchangeError,
    setInterchangeError,
    docxPreview,
    setDocxPreview,
    docxError,
    setDocxError,
    docxBusy,
    imageUploading,
    imageUploadError,
    linkDialogOpen,
    linkText,
    setLinkText,
    linkUrl,
    setLinkUrl,
    linkTitle,
    setLinkTitle,
    linkTargetBlank,
    setLinkTargetBlank,
    linkError,
    setLinkError,
    viewMode,
    setViewMode,
    zoom,
    setZoom,
    navigationOpen,
    setNavigationOpen,
    activeReferencePanel,
    setActiveReferencePanel,
    activePageRegionTarget,
    pageRegionFocusRequest,
    reviewOpen,
    setReviewOpen,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    trackedReplacement,
    setTrackedReplacement,
    findQuery,
    setFindQuery,
    replaceValue,
    setReplaceValue,
    findCaseSensitive,
    setFindCaseSensitive,
    findWholeWord,
    setFindWholeWord,
    activeMatchIndex,
    setActiveMatchIndex,
    bookmarkName,
    setBookmarkName,
    referenceTargetId,
    setReferenceTargetId,
    referenceDisplayMode,
    setReferenceDisplayMode,
    noteKind,
    setNoteKind,
    noteText,
    setNoteText,
    captionKind,
    setCaptionKind,
    captionText,
    setCaptionText,
    citationTitle,
    setCitationTitle,
    citationAuthors,
    setCitationAuthors,
    citationYear,
    setCitationYear,
    citationStyle,
    setCitationStyle,
    citationSourceId,
    setCitationSourceId,
    citationLocator,
    setCitationLocator,
    rubyAnnotation,
    setRubyAnnotation,
    internalClipboardAvailable,
    pasteSpecialOpen,
    pasteSpecialMode,
    setPasteSpecialMode,
    formatPainterActive,
    formatPainterLocked,
    editorHostRef,
    findInputRef,
    replaceInputRef,
    fontFamilySelectRef,
    fontSizeInputRef,
    interchangeFileRef,
    docxFileRef,
    imageFileRef,
    contentRef,
    textFormatSelectionRef,
    crossReferencePanelRef,
    notePanelRef,
    captionPanelRef,
    citationPanelRef,
    openAdvancedFontDialog,
    closeAdvancedFontDialog,
    updateFontDialogDraft,
    applyFontDialog,
    openParagraphDecorationDialog,
    closeParagraphDecorationDialog,
    updateParagraphDecorationDialogDraft,
    selectParagraphBorderSetting,
    applyParagraphDecorationDialog,
    previewExport,
    previewImportFile,
    applyInterchangePreview,
    previewDocxExport,
    previewDocxImport,
    insertPicture,
    updateSelectedImage,
    applyDocxPreview,
    startFormatPainter,
    toggleFormatPainter,
    copyOrCutSelection,
    pasteClipboard,
    closePasteSpecial,
    applyPasteSpecial,
    readOnly,
    pageRegionBinding,
    sectionStates,
    currentSectionId,
    pageSetup,
    pagination,
    lineNumberMarkers,
    currentPageIndex,
    currentPage,
    rulerContentLeftMm,
    rulerContentWidthMm,
    basePageRegionOptions,
    pageRegionOptions,
    currentPageRegionVariant,
    headerSourceSectionId,
    footerSourceSectionId,
    headerContent,
    footerContent,
    headerLinked,
    footerLinked,
    marginPreset,
    columnMenuValue,
    pageDecoration,
    pageNumbering,
    lineNumbering,
    logicalPageNumbers,
    workspaceStyle,
    findMatches,
    documentStatistics,
    selectionStatistics,
    outlineItems,
    referenceTargets,
    referenceDiagnostics,
    noteEntries,
    citationSources,
    citationDiagnostics,
    commentThreads,
    commentDiagnostics,
    trackedChanges,
    trackedChangeDiagnostics,
    pendingTrackedChanges,
    currentPendingTrackedChange,
    headingNumbering,
    updateTextStyle,
    updateTextHighlight,
    chooseFontColor,
    chooseHighlightColor,
    changeTextCase,
    stepFontSize,
    commitFontSizeDraft,
    applyFontSizePreset,
    updateParagraphFormat,
    applyQuickParagraphSpacing,
    openParagraphDialog,
    closeParagraphDialog,
    updateParagraphDialogDraft,
    markParagraphDialogFieldsDirty,
    applyParagraphDialog,
    openTabStopDialog,
    closeTabStopDialog,
    selectTabStop,
    setTabStop,
    clearSelectedTabStop,
    applyTabStopDialog,
    changeParagraphIndent,
    chooseUnderlineStyle,
    toggleQuickUnderline,
    toggleUniformMark,
    updateStrike,
    updateDropCap,
    updateTextFlow,
    applyRubyAnnotation,
    toggleQuickParagraphShading,
    toggleQuickParagraphBorder,
    updateParagraphStyle,
    applyBulletListStyle,
    applyNumberingListStyle,
    applyMultilevelList,
    rememberTextFormatSelection,
    openLinkDialog,
    closeLinkDialog,
    applyLink,
    removeLink,
    updatePageSetup,
    updatePageDecoration,
    updatePageNumbering,
    updatePaperSize,
    updateWatermark,
    updatePageRegion,
    togglePageRegionLink,
    updatePageRegionOptions,
    insertLayoutBreak,
    deleteSelectedColumnBreak,
    deleteSelectedSectionBreak,
    insertBlankPage,
    applyMarginPreset,
    openPageSetupDialog,
    applyPageSetupDraft,
    openLineNumberDialog,
    applyLineNumberDraft,
    applyColumnMenuPreset,
    applyColumnLayoutDraft,
    changeZoom,
    openNavigationSearch,
    closeNavigationSearch,
    selectFindMatch,
    replaceMatches,
    replaceCurrentMatchAndSelectNext,
    selectOutlinePosition,
    numberedOutlineTitle,
    insertTableOfContents,
    openReferencePanel,
    openPageRegionTarget,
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
    refreshCitations,
    addComment,
    replyToComment,
    toggleCommentResolved,
    selectCommentAnchor,
    trackChange,
    decideTrackedChange,
    selectTrackedChange,
    selectNextTrackedChange,
    openSortDialog,
    applySort,
    updateHeadingNumbering,
    wordFontSizePresets,
    notepadWordRibbonTabs,
    RibbonGroup,
    StatisticsRow,
    FontDialogSelect,
    ParagraphDialogMetricField,
    ParagraphFormatSelect,
    ParagraphFormatNumberInput,
    notepadPageRegionDisplayText,
    paragraphStyleQuickOptions,
    paragraphStyleMoreOptions,
    bulletListStyleOptions,
    numberingStyleOptions,
    resolveSectionPageRegionOptionsFromStates,
    sectionRegionDocument,
    pageRegionVariantForPaginationPage,
    pageSetupStyle,
    pageFrameStyle,
    pageRegionLayerStyle,
    watermarkStyle
  };
}

export type NotepadEditorController = ReturnType<typeof useNotepadEditorComposition>;
