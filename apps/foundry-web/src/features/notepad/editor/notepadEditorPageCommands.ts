import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  NOTEPAD_ROOT_SECTION_ID,
  isNotepadColumnLayout,
  isNotepadLineNumbering,
  isNotepadPageSetup,
  notepadPageRegionProperty,
  resolveNotepadLineNumbering,
  resolveNotepadPageDecoration,
  resolveNotepadPageNumbering,
  type NotepadColumnLayout,
  type NotepadDocumentNode,
  type NotepadLineNumbering,
  type NotepadPageDecoration,
  type NotepadPageNumbering,
  type NotepadPageRegion,
  type NotepadPageRegionOptions,
  type NotepadPageRegionVariant,
  type NotepadPageSetup,
  type NotepadPageSize,
  type NotepadWatermark
} from "#shared/notepad";
import {
  notepadBlankPageInsertionTransaction,
  type Editor
} from "#notepad-runtime/editor";
import {
  notepadDocumentFromYDoc,
  notepadSectionRegionYjsField
} from "#notepad-runtime/transformer";
import type { MessageKey } from "../../../i18n";
import type { NotepadDocumentPatch } from "../model/notepadModel";
import type { NotepadDocument } from "../model/notepadProjectResources";
import type { UseNotepadYjsSessionResult } from "../runtime/useNotepadYjsSession";
import {
  createSectionId,
  removeSectionOverrideProperty,
  resolveSectionRegionSource,
  sectionRegionDocument,
  type NotepadColumnLayoutDraft,
  type NotepadPageSetupDialogTab,
  updateSectionOverride
} from "./NotepadEditorSupport";
import type { NotepadPageRegionRibbonTarget } from "./notepadEditorContracts";

interface PageSetupDraft {
  pageSize: NotepadPageSize;
  orientation: NotepadPageSetup["orientation"];
  customWidth: string;
  customHeight: string;
  headerDistance: string;
  footerDistance: string;
  differentFirstPage: boolean;
  differentOddEven: boolean;
  top: string;
  right: string;
  bottom: string;
  left: string;
  gutter: string;
  mirror: boolean;
}

interface LineNumberDraft {
  mode: NotepadLineNumbering["mode"];
  startAt: string;
  countBy: string;
  distanceMm: string;
}

export interface NotepadEditorPageCommandContext {
  editor: Editor | null;
  readOnly: boolean;
  columnBreakSelected: boolean;
  sectionBreakSelected: boolean;
  collaboration: UseNotepadYjsSessionResult;
  currentSectionId: string;
  currentSectionHasPageSetup: boolean;
  sectionStates: ReturnType<typeof import("./NotepadEditorSupport").sectionOverrideStates>;
  pageSetup: NotepadPageSetup;
  pageRegionOptions: NotepadPageRegionOptions;
  pageNumbering: NotepadPageNumbering;
  columnLayout: NotepadColumnLayout;
  columnWidthPreset: NotepadColumnLayoutDraft["widthPreset"];
  columnWidthsPct: readonly number[];
  contentRef: MutableRefObject<NotepadDocument["content"]>;
  pageSetupRef: MutableRefObject<NotepadPageSetup>;
  updateRef: MutableRefObject<(patch: NotepadDocumentPatch) => void>;
  setPageSetupRevision: Dispatch<SetStateAction<number>>;
  pageSetupDraft: PageSetupDraft;
  setPageSetupDraft: Dispatch<SetStateAction<PageSetupDraft>>;
  setPageSetupDialogOpen: Dispatch<SetStateAction<boolean>>;
  setPageSetupDialogTab: Dispatch<SetStateAction<NotepadPageSetupDialogTab>>;
  setPageSetupError: Dispatch<SetStateAction<string | null>>;
  lineNumberDraft: LineNumberDraft;
  setLineNumberDraft: Dispatch<SetStateAction<LineNumberDraft>>;
  setLineNumberDialogOpen: Dispatch<SetStateAction<boolean>>;
  setLineNumberError: Dispatch<SetStateAction<string | null>>;
  columnLayoutDraft: NotepadColumnLayoutDraft;
  setColumnLayoutDraft: Dispatch<SetStateAction<NotepadColumnLayoutDraft>>;
  setColumnDialogOpen: Dispatch<SetStateAction<boolean>>;
  setColumnLayoutError: Dispatch<SetStateAction<string | null>>;
  setActivePageRegionTarget: Dispatch<SetStateAction<NotepadPageRegionRibbonTarget | null>>;
  setPageRegionFocusRequest: Dispatch<SetStateAction<number>>;
  setZoom: Dispatch<SetStateAction<number>>;
  translate: (key: MessageKey) => string;
}

export function createNotepadEditorPageCommands(context: NotepadEditorPageCommandContext) {
  const {
    editor,
    readOnly,
    columnBreakSelected,
    sectionBreakSelected,
    collaboration,
    currentSectionId,
    currentSectionHasPageSetup,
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
    translate
  } = context;

  function commitContent(content: NotepadDocument["content"]): void {
    contentRef.current = content;
    updateRef.current({ content });
  }

  function updatePageSetup(patch: Partial<NotepadPageSetup>): void {
    if (readOnly) return;
    const inheritedRestart = currentSectionId !== NOTEPAD_ROOT_SECTION_ID
      && !currentSectionHasPageSetup
      && patch.pageNumbering === undefined
      && resolveNotepadPageNumbering(pageSetupRef.current).restart;
    const next = {
      ...pageSetupRef.current,
      ...patch,
      ...(inheritedRestart ? {
        pageNumbering: { ...resolveNotepadPageNumbering(pageSetupRef.current), restart: false }
      } : {})
    };
    pageSetupRef.current = next;
    const content = currentSectionId === NOTEPAD_ROOT_SECTION_ID
      ? { ...contentRef.current, pageSetup: next }
      : {
          ...contentRef.current,
          sectionOverrides: updateSectionOverride(
            contentRef.current.sectionOverrides,
            currentSectionId,
            { pageSetup: next }
          )
        };
    if (collaboration.mode === "collaborative") {
      if (currentSectionId === NOTEPAD_ROOT_SECTION_ID) collaboration.setPageSetup(next);
      else collaboration.setSectionPageSetup(currentSectionId, next);
    }
    setPageSetupRevision((revision) => revision + 1);
    commitContent(content);
  }

  function updatePageLayout(
    nextPageSetup: NotepadPageSetup,
    nextPageRegionOptions: NotepadPageRegionOptions
  ): void {
    if (readOnly) return;
    const inheritedRestart = currentSectionId !== NOTEPAD_ROOT_SECTION_ID
      && !currentSectionHasPageSetup
      && resolveNotepadPageNumbering(nextPageSetup).restart;
    const governedPageSetup = inheritedRestart
      ? {
          ...nextPageSetup,
          pageNumbering: { ...resolveNotepadPageNumbering(nextPageSetup), restart: false }
        }
      : nextPageSetup;
    const content = currentSectionId === NOTEPAD_ROOT_SECTION_ID
      ? {
          ...contentRef.current,
          pageSetup: governedPageSetup,
          pageRegionOptions: nextPageRegionOptions
        }
      : {
          ...contentRef.current,
          sectionOverrides: updateSectionOverride(
            contentRef.current.sectionOverrides,
            currentSectionId,
            { pageSetup: governedPageSetup, pageRegionOptions: nextPageRegionOptions }
          )
        };
    pageSetupRef.current = governedPageSetup;
    if (collaboration.mode === "collaborative") {
      collaboration.setPageLayout(currentSectionId, governedPageSetup, nextPageRegionOptions);
    }
    setPageSetupRevision((revision) => revision + 1);
    commitContent(content);
  }

  function updatePageDecoration(patch: Partial<NotepadPageDecoration>): void {
    const candidate = { ...resolveNotepadPageDecoration(pageSetupRef.current), ...patch };
    const next: NotepadPageDecoration = candidate.borderStyle
      ? {
          backgroundColor: candidate.backgroundColor,
          borderStyle: candidate.borderStyle,
          borderColor: candidate.borderColor ?? "#5f6b7c",
          borderWidthPt: candidate.borderWidthPt ?? 1,
          borderOffsetMm: candidate.borderOffsetMm ?? 10
        }
      : { backgroundColor: candidate.backgroundColor };
    updatePageSetup({ pageDecoration: next });
  }

  function updatePageNumbering(patch: Partial<NotepadPageNumbering>): void {
    updatePageSetup({ pageNumbering: { ...pageNumbering, ...patch } });
  }

  function updatePaperSize(pageSize: NotepadPageSize): void {
    if (pageSize === "Custom") {
      updatePageSetup({
        pageSize,
        customWidthMm: pageSetup.customWidthMm ?? 210,
        customHeightMm: pageSetup.customHeightMm ?? 297
      });
    } else {
      updatePageSetup({ pageSize, customWidthMm: undefined, customHeightMm: undefined });
    }
  }

  function updateWatermark(patch: Partial<NotepadWatermark>): void {
    const current = pageSetup.watermark ?? {
      text: "机密 CONFIDENTIAL",
      layout: "diagonal" as const,
      color: "#5f6b7c" as const,
      fontSizePt: 48,
      opacity: 0.15
    };
    updatePageSetup({ watermark: { ...current, ...patch } });
  }

  function updatePageRegion(
    region: NotepadPageRegion,
    sourceSectionId: string,
    document: NotepadDocumentNode,
    variant: NotepadPageRegionVariant
  ): void {
    const property = notepadPageRegionProperty(region, variant);
    const content = sourceSectionId === NOTEPAD_ROOT_SECTION_ID
      ? { ...contentRef.current, [property]: document }
      : {
          ...contentRef.current,
          sectionOverrides: updateSectionOverride(
            contentRef.current.sectionOverrides,
            sourceSectionId,
            { [property]: document }
          )
        };
    commitContent(content);
  }

  function togglePageRegionLink(region: NotepadPageRegion, variant: NotepadPageRegionVariant): void {
    if (readOnly || currentSectionId === NOTEPAD_ROOT_SECTION_ID) return;
    const state = sectionStates.find((candidate) => candidate.sectionId === currentSectionId);
    const property = notepadPageRegionProperty(region, variant);
    const currentlyLinked = !state?.[property];
    let content = contentRef.current;
    if (currentlyLinked) {
      const sourceSectionId = resolveSectionRegionSource(
        content.document,
        sectionStates,
        currentSectionId,
        region,
        variant
      );
      const fallback = sectionRegionDocument(content, currentSectionId, region, variant);
      const independentDocument = collaboration.mode === "collaborative"
        ? notepadDocumentFromYDoc(
            collaboration.binding.document,
            notepadSectionRegionYjsField(sourceSectionId, region, variant)
          )
        : fallback;
      content = {
        ...content,
        sectionOverrides: updateSectionOverride(
          content.sectionOverrides,
          currentSectionId,
          { [property]: independentDocument }
        )
      };
      if (collaboration.mode === "collaborative") {
        collaboration.setSectionRegion(currentSectionId, region, independentDocument, variant);
      }
    } else {
      content = {
        ...content,
        sectionOverrides: removeSectionOverrideProperty(
          content.sectionOverrides,
          currentSectionId,
          property
        )
      };
      if (collaboration.mode === "collaborative") {
        collaboration.setSectionRegion(currentSectionId, region, null, variant);
      }
    }
    commitContent(content);
  }

  function updatePageRegionOptions(patch: Partial<NotepadPageRegionOptions>): void {
    if (readOnly) return;
    const next = { ...pageRegionOptions, ...patch };
    const content = currentSectionId === NOTEPAD_ROOT_SECTION_ID
      ? { ...contentRef.current, pageRegionOptions: next }
      : {
          ...contentRef.current,
          sectionOverrides: updateSectionOverride(
            contentRef.current.sectionOverrides,
            currentSectionId,
            { pageRegionOptions: next }
          )
        };
    if (collaboration.mode === "collaborative") {
      if (currentSectionId === NOTEPAD_ROOT_SECTION_ID) collaboration.setPageRegionOptions(next);
      else collaboration.setSectionPageRegionOptions(currentSectionId, next);
    }
    commitContent(content);
  }

  function insertSectionBreak(breakType: "nextPage" | "continuous" | "oddPage" | "evenPage"): void {
    if (!editor?.isEditable) return;
    editor.chain().focus().insertContent({
      type: "sectionBreak",
      attrs: { breakType, sectionId: createSectionId() }
    }).run();
  }

  function insertColumnBreak(): void {
    if (editor?.isEditable) editor.chain().focus().insertContent({ type: "columnBreak" }).run();
  }

  function insertLayoutBreak(
    kind: "page" | "column" | "nextPage" | "continuous" | "oddPage" | "evenPage"
  ): void {
    if (kind === "page") {
      if (editor?.isEditable) editor.chain().focus().insertContent({ type: "pageBreak" }).run();
    } else if (kind === "column") {
      insertColumnBreak();
    } else {
      insertSectionBreak(kind);
    }
  }

  function deleteSelectedColumnBreak(): void {
    if (editor?.isEditable && columnBreakSelected) editor.chain().focus().deleteSelection().run();
  }

  function deleteSelectedSectionBreak(): void {
    if (!editor?.isEditable || !sectionBreakSelected) return;
    const selectedSectionId = typeof editor.state.selection.$from.nodeAfter?.attrs.sectionId === "string"
      ? String(editor.state.selection.$from.nodeAfter.attrs.sectionId)
      : null;
    if (selectedSectionId && collaboration.mode === "collaborative") {
      collaboration.clearSectionOverrides(selectedSectionId);
    }
    if (selectedSectionId) {
      contentRef.current = {
        ...contentRef.current,
        sectionOverrides: contentRef.current.sectionOverrides
          .filter((override) => override.sectionId !== selectedSectionId)
      };
    }
    editor.chain().focus().deleteSelection().run();
  }

  function insertBlankPage(): void {
    if (!editor?.isEditable) return;
    const transaction = notepadBlankPageInsertionTransaction(editor.state);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    editor.commands.focus();
  }

  function applyMarginPreset(value: "normal" | "narrow" | "wide"): void {
    const margin = value === "narrow" ? 12.7 : value === "wide" ? 25.4 : 20;
    updatePageSetup({
      marginTopMm: margin,
      marginRightMm: margin,
      marginBottomMm: margin,
      marginLeftMm: margin
    });
  }

  function openPageSetupDialog(tab: NotepadPageSetupDialogTab = "margins"): void {
    setPageSetupDraft({
      pageSize: pageSetup.pageSize,
      orientation: pageSetup.orientation,
      customWidth: String(pageSetup.customWidthMm ?? 210),
      customHeight: String(pageSetup.customHeightMm ?? 297),
      headerDistance: String(pageSetup.headerDistanceMm ?? 12.7),
      footerDistance: String(pageSetup.footerDistanceMm ?? 12.7),
      differentFirstPage: pageRegionOptions.differentFirstPage,
      differentOddEven: pageRegionOptions.differentOddEven,
      top: String(pageSetup.marginTopMm),
      right: String(pageSetup.marginRightMm),
      bottom: String(pageSetup.marginBottomMm),
      left: String(pageSetup.marginLeftMm),
      gutter: String(pageSetup.gutterMm ?? 0),
      mirror: pageSetup.mirrorMargins === true
    });
    setPageSetupDialogTab(tab);
    setPageSetupError(null);
    setPageSetupDialogOpen(true);
  }

  function applyPageSetupDraft(): void {
    const top = Number(pageSetupDraft.top);
    const right = Number(pageSetupDraft.right);
    const bottom = Number(pageSetupDraft.bottom);
    const left = Number(pageSetupDraft.left);
    const gutter = Number(pageSetupDraft.gutter);
    const margins = [top, right, bottom, left];
    const boundedMargins = margins.every((value) => Number.isFinite(value)
      && value >= 0 && value <= 500
      && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9);
    const boundedGutter = Number.isFinite(gutter) && gutter >= 0 && gutter <= 30
      && Math.abs(gutter * 2 - Math.round(gutter * 2)) < 1e-9;
    if (!boundedMargins || !boundedGutter) {
      setPageSetupError(translate("notepad.pageSetup.customMargins.invalid"));
      return;
    }
    const customWidth = Number(pageSetupDraft.customWidth);
    const customHeight = Number(pageSetupDraft.customHeight);
    const headerDistance = Number(pageSetupDraft.headerDistance);
    const footerDistance = Number(pageSetupDraft.footerDistance);
    const boundedCustomPaper = pageSetupDraft.pageSize !== "Custom" || (
      [customWidth, customHeight].every((value) => Number.isFinite(value)
        && value >= 100 && value <= 1000
        && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9)
    );
    if (!boundedCustomPaper) {
      setPageSetupDialogTab("paper");
      setPageSetupError(translate("notepad.pageSetup.paper.customInvalid"));
      return;
    }
    const boundedPageRegionDistances = [headerDistance, footerDistance].every((value) => (
      Number.isFinite(value) && value >= 0 && value <= 50
      && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9
    ));
    if (!boundedPageRegionDistances) {
      setPageSetupDialogTab("layout");
      setPageSetupError(translate("notepad.pageSetup.layout.distanceInvalid"));
      return;
    }
    const candidate: NotepadPageSetup = {
      ...pageSetupRef.current,
      pageSize: pageSetupDraft.pageSize,
      orientation: pageSetupDraft.orientation,
      marginTopMm: top,
      marginRightMm: right,
      marginBottomMm: bottom,
      marginLeftMm: left,
      gutterMm: gutter,
      mirrorMargins: pageSetupDraft.mirror,
      customWidthMm: pageSetupDraft.pageSize === "Custom" ? customWidth : undefined,
      customHeightMm: pageSetupDraft.pageSize === "Custom" ? customHeight : undefined,
      headerDistanceMm: headerDistance,
      footerDistanceMm: footerDistance
    };
    if (!isNotepadPageSetup(candidate)) {
      setPageSetupDialogTab("margins");
      setPageSetupError(translate("notepad.pageSetup.customMargins.printableArea"));
      return;
    }
    updatePageLayout(candidate, {
      differentFirstPage: pageSetupDraft.differentFirstPage,
      differentOddEven: pageSetupDraft.differentOddEven
    });
    setPageSetupError(null);
    setPageSetupDialogOpen(false);
  }

  function openLineNumberDialog(): void {
    const current = resolveNotepadLineNumbering(pageSetupRef.current);
    setLineNumberDraft({
      mode: current.mode,
      startAt: String(current.startAt),
      countBy: String(current.countBy),
      distanceMm: String(current.distanceMm)
    });
    setLineNumberError(null);
    setLineNumberDialogOpen(true);
  }

  function applyLineNumberDraft(): void {
    const candidate: NotepadLineNumbering = {
      mode: lineNumberDraft.mode,
      startAt: Number(lineNumberDraft.startAt),
      countBy: Number(lineNumberDraft.countBy),
      distanceMm: Number(lineNumberDraft.distanceMm)
    };
    if (!isNotepadLineNumbering(candidate)) {
      setLineNumberError(translate("notepad.lineNumbers.invalid"));
      return;
    }
    updatePageSetup({ lineNumbering: candidate });
    setLineNumberError(null);
    setLineNumberDialogOpen(false);
  }

  function columnWidthsForPreset(
    count: 1 | 2 | 3,
    preset: NotepadColumnLayoutDraft["widthPreset"],
    customWidths: readonly string[] = []
  ): number[] | undefined {
    if (count === 1 || preset === "equal") return undefined;
    if (preset === "custom") return customWidths.slice(0, count).map(Number);
    if (count === 2) return preset === "leftNarrow" ? [35, 65] : [65, 35];
    return preset === "leftNarrow" ? [20, 40, 40] : [40, 40, 20];
  }

  function applyColumnMenuPreset(value: string): void {
    if (value === "more") {
      setColumnLayoutDraft({
        count: columnLayout.count,
        gapMm: String(columnLayout.gapMm),
        separator: columnLayout.separator,
        widthPreset: columnWidthPreset,
        widthsPct: [
          String(columnWidthsPct[0] ?? ""),
          String(columnWidthsPct[1] ?? ""),
          String(columnWidthsPct[2] ?? "")
        ]
      });
      setColumnLayoutError(null);
      setColumnDialogOpen(true);
      return;
    }
    const count = value === "one" ? 1 : value === "three" ? 3 : 2;
    const widthPreset = value === "left" ? "leftNarrow" : value === "right" ? "rightNarrow" : "equal";
    updatePageSetup({
      columnLayout: {
        count,
        gapMm: columnLayout.gapMm,
        separator: count === 1 ? false : columnLayout.separator,
        widthsPct: columnWidthsForPreset(count, widthPreset)
      }
    });
  }

  function applyColumnLayoutDraft(): void {
    const candidate: NotepadColumnLayout = {
      count: columnLayoutDraft.count,
      gapMm: Number(columnLayoutDraft.gapMm),
      separator: columnLayoutDraft.count === 1 ? false : columnLayoutDraft.separator,
      widthsPct: columnWidthsForPreset(
        columnLayoutDraft.count,
        columnLayoutDraft.widthPreset,
        columnLayoutDraft.widthsPct
      )
    };
    if (!isNotepadColumnLayout(candidate)) {
      setColumnLayoutError(translate("notepad.columns.invalid"));
      return;
    }
    updatePageSetup({ columnLayout: candidate });
    setColumnLayoutError(null);
    setColumnDialogOpen(false);
  }

  function changeZoom(delta: number): void {
    setZoom((current) => Math.max(50, Math.min(160, current + delta)));
  }

  function openPageRegionTarget(
    region: NotepadPageRegion,
    focusMode: "editor" | "pageNumber" = "editor"
  ): void {
    setActivePageRegionTarget({ region, focusMode });
    setPageRegionFocusRequest((request) => request + 1);
  }

  return {
    updatePageSetup,
    updatePageDecoration,
    updatePageNumbering,
    updatePaperSize,
    updateWatermark,
    updatePageRegion,
    togglePageRegionLink,
    updatePageRegionOptions,
    insertSectionBreak,
    insertColumnBreak,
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
  };
}
