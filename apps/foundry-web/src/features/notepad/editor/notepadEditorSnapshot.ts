import {
  NOTEPAD_ROOT_SECTION_ID,
  NOTEPAD_TABLE_CELL_BORDER_SIDES,
  isNotepadBulletListStyle,
  isNotepadNumberingStyle,
  isNotepadParagraphStyle,
  isNotepadTableAlignment,
  isNotepadTableCellHorizontalAlignment,
  isNotepadTableCellTextDirection,
  isNotepadTableCellVerticalAlignment,
  isNotepadTableLayoutMode,
  isNotepadTableStyle,
  notepadNumberingStyleFromOrderedListType,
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
  type NotepadImageAlignment,
  type NotepadImageWrapStyle,
  type NotepadLineBreakMode,
  type NotepadNumberingStyle,
  type NotepadNumericFigureMode,
  type NotepadNumericFractionMode,
  type NotepadNumericSpacingMode,
  type NotepadParagraphBorderStyle,
  type NotepadParagraphStyle,
  type NotepadStrikeStyle,
  type NotepadTabStop,
  type NotepadTableAlignment,
  type NotepadTableCellBorderSide,
  type NotepadTableCellBorderStyle,
  type NotepadTableCellHorizontalAlignment,
  type NotepadTableCellTextDirection,
  type NotepadTableCellVerticalAlignment,
  type NotepadTableLayoutMode,
  type NotepadTableStyle,
  type NotepadTextEmphasisPosition,
  type NotepadTextEmphasisStyle,
  type NotepadTextLanguage,
  type NotepadTextWrapStyle,
  type NotepadUnderlineStyle
} from "#shared/notepad";
import {
  notepadSelectionHasDirectParagraphFormatting,
  notepadSelectionHasDirectTextFormatting,
  notepadSelectionIsSortable,
  notepadSelectionUniformListAttribute,
  notepadSelectionUniformListKind,
  notepadSelectionUniformMarkAttribute,
  notepadSelectionUniformMarkPresence,
  notepadSelectionUniformParagraphAttribute,
  type Editor
} from "#notepad-runtime/editor";

export interface NotepadEditorSnapshot {
  fontFamily: NotepadFontFamily | null;
  fontFamilyMixed: boolean;
  fontSizePt: number | null;
  fontSizePtMixed: boolean;
  mixedTextStyleAttributes: readonly string[];
  textColor: string | null;
  textColorMixed: boolean;
  highlightColor: string | null;
  highlightColorMixed: boolean;
  letterSpacingPt: number | null;
  horizontalScalePercent: number | null;
  baselinePosition: NotepadBaselinePosition | null;
  characterCase: NotepadCharacterCase | null;
  language: NotepadTextLanguage | null;
  emphasisStyle: NotepadTextEmphasisStyle | null;
  emphasisPosition: NotepadTextEmphasisPosition | null;
  fontKerning: NotepadFontKerningMode | null;
  fontLigatures: NotepadFontLigatureMode | null;
  numericSpacing: NotepadNumericSpacingMode | null;
  numericFigure: NotepadNumericFigureMode | null;
  numericFraction: NotepadNumericFractionMode | null;
  slashedZero: boolean;
  hasTextStyle: boolean;
  hasDirectTextFormatting: boolean;
  link: boolean;
  linkHref: string | null;
  linkTitle: string | null;
  linkTarget: string | null;
  paragraphStyle: NotepadParagraphStyle | null;
  paragraphStyleAvailable: boolean;
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  underlineStyle: NotepadUnderlineStyle | null;
  underlineStyleMixed: boolean;
  underlineColor: string | null;
  underlineColorMixed: boolean;
  strike: boolean | null;
  strikeStyle: NotepadStrikeStyle | null;
  strikeStyleMixed: boolean;
  strikeColor: string | null;
  strikeColorMixed: boolean;
  bulletList: boolean;
  bulletListStyle: NotepadBulletListStyle | null;
  orderedList: boolean;
  numberingStyle: NotepadNumberingStyle | null;
  multilevelList: boolean;
  table: boolean;
  image: boolean;
  imageWidthMm: number;
  imageWrapStyle: NotepadImageWrapStyle;
  imageAlignment: NotepadImageAlignment;
  hasTableOfContents: boolean;
  hasCaptionIndex: boolean;
  inlineInsertionAvailable: boolean;
  ruby: boolean;
  tableStyle: NotepadTableStyle;
  tableLayoutMode: NotepadTableLayoutMode;
  tableAlignment: NotepadTableAlignment;
  tableLeftIndentMm: number;
  tableCellSpacingPt: number;
  tableWidthPct: number;
  repeatHeaderRows: boolean;
  allowRowBreakAcrossPages: boolean;
  tableCell: boolean;
  tableCellVerticalAlign: NotepadTableCellVerticalAlignment;
  tableCellHorizontalAlign: NotepadTableCellHorizontalAlignment;
  tableCellWrapText: boolean;
  tableCellTextDirection: NotepadTableCellTextDirection;
  tableCellBorderStyle: NotepadTableCellBorderStyle | null;
  tableCellBorderColor: string | null;
  tableCellBorderWidthPt: number | null;
  tableCellBorderScope: "all" | NotepadTableCellBorderSide | "custom";
  tableCellBackgroundColor: string | null;
  paddingTopPt: number | null;
  paddingRightPt: number | null;
  paddingBottomPt: number | null;
  paddingLeftPt: number | null;
  rowMinimumHeightPt: number | null;
  canMergeCells: boolean;
  canSplitCell: boolean;
  pageBreak: boolean;
  columnBreak: boolean;
  sectionBreak: boolean;
  heading1: boolean;
  heading2: boolean;
  alignLeft: boolean;
  alignCenter: boolean;
  alignRight: boolean;
  alignJustify: boolean;
  paginationRulesAvailable: boolean;
  paragraphFormatAvailable: boolean;
  hasParagraphFormat: boolean;
  lineSpacing: number | null;
  lineSpacingMode: "multiple" | "exact" | null;
  lineSpacingValueMixed: boolean;
  exactLineSpacingPt: number | null;
  paragraphDirection: "ltr" | "rtl" | null;
  lastLineAlignment: "auto" | "left" | "center" | "right" | "justify" | null;
  justificationMode: "auto" | "interWord" | "interCharacter" | null;
  compactSpacing: boolean | null;
  spaceBeforePt: number | null;
  spaceAfterPt: number | null;
  spaceBeforePtMixed: boolean;
  spaceAfterPtMixed: boolean;
  leftIndentMm: number | null;
  leftIndentMmMixed: boolean;
  rightIndentMm: number | null;
  rightIndentMmMixed: boolean;
  firstLineIndentMm: number | null;
  firstLineIndentMmMixed: boolean;
  tabIntervalMm: number | null;
  tabIntervalMmMixed: boolean;
  tabStops: readonly NotepadTabStop[] | null;
  tabInsertionAvailable: boolean;
  dropCapAvailable: boolean;
  dropCapMode: NotepadDropCapMode | null;
  dropCapLines: number | null;
  lineBreakMode: NotepadLineBreakMode | null;
  hyphenation: NotepadHyphenationMode | null;
  textWrapStyle: NotepadTextWrapStyle | null;
  cjkPunctuationSpacing: NotepadCjkPunctuationSpacingMode | null;
  cjkTextAutospace: NotepadCjkTextAutospaceMode | null;
  cjkLineBreakRule: NotepadCjkLineBreakRule | null;
  paragraphBackgroundColor: string | null;
  paragraphBorderStyle: NotepadParagraphBorderStyle | null;
  paragraphBorderColor: string | null;
  paragraphBorderWidthPt: number | null;
  paragraphPaddingPt: number | null;
  hasParagraphDecoration: boolean;
  keepLinesTogether: boolean | null;
  keepWithNext: boolean | null;
  widowOrphanControl: boolean | null;
  pageBreakBefore: boolean | null;
  currentSection: number;
  currentSectionId: string;
  currentBlockIndex: number;
  currentBlockOffset: number;
  sortableSelection: boolean;
}

export const emptyNotepadEditorSnapshot: NotepadEditorSnapshot = {
  fontFamily: null,
  fontFamilyMixed: false,
  fontSizePt: null,
  fontSizePtMixed: false,
  mixedTextStyleAttributes: [],
  textColor: null,
  textColorMixed: false,
  highlightColor: null,
  highlightColorMixed: false,
  letterSpacingPt: null,
  horizontalScalePercent: null,
  baselinePosition: null,
  characterCase: null,
  language: null,
  emphasisStyle: null,
  emphasisPosition: null,
  fontKerning: null,
  fontLigatures: null,
  numericSpacing: null,
  numericFigure: null,
  numericFraction: null,
  slashedZero: false,
  hasTextStyle: false,
  hasDirectTextFormatting: false,
  link: false,
  linkHref: null,
  linkTitle: null,
  linkTarget: null,
  paragraphStyle: "normal",
  paragraphStyleAvailable: false,
  bold: false,
  italic: false,
  underline: false,
  underlineStyle: null,
  underlineStyleMixed: false,
  underlineColor: null,
  underlineColorMixed: false,
  strike: false,
  strikeStyle: null,
  strikeStyleMixed: false,
  strikeColor: null,
  strikeColorMixed: false,
  bulletList: false,
  bulletListStyle: "disc",
  orderedList: false,
  numberingStyle: "decimal",
  multilevelList: false,
  table: false,
  image: false,
  imageWidthMm: 80,
  imageWrapStyle: "inline",
  imageAlignment: "center",
  hasTableOfContents: false,
  hasCaptionIndex: false,
  inlineInsertionAvailable: false,
  ruby: false,
  tableStyle: "plainGrid",
  tableLayoutMode: "fixed",
  tableAlignment: "left",
  tableLeftIndentMm: 0,
  tableCellSpacingPt: 0,
  tableWidthPct: 100,
  repeatHeaderRows: true,
  allowRowBreakAcrossPages: true,
  tableCell: false,
  tableCellVerticalAlign: "top",
  tableCellHorizontalAlign: "left",
  tableCellWrapText: true,
  tableCellTextDirection: "horizontal",
  tableCellBorderStyle: null,
  tableCellBorderColor: null,
  tableCellBorderWidthPt: null,
  tableCellBorderScope: "all",
  tableCellBackgroundColor: null,
  paddingTopPt: null,
  paddingRightPt: null,
  paddingBottomPt: null,
  paddingLeftPt: null,
  rowMinimumHeightPt: null,
  canMergeCells: false,
  canSplitCell: false,
  pageBreak: false,
  columnBreak: false,
  sectionBreak: false,
  heading1: false,
  heading2: false,
  alignLeft: true,
  alignCenter: false,
  alignRight: false,
  alignJustify: false,
  paginationRulesAvailable: false,
  paragraphFormatAvailable: false,
  hasParagraphFormat: false,
  lineSpacing: null,
  lineSpacingMode: "multiple",
  lineSpacingValueMixed: false,
  exactLineSpacingPt: null,
  paragraphDirection: null,
  lastLineAlignment: null,
  justificationMode: null,
  compactSpacing: false,
  spaceBeforePt: null,
  spaceAfterPt: null,
  spaceBeforePtMixed: false,
  spaceAfterPtMixed: false,
  leftIndentMm: null,
  leftIndentMmMixed: false,
  rightIndentMm: null,
  rightIndentMmMixed: false,
  firstLineIndentMm: null,
  firstLineIndentMmMixed: false,
  tabIntervalMm: null,
  tabIntervalMmMixed: false,
  tabStops: null,
  tabInsertionAvailable: false,
  dropCapAvailable: false,
  dropCapMode: null,
  dropCapLines: null,
  lineBreakMode: null,
  hyphenation: null,
  textWrapStyle: null,
  cjkPunctuationSpacing: null,
  cjkTextAutospace: null,
  cjkLineBreakRule: null,
  paragraphBackgroundColor: null,
  paragraphBorderStyle: null,
  paragraphBorderColor: null,
  paragraphBorderWidthPt: null,
  paragraphPaddingPt: null,
  hasParagraphDecoration: false,
  keepLinesTogether: false,
  keepWithNext: false,
  widowOrphanControl: true,
  pageBreakBefore: false,
  currentSection: 1,
  currentSectionId: NOTEPAD_ROOT_SECTION_ID,
  currentBlockIndex: 0,
  currentBlockOffset: 0,
  sortableSelection: false
};

export function notepadEditorSnapshot(editor: Editor): NotepadEditorSnapshot {
  const uniformMarkAttributes = (markTypeName: string, attributeNames: readonly string[]) => Object.fromEntries(
    attributeNames.map((attributeName) => [
      attributeName,
      notepadSelectionUniformMarkAttribute(editor.state, markTypeName, attributeName)
    ])
  ) as Record<string, unknown>;
  const textStyle = uniformMarkAttributes("textStyle", [
    "fontFamily", "fontSizePt", "color", "letterSpacingPt", "horizontalScalePercent",
    "baselinePosition", "characterCase", "language", "emphasisStyle", "emphasisPosition",
    "fontKerning", "fontLigatures", "numericSpacing", "numericFigure", "numericFraction", "slashedZero"
  ]);
  const highlight = uniformMarkAttributes("highlight", ["color"]);
  const underlineAttributes = uniformMarkAttributes("underline", ["underlineStyle", "underlineColor"]);
  const strikeAttributes = uniformMarkAttributes("strike", ["strikeStyle", "strikeColor"]);
  const mixedTextStyleAttributes = Object.entries(textStyle)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  const uniformParagraphAttributes = (attributeNames: readonly string[]) => Object.fromEntries(
    attributeNames.map((attributeName) => [
      attributeName,
      notepadSelectionUniformParagraphAttribute(editor.state, attributeName)
    ])
  ) as Record<string, unknown>;
  const linkAttributes = editor.getAttributes("link") as Record<string, unknown>;
  const tableAttributes = editor.getAttributes("table") as Record<string, unknown>;
  const imageAttributes = editor.getAttributes("image") as Record<string, unknown>;
  const tableCell = editor.isActive("tableCell") || editor.isActive("tableHeader");
  const tableCellAttributes = editor.getAttributes(
    editor.isActive("tableHeader") ? "tableHeader" : "tableCell"
  ) as Record<string, unknown>;
  const tableRowAttributes = editor.getAttributes("tableRow") as Record<string, unknown>;
  let currentSection = 1;
  let currentSectionId = NOTEPAD_ROOT_SECTION_ID;
  let currentBlockIndex = 0;
  let currentBlockOffset = 0;
  editor.state.doc.forEach((node, offset, index) => {
    if (editor.state.selection.from >= offset) {
      currentBlockIndex = index;
      currentBlockOffset = Math.min(
        node.content.size,
        Math.max(0, editor.state.selection.from - offset - 1)
      );
    }
  });
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === "sectionBreak") {
      if (position < editor.state.selection.from) {
        currentSection += 1;
        currentSectionId = typeof node.attrs.sectionId === "string" && node.attrs.sectionId
          ? node.attrs.sectionId
          : `section-${String(node.attrs.nodeId ?? currentSection)}`;
      }
    }
  });
  const currentBlock = currentBlockIndex < editor.state.doc.childCount
    ? editor.state.doc.child(currentBlockIndex)
    : null;
  const paginationRulesAvailable = Boolean(currentBlock
    && ["paragraph", "heading", "bulletList", "orderedList"].includes(currentBlock.type.name));
  const paragraphFormatAvailable = paginationRulesAvailable;
  const paragraphStyleAvailable = Boolean(currentBlock
    && (currentBlock.type.name === "paragraph" || currentBlock.type.name === "heading"));
  const paragraphAttributes = uniformParagraphAttributes([
    "paragraphStyle", "textAlign", "dropCapMode", "dropCapLines", "lineBreakMode", "hyphenation", "textWrapStyle",
    "cjkPunctuationSpacing", "cjkTextAutospace", "cjkLineBreakRule", "lineSpacing", "lineSpacingMode",
    "exactLineSpacingPt", "paragraphDirection", "lastLineAlignment", "justificationMode", "compactSpacing",
    "spaceBeforePt", "spaceAfterPt", "leftIndentMm", "rightIndentMm", "firstLineIndentMm", "tabIntervalMm",
    "tabStops", "paragraphBackgroundColor", "paragraphBorderStyle", "paragraphBorderColor",
    "paragraphBorderWidthPt", "paragraphPaddingPt", "keepLinesTogether", "keepWithNext",
    "widowOrphanControl", "pageBreakBefore"
  ]);
  const paragraphTextAlign = paragraphAttributes.textAlign === undefined
    ? null
    : paragraphAttributes.textAlign === "center" || paragraphAttributes.textAlign === "right"
      || paragraphAttributes.textAlign === "justify"
      ? paragraphAttributes.textAlign
      : "left";
  const uniformParagraphBoolean = (name: string, fallback: boolean): boolean | null => {
    const value = paragraphAttributes[name];
    return value === undefined ? null : typeof value === "boolean" ? value : fallback;
  };
  const paragraphStyle = isNotepadParagraphStyle(paragraphAttributes.paragraphStyle)
    ? paragraphAttributes.paragraphStyle
    : null;
  const dropCapMode = paragraphAttributes?.dropCapMode === "dropped" || paragraphAttributes?.dropCapMode === "inMargin"
    ? paragraphAttributes.dropCapMode
    : null;
  const lineBreakMode = paragraphAttributes?.lineBreakMode === "standard"
    || paragraphAttributes?.lineBreakMode === "keepWords"
    || paragraphAttributes?.lineBreakMode === "breakAnywhere"
    ? paragraphAttributes.lineBreakMode
    : null;
  const hyphenation = paragraphAttributes?.hyphenation === "none" || paragraphAttributes?.hyphenation === "auto"
    ? paragraphAttributes.hyphenation
    : null;
  const textWrapStyle = paragraphAttributes?.textWrapStyle === "auto"
    || paragraphAttributes?.textWrapStyle === "balance"
    || paragraphAttributes?.textWrapStyle === "pretty"
    || paragraphAttributes?.textWrapStyle === "stable"
    ? paragraphAttributes.textWrapStyle
    : null;
  const cjkPunctuationSpacing = paragraphAttributes?.cjkPunctuationSpacing === "normal"
    || paragraphAttributes?.cjkPunctuationSpacing === "trimStart"
    || paragraphAttributes?.cjkPunctuationSpacing === "spaceAll"
    ? paragraphAttributes.cjkPunctuationSpacing
    : null;
  const cjkTextAutospace = paragraphAttributes?.cjkTextAutospace === "normal"
    || paragraphAttributes?.cjkTextAutospace === "none"
    ? paragraphAttributes.cjkTextAutospace
    : null;
  const cjkLineBreakRule = paragraphAttributes?.cjkLineBreakRule === "auto"
    || paragraphAttributes?.cjkLineBreakRule === "loose"
    || paragraphAttributes?.cjkLineBreakRule === "normal"
    || paragraphAttributes?.cjkLineBreakRule === "strict"
    ? paragraphAttributes.cjkLineBreakRule
    : null;
  const lineSpacingMode: NotepadEditorSnapshot["lineSpacingMode"] = paragraphAttributes.lineSpacingMode === "exact"
    ? "exact"
    : paragraphAttributes.lineSpacingMode === null
      ? "multiple"
      : null;
  const paragraphFormatValues = {
    lineSpacing: numericAttribute(paragraphAttributes?.lineSpacing),
    lineSpacingMode,
    lineSpacingValueMixed: lineSpacingMode === null
      || (lineSpacingMode === "exact"
        ? paragraphAttributes.exactLineSpacingPt === undefined
        : paragraphAttributes.lineSpacing === undefined),
    exactLineSpacingPt: numericAttribute(paragraphAttributes?.exactLineSpacingPt),
    paragraphDirection: paragraphAttributes?.paragraphDirection === "ltr" || paragraphAttributes?.paragraphDirection === "rtl"
      ? paragraphAttributes.paragraphDirection as NotepadEditorSnapshot["paragraphDirection"]
      : null,
    lastLineAlignment: paragraphAttributes?.lastLineAlignment === "auto"
      || paragraphAttributes?.lastLineAlignment === "left"
      || paragraphAttributes?.lastLineAlignment === "center"
      || paragraphAttributes?.lastLineAlignment === "right"
      || paragraphAttributes?.lastLineAlignment === "justify"
      ? paragraphAttributes.lastLineAlignment as NotepadEditorSnapshot["lastLineAlignment"]
      : null,
    justificationMode: paragraphAttributes?.justificationMode === "auto"
      || paragraphAttributes?.justificationMode === "interWord"
      || paragraphAttributes?.justificationMode === "interCharacter"
      ? paragraphAttributes.justificationMode as NotepadEditorSnapshot["justificationMode"]
      : null,
    compactSpacing: uniformParagraphBoolean("compactSpacing", false),
    spaceBeforePt: numericAttribute(paragraphAttributes?.spaceBeforePt),
    spaceAfterPt: numericAttribute(paragraphAttributes?.spaceAfterPt),
    spaceBeforePtMixed: paragraphAttributes.spaceBeforePt === undefined,
    spaceAfterPtMixed: paragraphAttributes.spaceAfterPt === undefined,
    leftIndentMm: numericAttribute(paragraphAttributes?.leftIndentMm),
    leftIndentMmMixed: paragraphAttributes.leftIndentMm === undefined,
    rightIndentMm: numericAttribute(paragraphAttributes?.rightIndentMm),
    rightIndentMmMixed: paragraphAttributes.rightIndentMm === undefined,
    firstLineIndentMm: numericAttribute(paragraphAttributes?.firstLineIndentMm),
    firstLineIndentMmMixed: paragraphAttributes.firstLineIndentMm === undefined,
    tabIntervalMm: numericAttribute(paragraphAttributes?.tabIntervalMm),
    tabIntervalMmMixed: paragraphAttributes.tabIntervalMm === undefined,
    tabStops: Array.isArray(paragraphAttributes?.tabStops)
      ? paragraphAttributes.tabStops as readonly NotepadTabStop[]
      : null
  };
  const uniformListKind = notepadSelectionUniformListKind(editor.state);
  const uniformBulletStyle = notepadSelectionUniformListAttribute(editor.state, "bulletList", "bulletStyle");
  const uniformNumberingStyle = notepadSelectionUniformListAttribute(editor.state, "orderedList", "numberingStyle");
  const uniformOrderedListType = notepadSelectionUniformListAttribute(editor.state, "orderedList", "type");
  const uniformMultilevelList = notepadSelectionUniformListAttribute(editor.state, "orderedList", "multilevel");
  const numberingStyle = isNotepadNumberingStyle(uniformNumberingStyle)
    ? uniformNumberingStyle
    : uniformNumberingStyle === null && uniformOrderedListType !== undefined
      ? notepadNumberingStyleFromOrderedListType(uniformOrderedListType)
      : null;
  const paragraphDecorationValues = {
    paragraphBackgroundColor: stringAttribute(paragraphAttributes?.paragraphBackgroundColor),
    paragraphBorderStyle: paragraphBorderStyleAttribute(paragraphAttributes?.paragraphBorderStyle),
    paragraphBorderColor: stringAttribute(paragraphAttributes?.paragraphBorderColor),
    paragraphBorderWidthPt: numericAttribute(paragraphAttributes?.paragraphBorderWidthPt),
    paragraphPaddingPt: numericAttribute(paragraphAttributes?.paragraphPaddingPt)
  };
  return {
    fontFamily: typeof textStyle.fontFamily === "string" ? textStyle.fontFamily as NotepadFontFamily : null,
    fontFamilyMixed: textStyle.fontFamily === undefined,
    fontSizePt: typeof textStyle.fontSizePt === "number" ? textStyle.fontSizePt : null,
    fontSizePtMixed: textStyle.fontSizePt === undefined,
    mixedTextStyleAttributes,
    textColor: typeof textStyle.color === "string" ? textStyle.color : null,
    textColorMixed: textStyle.color === undefined,
    highlightColor: editor.isActive("highlight") && typeof highlight.color === "string" ? highlight.color : null,
    highlightColorMixed: highlight.color === undefined,
    letterSpacingPt: typeof textStyle.letterSpacingPt === "number" ? textStyle.letterSpacingPt : null,
    horizontalScalePercent: typeof textStyle.horizontalScalePercent === "number"
      ? textStyle.horizontalScalePercent
      : null,
    baselinePosition: textStyle.baselinePosition === "superscript" || textStyle.baselinePosition === "subscript"
      ? textStyle.baselinePosition
      : null,
    characterCase: textStyle.characterCase === "uppercase" || textStyle.characterCase === "smallCaps"
      ? textStyle.characterCase
      : null,
    language: textStyle.language === "zh-CN" || textStyle.language === "en-US"
      || textStyle.language === "ja-JP" || textStyle.language === "de-DE"
      ? textStyle.language
      : null,
    emphasisStyle: textStyle.emphasisStyle === "dot" || textStyle.emphasisStyle === "circle"
      || textStyle.emphasisStyle === "sesame" ? textStyle.emphasisStyle : null,
    emphasisPosition: textStyle.emphasisPosition === "over" || textStyle.emphasisPosition === "under"
      ? textStyle.emphasisPosition
      : null,
    fontKerning: textStyle.fontKerning === "auto" || textStyle.fontKerning === "normal"
      || textStyle.fontKerning === "none" ? textStyle.fontKerning : null,
    fontLigatures: textStyle.fontLigatures === "common" || textStyle.fontLigatures === "none"
      ? textStyle.fontLigatures
      : null,
    numericSpacing: textStyle.numericSpacing === "proportional" || textStyle.numericSpacing === "tabular"
      ? textStyle.numericSpacing
      : null,
    numericFigure: textStyle.numericFigure === "lining" || textStyle.numericFigure === "oldstyle"
      ? textStyle.numericFigure
      : null,
    numericFraction: textStyle.numericFraction === "diagonal" || textStyle.numericFraction === "stacked"
      ? textStyle.numericFraction
      : null,
    slashedZero: textStyle.slashedZero === true,
    hasTextStyle: editor.isActive("textStyle"),
    hasDirectTextFormatting: notepadSelectionHasDirectTextFormatting(editor.state),
    link: editor.isActive("link"),
    linkHref: typeof linkAttributes.href === "string" ? linkAttributes.href : null,
    linkTitle: typeof linkAttributes.title === "string" ? linkAttributes.title : null,
    linkTarget: typeof linkAttributes.target === "string" ? linkAttributes.target : null,
    sortableSelection: notepadSelectionIsSortable(editor.state),
    paragraphStyle,
    paragraphStyleAvailable,
    bold: notepadSelectionUniformMarkPresence(editor.state, "bold"),
    italic: notepadSelectionUniformMarkPresence(editor.state, "italic"),
    underline: notepadSelectionUniformMarkPresence(editor.state, "underline"),
    underlineStyle: underlineAttributes.underlineStyle === "single" || underlineAttributes.underlineStyle === "double"
      || underlineAttributes.underlineStyle === "dotted" || underlineAttributes.underlineStyle === "dashed"
      || underlineAttributes.underlineStyle === "wavy" ? underlineAttributes.underlineStyle : null,
    underlineStyleMixed: underlineAttributes.underlineStyle === undefined,
    underlineColor: typeof underlineAttributes.underlineColor === "string" ? underlineAttributes.underlineColor : null,
    underlineColorMixed: underlineAttributes.underlineColor === undefined,
    strike: notepadSelectionUniformMarkPresence(editor.state, "strike"),
    strikeStyle: strikeAttributes.strikeStyle === "single" || strikeAttributes.strikeStyle === "double"
      ? strikeAttributes.strikeStyle
      : null,
    strikeStyleMixed: strikeAttributes.strikeStyle === undefined,
    strikeColor: typeof strikeAttributes.strikeColor === "string" ? strikeAttributes.strikeColor : null,
    strikeColorMixed: strikeAttributes.strikeColor === undefined,
    bulletList: uniformListKind === "bulletList",
    bulletListStyle: isNotepadBulletListStyle(uniformBulletStyle) ? uniformBulletStyle : null,
    orderedList: uniformListKind === "orderedList",
    numberingStyle,
    multilevelList: uniformMultilevelList === true,
    table: editor.isActive("table"),
    image: editor.isActive("image"),
    imageWidthMm: typeof imageAttributes.widthMm === "number" ? imageAttributes.widthMm : 80,
    imageWrapStyle: imageAttributes.wrapStyle === "square" || imageAttributes.wrapStyle === "topBottom"
      ? imageAttributes.wrapStyle
      : "inline",
    imageAlignment: imageAttributes.alignment === "left" || imageAttributes.alignment === "right"
      ? imageAttributes.alignment
      : "center",
    hasTableOfContents: editor.state.doc.content.content.some((node) => node.type.name === "tableOfContents"),
    hasCaptionIndex: editor.state.doc.content.content.some((node) => node.type.name === "captionIndex"),
    inlineInsertionAvailable: editor.state.selection.$from.parent.inlineContent,
    ruby: editor.isActive("ruby"),
    tableStyle: isNotepadTableStyle(tableAttributes.tableStyle)
      ? tableAttributes.tableStyle
      : "plainGrid",
    tableLayoutMode: isNotepadTableLayoutMode(tableAttributes.layoutMode)
      ? tableAttributes.layoutMode
      : "fixed",
    tableAlignment: isNotepadTableAlignment(tableAttributes.alignment)
      ? tableAttributes.alignment
      : "left",
    tableLeftIndentMm: typeof tableAttributes.leftIndentMm === "number" ? tableAttributes.leftIndentMm : 0,
    tableCellSpacingPt: typeof tableAttributes.cellSpacingPt === "number" ? tableAttributes.cellSpacingPt : 0,
    tableWidthPct: typeof tableAttributes.widthPct === "number" ? tableAttributes.widthPct : 100,
    repeatHeaderRows: tableAttributes.repeatHeaderRows !== false,
    allowRowBreakAcrossPages: tableAttributes.allowRowBreakAcrossPages !== false,
    tableCell,
    tableCellVerticalAlign: isNotepadTableCellVerticalAlignment(tableCellAttributes.verticalAlign)
      ? tableCellAttributes.verticalAlign
      : "top",
    tableCellHorizontalAlign: isNotepadTableCellHorizontalAlignment(tableCellAttributes.align)
      ? tableCellAttributes.align
      : "left",
    tableCellWrapText: tableCellAttributes.wrapText !== false,
    tableCellTextDirection: isNotepadTableCellTextDirection(tableCellAttributes.textDirection)
      ? tableCellAttributes.textDirection
      : "horizontal",
    tableCellBorderStyle: typeof tableCellAttributes.borderStyle === "string" && tableCellAttributes.borderStyle !== "none"
      ? tableCellAttributes.borderStyle as NotepadTableCellBorderStyle
      : null,
    tableCellBorderColor: typeof tableCellAttributes.borderColor === "string" ? tableCellAttributes.borderColor : null,
    tableCellBorderWidthPt: numericAttribute(tableCellAttributes.borderWidthPt),
    tableCellBorderScope: tableCellBorderScope(tableCellAttributes.borderSides),
    tableCellBackgroundColor: typeof tableCellAttributes.backgroundColor === "string"
      ? tableCellAttributes.backgroundColor
      : null,
    paddingTopPt: numericAttribute(tableCellAttributes.paddingTopPt),
    paddingRightPt: numericAttribute(tableCellAttributes.paddingRightPt),
    paddingBottomPt: numericAttribute(tableCellAttributes.paddingBottomPt),
    paddingLeftPt: numericAttribute(tableCellAttributes.paddingLeftPt),
    rowMinimumHeightPt: numericAttribute(tableRowAttributes.minimumHeightPt),
    canMergeCells: tableCell && editor.can().mergeCells(),
    canSplitCell: tableCell && editor.can().splitCell(),
    pageBreak: editor.isActive("pageBreak"),
    columnBreak: editor.isActive("columnBreak"),
    sectionBreak: editor.isActive("sectionBreak"),
    heading1: editor.isActive("heading", { level: 1 }),
    heading2: editor.isActive("heading", { level: 2 }),
    alignLeft: paragraphTextAlign === "left",
    alignCenter: paragraphTextAlign === "center",
    alignRight: paragraphTextAlign === "right",
    alignJustify: paragraphTextAlign === "justify",
    paginationRulesAvailable,
    paragraphFormatAvailable,
    tabInsertionAvailable: Boolean(currentBlock
      && (currentBlock.type.name === "paragraph" || currentBlock.type.name === "heading")),
    dropCapAvailable: currentBlock?.type.name === "paragraph" && Boolean(currentBlock.textContent.trim()),
    dropCapMode,
    dropCapLines: dropCapMode && typeof paragraphAttributes?.dropCapLines === "number"
      ? paragraphAttributes.dropCapLines
      : null,
    lineBreakMode,
    hyphenation,
    textWrapStyle,
    cjkPunctuationSpacing,
    cjkTextAutospace,
    cjkLineBreakRule,
    hasParagraphFormat: paragraphFormatAvailable
      && notepadSelectionHasDirectParagraphFormatting(editor.state),
    ...paragraphFormatValues,
    ...paragraphDecorationValues,
    hasParagraphDecoration: Object.values(paragraphDecorationValues).some((value) => value !== null),
    keepLinesTogether: paginationRulesAvailable ? uniformParagraphBoolean("keepLinesTogether", false) : null,
    keepWithNext: paginationRulesAvailable ? uniformParagraphBoolean("keepWithNext", false) : null,
    widowOrphanControl: paginationRulesAvailable ? uniformParagraphBoolean("widowOrphanControl", true) : null,
    pageBreakBefore: paginationRulesAvailable ? uniformParagraphBoolean("pageBreakBefore", false) : null,
    currentSection,
    currentSectionId,
    currentBlockIndex,
    currentBlockOffset
  };
}

function numericAttribute(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function tableCellBorderScope(value: unknown): "all" | NotepadTableCellBorderSide | "custom" {
  if (!Array.isArray(value) || value.length === 0 || value.length === NOTEPAD_TABLE_CELL_BORDER_SIDES.length) {
    return "all";
  }
  if (value.length === 1 && NOTEPAD_TABLE_CELL_BORDER_SIDES.includes(value[0] as NotepadTableCellBorderSide)) {
    return value[0] as NotepadTableCellBorderSide;
  }
  return "custom";
}

function stringAttribute(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function paragraphBorderStyleAttribute(value: unknown): NotepadParagraphBorderStyle | null {
  return value === "none" || value === "solid" || value === "double" ? value : null;
}
