import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  isSafeNotepadLink,
  type NotepadBaselinePosition,
  type NotepadBulletListStyle,
  type NotepadCharacterCase,
  type NotepadCjkLineBreakRule,
  type NotepadCjkPunctuationSpacingMode,
  type NotepadCjkTextAutospaceMode,
  type NotepadDropCapMode,
  type NotepadFontFamily,
  type NotepadFontKerningMode,
  type NotepadFontLigatureMode,
  type NotepadHyphenationMode,
  type NotepadLineBreakMode,
  type NotepadNumberingStyle,
  type NotepadNumericFigureMode,
  type NotepadNumericFractionMode,
  type NotepadNumericSpacingMode,
  type NotepadParagraphDecorationAttributes,
  type NotepadParagraphFormatAttributes,
  type NotepadParagraphStyle,
  type NotepadStrikeAttributes,
  type NotepadStrikeStyle,
  type NotepadTabStop,
  type NotepadTabStopAlignment,
  type NotepadTabStopLeader,
  type NotepadTextStyleAttributes,
  type NotepadTextEmphasisPosition,
  type NotepadTextEmphasisStyle,
  type NotepadTextLanguage,
  type NotepadTextWrapStyle,
  type NotepadUnderlineAttributes,
  type NotepadUnderlineStyle
} from "#shared/notepad";
import {
  notepadParagraphLayoutTransaction,
  notepadSelectionUniformParagraphAttribute,
  type Editor,
  type NotepadChangeCaseMode
} from "#notepad-runtime/editor";
import type { MessageKey } from "../../../i18n";
import type { NotepadEditorSnapshot } from "./notepadEditorSnapshot";
import type { NotepadEditorDialogState } from "./useNotepadEditorDialogState";
import type { NotepadEditorEditingDraftState } from "./useNotepadEditorEditingDraftState";
import {
  metricDraft,
  parseGovernedMetric,
  type NotepadFontDialogDraft,
  type NotepadFontDialogField,
  type NotepadParagraphDecorationDialogDraft,
  type NotepadParagraphDecorationDialogField,
  type NotepadParagraphDecorationDialogTab,
  type NotepadParagraphDialogDraft,
  type NotepadParagraphDialogField,
  type NotepadParagraphBorderQuickStyle
} from "./NotepadEditorSupport";

export interface NotepadEditorFormattingCommandContext {
  editor: Editor | null;
  editorState: NotepadEditorSnapshot;
  dialogState: NotepadEditorDialogState;
  editingDraftState: NotepadEditorEditingDraftState;
  textFormatSelectionRef: MutableRefObject<{ from: number; to: number } | null>;
  fontSizeDraft: string;
  setFontSizeDraft: Dispatch<SetStateAction<string>>;
  setQuickFontColor: Dispatch<SetStateAction<string | null>>;
  setQuickHighlightColor: Dispatch<SetStateAction<string | null>>;
  quickUnderlineStyle: NotepadUnderlineStyle;
  setQuickUnderlineStyle: Dispatch<SetStateAction<NotepadUnderlineStyle>>;
  quickParagraphShadingColor: string;
  setQuickParagraphShadingColor: Dispatch<SetStateAction<string>>;
  quickParagraphBorder: NotepadParagraphBorderQuickStyle;
  setQuickParagraphBorder: Dispatch<SetStateAction<NotepadParagraphBorderQuickStyle>>;
  tabStopAlignment: NotepadTabStopAlignment;
  setTabStopAlignment: Dispatch<SetStateAction<NotepadTabStopAlignment>>;
  tabStopLeader: NotepadTabStopLeader;
  setTabStopLeader: Dispatch<SetStateAction<NotepadTabStopLeader>>;
  setRibbonTab: (tab: "home") => void;
  translate: (key: MessageKey) => string;
}

export function createNotepadEditorFormattingCommands(
  context: NotepadEditorFormattingCommandContext
) {
  const {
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
    translate
  } = context;
  const {
    setAdvancedFontOpen,
    setFontDialogTab,
    fontDialogDraft,
    setFontDialogDraft,
    fontDialogDirtyFields,
    setFontDialogDirtyFields,
    setFontDialogError,
    setParagraphDecorationDialogOpen,
    setParagraphDecorationDialogTab,
    paragraphDecorationDialogDraft,
    setParagraphDecorationDialogDraft,
    paragraphDecorationDialogDirtyFields,
    setParagraphDecorationDialogDirtyFields,
    setParagraphDialogOpen,
    setParagraphDialogTab,
    paragraphDialogDraft,
    setParagraphDialogDraft,
    paragraphDialogDirtyFields,
    setParagraphDialogDirtyFields,
    setParagraphDialogError,
    setTabStopDialogOpen,
    tabStopDialogDraft,
    setTabStopDialogDraft,
    setTabStopDialogError
  } = dialogState;
  const {
    setLinkDialogOpen,
    linkText,
    setLinkText,
    linkUrl,
    setLinkUrl,
    linkTitle,
    setLinkTitle,
    linkTargetBlank,
    setLinkTargetBlank,
    setLinkError,
    rubyAnnotation,
    setRubyAnnotation
  } = editingDraftState;
  const i18n = { t: translate };

  function openAdvancedFontDialog(currentEditor: Editor): void {
    if (!currentEditor.isEditable) return;
    textFormatSelectionRef.current = {
      from: currentEditor.state.selection.from,
      to: currentEditor.state.selection.to
    };
    setFontDialogDraft({
      fontFamily: editorState.fontFamily,
      fontSizePt: metricDraft(editorState.fontSizePt),
      color: editorState.textColor,
      language: editorState.language,
      bold: editorState.bold,
      italic: editorState.italic,
      underlineStyle: editorState.underlineStyleMixed
        ? null
        : editorState.underline === true ? editorState.underlineStyle ?? "single" : null,
      underlineColor: editorState.underlineColor,
      strikeStyle: editorState.strikeStyleMixed
        ? null
        : editorState.strike === true ? editorState.strikeStyle ?? "single" : null,
      strikeColor: editorState.strikeColor,
      baselinePosition: editorState.baselinePosition,
      characterCase: editorState.characterCase,
      emphasisStyle: editorState.emphasisStyle,
      emphasisPosition: editorState.emphasisPosition,
      letterSpacingPt: editorState.letterSpacingPt,
      horizontalScalePercent: editorState.horizontalScalePercent,
      fontKerning: editorState.fontKerning,
      fontLigatures: editorState.fontLigatures,
      numericSpacing: editorState.numericSpacing,
      numericFigure: editorState.numericFigure,
      numericFraction: editorState.numericFraction,
      slashedZero: editorState.mixedTextStyleAttributes.includes("slashedZero") ? null : editorState.slashedZero
    });
    setFontDialogDirtyFields([]);
    setFontDialogError(null);
    setFontDialogTab("font");
    setRibbonTab("home");
    setAdvancedFontOpen(true);
  }

  function closeAdvancedFontDialog(): void {
    setAdvancedFontOpen(false);
    setFontDialogDirtyFields([]);
    setFontDialogError(null);
    textFormatSelectionRef.current = null;
  }

  function updateFontDialogDraft<K extends keyof NotepadFontDialogDraft>(
    field: K,
    value: NotepadFontDialogDraft[K]
  ): void {
    setFontDialogDraft((draft) => ({ ...draft, [field]: value }));
    setFontDialogDirtyFields((fields) => fields.includes(field) ? fields : [...fields, field]);
    setFontDialogError(null);
  }

  function applyFontDialog(): void {
    if (!editor?.isEditable) return;
    const fontSize = parseGovernedMetric(fontDialogDraft.fontSizePt, 6, 96, 0.5, true);
    if (!fontSize.valid) {
      setFontDialogError(i18n.t("notepad.fontDialog.invalidSize"));
      return;
    }
    if (!fontDialogDirtyFields.length) {
      closeAdvancedFontDialog();
      return;
    }
    const dirty = new Set<NotepadFontDialogField>(fontDialogDirtyFields);
    const textStylePatch: NotepadTextStyleAttributes = {};
    if (dirty.has("fontFamily")) textStylePatch.fontFamily = fontDialogDraft.fontFamily;
    if (dirty.has("fontSizePt")) textStylePatch.fontSizePt = fontSize.value;
    if (dirty.has("color")) textStylePatch.color = fontDialogDraft.color;
    if (dirty.has("language")) textStylePatch.language = fontDialogDraft.language;
    if (dirty.has("baselinePosition")) textStylePatch.baselinePosition = fontDialogDraft.baselinePosition;
    if (dirty.has("characterCase")) textStylePatch.characterCase = fontDialogDraft.characterCase;
    if (dirty.has("emphasisStyle")) textStylePatch.emphasisStyle = fontDialogDraft.emphasisStyle;
    if (dirty.has("emphasisPosition")) textStylePatch.emphasisPosition = fontDialogDraft.emphasisPosition;
    if (dirty.has("letterSpacingPt")) textStylePatch.letterSpacingPt = fontDialogDraft.letterSpacingPt;
    if (dirty.has("horizontalScalePercent")) textStylePatch.horizontalScalePercent = fontDialogDraft.horizontalScalePercent;
    if (dirty.has("fontKerning")) textStylePatch.fontKerning = fontDialogDraft.fontKerning;
    if (dirty.has("fontLigatures")) textStylePatch.fontLigatures = fontDialogDraft.fontLigatures;
    if (dirty.has("numericSpacing")) textStylePatch.numericSpacing = fontDialogDraft.numericSpacing;
    if (dirty.has("numericFigure")) textStylePatch.numericFigure = fontDialogDraft.numericFigure;
    if (dirty.has("numericFraction")) textStylePatch.numericFraction = fontDialogDraft.numericFraction;
    if (dirty.has("slashedZero")) textStylePatch.slashedZero = fontDialogDraft.slashedZero === true ? true : null;

    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    if (Object.keys(textStylePatch).length) chain.setNotepadTextStyle(textStylePatch);
    if (dirty.has("bold")) {
      if (fontDialogDraft.bold) chain.setMark("bold");
      else chain.unsetMark("bold");
    }
    if (dirty.has("italic")) {
      if (fontDialogDraft.italic) chain.setMark("italic");
      else chain.unsetMark("italic");
    }
    const underlinePatch: NotepadUnderlineAttributes = {};
    if (dirty.has("underlineStyle")) underlinePatch.underlineStyle = fontDialogDraft.underlineStyle;
    if (dirty.has("underlineColor")) underlinePatch.underlineColor = fontDialogDraft.underlineColor;
    if (Object.keys(underlinePatch).length) chain.setNotepadUnderline(underlinePatch);
    const strikePatch: NotepadStrikeAttributes = {};
    if (dirty.has("strikeStyle")) strikePatch.strikeStyle = fontDialogDraft.strikeStyle;
    if (dirty.has("strikeColor")) strikePatch.strikeColor = fontDialogDraft.strikeColor;
    if (Object.keys(strikePatch).length) chain.setNotepadStrike(strikePatch);
    chain.run();
    closeAdvancedFontDialog();
  }

  function openParagraphDecorationDialog(tab: NotepadParagraphDecorationDialogTab): void {
    if (!editor?.isEditable || !editorState.paragraphStyleAvailable) return;
    textFormatSelectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to
    };
    setParagraphDecorationDialogDraft({
      paragraphBackgroundColor: editorState.paragraphBackgroundColor,
      paragraphBorderStyle: editorState.paragraphBorderStyle,
      paragraphBorderColor: editorState.paragraphBorderColor,
      paragraphBorderWidthPt: editorState.paragraphBorderWidthPt,
      paragraphPaddingPt: editorState.paragraphPaddingPt
    });
    setParagraphDecorationDialogDirtyFields([]);
    setParagraphDecorationDialogTab(tab);
    setRibbonTab("home");
    setParagraphDecorationDialogOpen(true);
  }

  function closeParagraphDecorationDialog(): void {
    setParagraphDecorationDialogOpen(false);
    setParagraphDecorationDialogDirtyFields([]);
    textFormatSelectionRef.current = null;
  }

  function updateParagraphDecorationDialogDraft<K extends NotepadParagraphDecorationDialogField>(
    field: K,
    value: NotepadParagraphDecorationDialogDraft[K]
  ): void {
    setParagraphDecorationDialogDraft((draft) => ({ ...draft, [field]: value }));
    setParagraphDecorationDialogDirtyFields((fields) => fields.includes(field) ? fields : [...fields, field]);
  }

  function selectParagraphBorderSetting(setting: "none" | "box"): void {
    if (setting === "none") {
      setParagraphDecorationDialogDraft((draft) => ({
        ...draft,
        paragraphBorderStyle: null,
        paragraphBorderColor: null,
        paragraphBorderWidthPt: null,
        paragraphPaddingPt: null
      }));
    } else {
      setParagraphDecorationDialogDraft((draft) => ({
        ...draft,
        paragraphBorderStyle: draft.paragraphBorderStyle ?? "solid",
        paragraphBorderColor: draft.paragraphBorderColor ?? "#293542",
        paragraphBorderWidthPt: draft.paragraphBorderWidthPt ?? 1,
        paragraphPaddingPt: draft.paragraphPaddingPt ?? 4
      }));
    }
    setParagraphDecorationDialogDirtyFields((fields) => [
      ...new Set<NotepadParagraphDecorationDialogField>([
        ...fields,
        "paragraphBorderStyle",
        "paragraphBorderColor",
        "paragraphBorderWidthPt",
        "paragraphPaddingPt"
      ])
    ]);
  }

  function applyParagraphDecorationDialog(): void {
    if (!editor?.isEditable) return;
    if (!paragraphDecorationDialogDirtyFields.length) {
      closeParagraphDecorationDialog();
      return;
    }
    const dirty = new Set<NotepadParagraphDecorationDialogField>(paragraphDecorationDialogDirtyFields);
    const patch: NotepadParagraphDecorationAttributes = {};
    if (dirty.has("paragraphBackgroundColor")) patch.paragraphBackgroundColor = paragraphDecorationDialogDraft.paragraphBackgroundColor;
    if (dirty.has("paragraphBorderStyle")) patch.paragraphBorderStyle = paragraphDecorationDialogDraft.paragraphBorderStyle;
    if (dirty.has("paragraphBorderColor")) patch.paragraphBorderColor = paragraphDecorationDialogDraft.paragraphBorderColor;
    if (dirty.has("paragraphBorderWidthPt")) patch.paragraphBorderWidthPt = paragraphDecorationDialogDraft.paragraphBorderWidthPt;
    if (dirty.has("paragraphPaddingPt")) patch.paragraphPaddingPt = paragraphDecorationDialogDraft.paragraphPaddingPt;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadParagraphDecoration(patch).run();
    if (dirty.has("paragraphBackgroundColor") && paragraphDecorationDialogDraft.paragraphBackgroundColor) {
      setQuickParagraphShadingColor(paragraphDecorationDialogDraft.paragraphBackgroundColor);
    }
    if (["paragraphBorderStyle", "paragraphBorderColor", "paragraphBorderWidthPt", "paragraphPaddingPt"].some((field) => dirty.has(field as NotepadParagraphDecorationDialogField))
      && paragraphDecorationDialogDraft.paragraphBorderStyle
      && paragraphDecorationDialogDraft.paragraphBorderStyle !== "none") {
      setQuickParagraphBorder({
        paragraphBorderStyle: paragraphDecorationDialogDraft.paragraphBorderStyle,
        paragraphBorderColor: paragraphDecorationDialogDraft.paragraphBorderColor ?? "#293542",
        paragraphBorderWidthPt: paragraphDecorationDialogDraft.paragraphBorderWidthPt ?? 1,
        paragraphPaddingPt: paragraphDecorationDialogDraft.paragraphPaddingPt ?? 4
      });
    }
    closeParagraphDecorationDialog();
  }

  function updateTextStyle(patch: {
    fontFamily?: NotepadFontFamily | null;
    fontSizePt?: number | null;
    color?: string | null;
    letterSpacingPt?: number | null;
    horizontalScalePercent?: number | null;
    baselinePosition?: NotepadBaselinePosition | null;
    characterCase?: NotepadCharacterCase | null;
    language?: NotepadTextLanguage | null;
    emphasisStyle?: NotepadTextEmphasisStyle | null;
    emphasisPosition?: NotepadTextEmphasisPosition | null;
    fontKerning?: NotepadFontKerningMode | null;
    fontLigatures?: NotepadFontLigatureMode | null;
    numericSpacing?: NotepadNumericSpacingMode | null;
    numericFigure?: NotepadNumericFigureMode | null;
    numericFraction?: NotepadNumericFractionMode | null;
    slashedZero?: true | null;
  }): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadTextStyle(patch).run();
    textFormatSelectionRef.current = null;
  }

  function updateTextHighlight(color: string | null): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    if (color) chain.setHighlight({ color });
    else chain.unsetHighlight();
    chain.run();
    textFormatSelectionRef.current = null;
  }

  function chooseFontColor(color: string | null): void {
    setQuickFontColor(color);
    updateTextStyle({ color });
  }

  function chooseHighlightColor(color: string | null): void {
    setQuickHighlightColor(color);
    updateTextHighlight(color);
  }

  function changeTextCase(mode: NotepadChangeCaseMode): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.changeNotepadCase(mode).run();
    textFormatSelectionRef.current = null;
  }

  function stepFontSize(direction: -1 | 1): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.stepNotepadFontSize(direction).run();
    textFormatSelectionRef.current = null;
  }

  function commitFontSizeDraft(draft = fontSizeDraft): void {
    const value = draft.trim();
    if (!value) {
      updateTextStyle({ fontSizePt: null });
      return;
    }
    const fontSizePt = Number(value);
    if (!Number.isFinite(fontSizePt) || fontSizePt < 6 || fontSizePt > 96 || fontSizePt * 2 % 1 !== 0) {
      setFontSizeDraft(editorState.fontSizePt === null ? "" : String(editorState.fontSizePt));
      return;
    }
    updateTextStyle({ fontSizePt });
  }

  function applyFontSizePreset(fontSizePt: number): void {
    setFontSizeDraft(String(fontSizePt));
    updateTextStyle({ fontSizePt });
  }

  function updateParagraphFormat(patch: NotepadParagraphFormatAttributes): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadParagraphFormat(patch).run();
    textFormatSelectionRef.current = null;
  }

  function applyQuickParagraphSpacing(value: string): void {
    if (value === "options") {
      openParagraphDialog();
      return;
    }
    if (value === "addSpaceBefore") {
      updateParagraphFormat({ spaceBeforePt: 12 });
      return;
    }
    if (value === "removeSpaceBefore") {
      updateParagraphFormat({ spaceBeforePt: 0 });
      return;
    }
    if (value === "addSpaceAfter") {
      updateParagraphFormat({ spaceAfterPt: 8 });
      return;
    }
    if (value === "removeSpaceAfter") {
      updateParagraphFormat({ spaceAfterPt: 0 });
      return;
    }
    const lineSpacing = Number(value);
    if (![1, 1.15, 1.5, 2, 2.5, 3].includes(lineSpacing)) return;
    updateParagraphFormat({
      lineSpacingMode: null,
      exactLineSpacingPt: null,
      lineSpacing
    });
  }

  function openParagraphDialog(): void {
    if (!editor?.isEditable || !editorState.paragraphFormatAvailable) return;
    rememberTextFormatSelection();
    const paragraphAttribute = (name: string) => notepadSelectionUniformParagraphAttribute(editor.state, name);
    const textAlign = paragraphAttribute("textAlign");
    const firstLineIndent = paragraphAttribute("firstLineIndentMm");
    const lineSpacingMode = paragraphAttribute("lineSpacingMode");
    const lineSpacing = paragraphAttribute("lineSpacing");
    const exactLineSpacingPt = paragraphAttribute("exactLineSpacingPt");
    const tabStops = paragraphAttribute("tabStops");
    const metricAttributeDraft = (name: string): string => {
      const value = paragraphAttribute(name);
      return typeof value === "number" ? String(value) : "";
    };
    const booleanAttribute = (name: string): boolean | null => {
      const value = paragraphAttribute(name);
      return typeof value === "boolean" ? value : null;
    };
    setParagraphDialogDraft({
      alignment: textAlign === undefined
        ? ""
        : textAlign === "center" || textAlign === "right" || textAlign === "justify"
          ? textAlign
          : "left",
      leftIndentMm: metricAttributeDraft("leftIndentMm"),
      rightIndentMm: metricAttributeDraft("rightIndentMm"),
      specialIndent: firstLineIndent === undefined
        ? ""
        : typeof firstLineIndent !== "number"
          ? "none"
          : firstLineIndent < 0 ? "hanging" : "firstLine",
      specialIndentMm: typeof firstLineIndent === "number" ? String(Math.abs(firstLineIndent)) : "",
      spaceBeforePt: metricAttributeDraft("spaceBeforePt"),
      spaceAfterPt: metricAttributeDraft("spaceAfterPt"),
      lineSpacingMode: lineSpacingMode === undefined ? "" : lineSpacingMode === "exact" ? "exact" : "multiple",
      lineSpacingValue: lineSpacingMode === undefined
        ? ""
        : String(lineSpacingMode === "exact"
          ? typeof exactLineSpacingPt === "number" ? exactLineSpacingPt : 18
          : typeof lineSpacing === "number" ? lineSpacing : 1.15),
      compactSpacing: booleanAttribute("compactSpacing"),
      tabIntervalMm: metricAttributeDraft("tabIntervalMm"),
      tabStops: Array.isArray(tabStops) ? [...tabStops] as readonly NotepadTabStop[] : [],
      keepLinesTogether: booleanAttribute("keepLinesTogether"),
      keepWithNext: booleanAttribute("keepWithNext"),
      widowOrphanControl: booleanAttribute("widowOrphanControl"),
      pageBreakBefore: booleanAttribute("pageBreakBefore")
    });
    setParagraphDialogDirtyFields([]);
    setParagraphDialogTab("indentsSpacing");
    setParagraphDialogError(null);
    setParagraphDialogOpen(true);
  }

  function closeParagraphDialog(): void {
    setTabStopDialogOpen(false);
    setParagraphDialogOpen(false);
    setParagraphDialogDirtyFields([]);
    setParagraphDialogDirtyFields([]);
    setParagraphDialogError(null);
    setTabStopDialogError(null);
    textFormatSelectionRef.current = null;
  }

  function updateParagraphDialogDraft<K extends NotepadParagraphDialogField>(
    field: K,
    value: NotepadParagraphDialogDraft[K]
  ): void {
    setParagraphDialogDraft((draft) => ({ ...draft, [field]: value }));
    setParagraphDialogDirtyFields((fields) => fields.includes(field) ? fields : [...fields, field]);
    setParagraphDialogError(null);
  }

  function markParagraphDialogFieldsDirty(fieldsToMark: readonly NotepadParagraphDialogField[]): void {
    setParagraphDialogDirtyFields((fields) => [
      ...new Set<NotepadParagraphDialogField>([...fields, ...fieldsToMark])
    ]);
    setParagraphDialogError(null);
  }

  function applyParagraphDialog(
    draftOverride?: NotepadParagraphDialogDraft,
    dirtyFieldsOverride?: readonly NotepadParagraphDialogField[]
  ): void {
    if (!editor?.isEditable) return;
    const draft = draftOverride ?? paragraphDialogDraft;
    const dirty = new Set<NotepadParagraphDialogField>(dirtyFieldsOverride ?? paragraphDialogDirtyFields);
    if (!dirty.size) {
      closeParagraphDialog();
      return;
    }
    const patch: NotepadParagraphFormatAttributes = {};
    let invalid = false;
    const addMetric = (
      field: "leftIndentMm" | "rightIndentMm" | "spaceBeforePt" | "spaceAfterPt" | "tabIntervalMm",
      minimum: number,
      maximum: number,
      step: number
    ) => {
      if (!dirty.has(field)) return;
      const parsed = parseGovernedMetric(draft[field], minimum, maximum, step, true);
      if (!parsed.valid) invalid = true;
      else patch[field] = parsed.value;
    };
    addMetric("leftIndentMm", 0, 100, 0.1);
    addMetric("rightIndentMm", 0, 100, 0.1);
    addMetric("spaceBeforePt", 0, 144, 0.5);
    addMetric("spaceAfterPt", 0, 144, 0.5);
    addMetric("tabIntervalMm", 5, 40, 0.5);

    if (dirty.has("specialIndent") || dirty.has("specialIndentMm")) {
      if (!draft.specialIndent) invalid = true;
      else if (draft.specialIndent === "none") patch.firstLineIndentMm = null;
      else {
        const specialIndent = parseGovernedMetric(
          draft.specialIndentMm,
          0,
          draft.specialIndent === "hanging" ? 50 : 100,
          0.1,
          false
        );
        if (!specialIndent.valid || specialIndent.value === null) invalid = true;
        else patch.firstLineIndentMm = draft.specialIndent === "hanging" ? -specialIndent.value : specialIndent.value;
      }
    }

    if (dirty.has("lineSpacingMode") || dirty.has("lineSpacingValue")) {
      if (!draft.lineSpacingMode) invalid = true;
      else {
        const lineSpacing = draft.lineSpacingMode === "exact"
          ? parseGovernedMetric(draft.lineSpacingValue, 8, 96, 0.5, false)
          : parseGovernedMetric(draft.lineSpacingValue, 1, 3, 0.05, false);
        if (!lineSpacing.valid || lineSpacing.value === null) invalid = true;
        else if (draft.lineSpacingMode === "exact") {
          patch.lineSpacingMode = "exact";
          patch.exactLineSpacingPt = lineSpacing.value;
          patch.lineSpacing = null;
        } else {
          patch.lineSpacingMode = null;
          patch.exactLineSpacingPt = null;
          patch.lineSpacing = lineSpacing.value;
        }
      }
    }
    if (dirty.has("compactSpacing")) patch.compactSpacing = draft.compactSpacing === true;
    if (dirty.has("tabStops")) patch.tabStops = draft.tabStops.length ? draft.tabStops : null;
    if (invalid) {
      setParagraphDialogError(i18n.t("notepad.paragraphDialog.invalidMetric"));
      return;
    }
    const paginationPatch: Partial<Record<"keepLinesTogether" | "keepWithNext" | "widowOrphanControl" | "pageBreakBefore", boolean>> = {};
    if (dirty.has("keepLinesTogether")) paginationPatch.keepLinesTogether = draft.keepLinesTogether === true;
    if (dirty.has("keepWithNext")) paginationPatch.keepWithNext = draft.keepWithNext === true;
    if (dirty.has("widowOrphanControl")) paginationPatch.widowOrphanControl = draft.widowOrphanControl === true;
    if (dirty.has("pageBreakBefore")) paginationPatch.pageBreakBefore = draft.pageBreakBefore === true;
    const alignment = dirty.has("alignment") && draft.alignment ? draft.alignment : null;
    const selection = textFormatSelectionRef.current;
    const focusChain = editor.chain().focus();
    if (selection) focusChain.setTextSelection(selection);
    focusChain.run();
    const transaction = notepadParagraphLayoutTransaction(
      editor.state,
      alignment,
      patch,
      paginationPatch
    );
    if (transaction) editor.view.dispatch(transaction);
    textFormatSelectionRef.current = null;
    setTabStopDialogOpen(false);
    setParagraphDialogOpen(false);
    setParagraphDialogError(null);
    setTabStopDialogError(null);
  }

  function openTabStopDialog(): void {
    setTabStopDialogDraft({
      positionMm: "",
      defaultIntervalMm: paragraphDialogDraft.tabIntervalMm || "12.5",
      alignment: tabStopAlignment,
      leader: tabStopLeader,
      tabStops: [...paragraphDialogDraft.tabStops],
      selectedPositionMm: null
    });
    setTabStopDialogError(null);
    setTabStopDialogOpen(true);
  }

  function closeTabStopDialog(): void {
    setTabStopDialogOpen(false);
    setTabStopDialogError(null);
  }

  function selectTabStop(positionMm: number): void {
    const stop = tabStopDialogDraft.tabStops.find((candidate) => candidate.positionMm === positionMm);
    if (!stop) return;
    setTabStopDialogDraft((draft) => ({
      ...draft,
      positionMm: String(stop.positionMm),
      alignment: stop.alignment,
      leader: stop.leader,
      selectedPositionMm: stop.positionMm
    }));
    setTabStopDialogError(null);
  }

  function setTabStop(): void {
    const position = parseGovernedMetric(tabStopDialogDraft.positionMm, 0.5, 300, 0.5, false);
    if (!position.valid || position.value === null) {
      setTabStopDialogError(i18n.t("notepad.tabStops.invalidPosition"));
      return;
    }
    const replacing = tabStopDialogDraft.tabStops.some((stop) => stop.positionMm === position.value);
    if (!replacing && tabStopDialogDraft.tabStops.length >= 16) {
      setTabStopDialogError(i18n.t("notepad.tabStops.limit"));
      return;
    }
    const nextStop: NotepadTabStop = {
      positionMm: position.value,
      alignment: tabStopDialogDraft.alignment,
      leader: tabStopDialogDraft.leader
    };
    const tabStops = [...tabStopDialogDraft.tabStops.filter((stop) => stop.positionMm !== position.value), nextStop]
      .sort((left, right) => left.positionMm - right.positionMm);
    setTabStopDialogDraft((draft) => ({ ...draft, tabStops, selectedPositionMm: position.value }));
    setTabStopDialogError(null);
  }

  function clearSelectedTabStop(): void {
    const positionMm = tabStopDialogDraft.selectedPositionMm;
    if (positionMm === null) return;
    setTabStopDialogDraft((draft) => ({
      ...draft,
      positionMm: "",
      tabStops: draft.tabStops.filter((stop) => stop.positionMm !== positionMm),
      selectedPositionMm: null
    }));
    setTabStopDialogError(null);
  }

  function applyTabStopDialog(): void {
    const interval = parseGovernedMetric(tabStopDialogDraft.defaultIntervalMm, 5, 40, 0.5, false);
    if (!interval.valid || interval.value === null) {
      setTabStopDialogError(i18n.t("notepad.tabStops.invalidInterval"));
      return;
    }
    setTabStopAlignment(tabStopDialogDraft.alignment);
    setTabStopLeader(tabStopDialogDraft.leader);
    applyParagraphDialog(
      {
        ...paragraphDialogDraft,
        tabIntervalMm: String(interval.value),
        tabStops: tabStopDialogDraft.tabStops
      },
      [...new Set<NotepadParagraphDialogField>([
        ...paragraphDialogDirtyFields,
        "tabIntervalMm",
        "tabStops"
      ])]
    );
  }

  function changeParagraphIndent(direction: -1 | 1): void {
    if (!editor?.isEditable) return;
    editor.chain().focus().adjustNotepadContextualIndent(direction).run();
  }

  function updateUnderline(patch: { underlineStyle?: NotepadUnderlineStyle | null; underlineColor?: string | null }): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadUnderline(patch).run();
    textFormatSelectionRef.current = null;
  }

  function chooseUnderlineStyle(underlineStyle: NotepadUnderlineStyle | null): void {
    if (underlineStyle) setQuickUnderlineStyle(underlineStyle);
    updateUnderline({ underlineStyle });
  }

  function toggleQuickUnderline(): void {
    updateUnderline({ underlineStyle: editorState.underline === true ? null : quickUnderlineStyle });
  }

  function toggleUniformMark(markType: "bold" | "italic"): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    if (editorState[markType] === true) chain.unsetMark(markType).run();
    else chain.setMark(markType).run();
  }

  function updateStrike(patch: { strikeStyle?: NotepadStrikeStyle | null; strikeColor?: string | null }): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadStrike(patch).run();
    textFormatSelectionRef.current = null;
  }

  function updateDropCap(mode: NotepadDropCapMode | null, lines = editorState.dropCapLines ?? 3): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    if (mode) chain.setNotepadDropCap({ dropCapMode: mode, dropCapLines: lines }).run();
    else chain.clearNotepadDropCap().run();
    textFormatSelectionRef.current = null;
  }

  function updateTextFlow(patch: {
    lineBreakMode?: NotepadLineBreakMode | null;
    hyphenation?: NotepadHyphenationMode | null;
    textWrapStyle?: NotepadTextWrapStyle | null;
    cjkPunctuationSpacing?: NotepadCjkPunctuationSpacingMode | null;
    cjkTextAutospace?: NotepadCjkTextAutospaceMode | null;
    cjkLineBreakRule?: NotepadCjkLineBreakRule | null;
  }): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadTextFlow({
      lineBreakMode: editorState.lineBreakMode,
      hyphenation: editorState.hyphenation,
      textWrapStyle: editorState.textWrapStyle,
      cjkPunctuationSpacing: editorState.cjkPunctuationSpacing,
      cjkTextAutospace: editorState.cjkTextAutospace,
      cjkLineBreakRule: editorState.cjkLineBreakRule,
      ...patch
    }).run();
    textFormatSelectionRef.current = null;
  }

  function applyRubyAnnotation(): void {
    if (!editor?.isEditable || !rubyAnnotation.trim()) return;
    if (editor.chain().focus().setNotepadRuby(rubyAnnotation.trim()).run()) setRubyAnnotation("");
  }

  function updateParagraphDecoration(patch: NotepadParagraphDecorationAttributes): void {
    if (!editor?.isEditable) return;
    const selection = textFormatSelectionRef.current;
    const chain = editor.chain().focus();
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadParagraphDecoration(patch).run();
    textFormatSelectionRef.current = null;
  }

  function toggleQuickParagraphShading(): void {
    updateParagraphDecoration({
      paragraphBackgroundColor: editorState.paragraphBackgroundColor ? null : quickParagraphShadingColor
    });
  }

  function toggleQuickParagraphBorder(): void {
    const clear = Boolean(editorState.paragraphBorderStyle);
    updateParagraphDecoration(clear
      ? {
          paragraphBorderStyle: null,
          paragraphBorderColor: null,
          paragraphBorderWidthPt: null,
          paragraphPaddingPt: null
        }
      : quickParagraphBorder);
  }

  function updateParagraphStyle(style: NotepadParagraphStyle): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    chain.setNotepadParagraphStyle(style).run();
    textFormatSelectionRef.current = null;
  }

  function applyBulletListStyle(style: NotepadBulletListStyle): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    if (!editorState.bulletList) chain.toggleNotepadList("bulletList");
    chain.setNotepadListStyle(style).run();
    textFormatSelectionRef.current = null;
  }

  function applyNumberingListStyle(style: NotepadNumberingStyle): void {
    if (!editor?.isEditable) return;
    const chain = editor.chain().focus();
    const selection = textFormatSelectionRef.current;
    if (selection) chain.setTextSelection(selection);
    if (!editorState.orderedList) chain.toggleNotepadList("orderedList");
    chain.setNotepadListStyle(style).run();
    textFormatSelectionRef.current = null;
  }

  function applyMultilevelList(): void {
    if (!editor?.isEditable) return;
    if (editorState.multilevelList) return;
    const chain = editor.chain().focus();
    if (!editorState.orderedList) chain.toggleNotepadList("orderedList");
    chain.setNotepadMultilevelList().run();
  }

  function rememberTextFormatSelection(): void {
    if (!editor || textFormatSelectionRef.current) return;
    textFormatSelectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to
    };
  }

  function openLinkDialogForEditor(currentEditor: Editor): void {
    const selection = textFormatSelectionRef.current ?? {
      from: currentEditor.state.selection.from,
      to: currentEditor.state.selection.to
    };
    textFormatSelectionRef.current = selection;
    const attributes = currentEditor.getAttributes("link") as Record<string, unknown>;
    setLinkText(selection.from === selection.to
      ? ""
      : currentEditor.state.doc.textBetween(selection.from, selection.to, " "));
    setLinkUrl(typeof attributes.href === "string" ? attributes.href : "");
    setLinkTitle(typeof attributes.title === "string" ? attributes.title : "");
    setLinkTargetBlank(attributes.target === "_blank");
    setLinkError(null);
    setLinkDialogOpen(true);
  }

  function openLinkDialog(): void {
    if (editor) openLinkDialogForEditor(editor);
  }

  function closeLinkDialog(): void {
    textFormatSelectionRef.current = null;
    setLinkError(null);
    setLinkDialogOpen(false);
  }

  function applyLink(): void {
    if (!editor?.isEditable) return;
    const href = linkUrl.trim();
    if (!isSafeNotepadLink(href)) {
      setLinkError(i18n.t("notepad.link.invalid"));
      return;
    }
    const selection = textFormatSelectionRef.current ?? editor.state.selection;
    const attributes = {
      href,
      target: linkTargetBlank ? "_blank" : "_self",
      rel: linkTargetBlank ? "noopener noreferrer" : null,
      title: linkTitle.trim() || null
    };
    const chain = editor.chain().focus().setTextSelection(selection);
    if (selection.from === selection.to && !editorState.link) {
      const text = linkText.trim() || href;
      chain.insertContent({ type: "text", text, marks: [{ type: "link", attrs: attributes }] }).run();
    } else {
      if (selection.from === selection.to) chain.extendMarkRange("link");
      chain.setMark("link", attributes).run();
    }
    closeLinkDialog();
  }

  function removeLink(): void {
    if (!editor?.isEditable || !editorState.link) return;
    const selection = textFormatSelectionRef.current ?? editor.state.selection;
    const chain = editor.chain().focus().setTextSelection(selection);
    if (selection.from === selection.to) chain.extendMarkRange("link");
    chain.unsetMark("link").run();
    closeLinkDialog();
  }

  return {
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
    updateUnderline,
    chooseUnderlineStyle,
    toggleQuickUnderline,
    toggleUniformMark,
    updateStrike,
    updateDropCap,
    updateTextFlow,
    applyRubyAnnotation,
    updateParagraphDecoration,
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
  };
}
