/**
 * Platform-owned Notepad document and collaboration contracts.
 *
 * The document tree is deliberately ProseMirror-compatible, while node names,
 * attributes and validation remain governed by this module rather than by an
 * editor package release.
 */

export { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "./notepad_resource.js";
export const NOTEPAD_DOCUMENT_CONTENT_KIND = "foundry.notepad.document";
export const NOTEPAD_DOCUMENT_CONTENT_VERSION = 3;
export const NOTEPAD_EDITOR_SCHEMA_VERSION = 58;
export const NOTEPAD_COLLABORATION_PROTOCOL_VERSION = 1;
export const NOTEPAD_ROOT_SECTION_ID = "root";

export const NOTEPAD_PAGE_SIZES = [
  "A3", "A4", "A5", "B4Jis", "B5Jis", "Letter", "Legal", "Executive", "Custom"
] as const;
export type NotepadPageSize = typeof NOTEPAD_PAGE_SIZES[number];
export type NotepadPageOrientation = "portrait" | "landscape";

export interface NotepadPageSetup {
  pageSize: NotepadPageSize;
  orientation: NotepadPageOrientation;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  columnLayout?: NotepadColumnLayout;
  pageDecoration?: NotepadPageDecoration;
  pageNumbering?: NotepadPageNumbering;
  lineNumbering?: NotepadLineNumbering;
  watermark?: NotepadWatermark;
  mirrorMargins?: boolean;
  gutterMm?: number;
  customWidthMm?: number;
  customHeightMm?: number;
  headerDistanceMm?: number;
  footerDistanceMm?: number;
}

export interface NotepadPageDimensionsMm {
  widthMm: number;
  heightMm: number;
}

export interface NotepadEffectiveHorizontalMargins {
  leftMm: number;
  rightMm: number;
  insideMm: number;
  outsideMm: number;
  gutterMm: number;
}

export const NOTEPAD_WATERMARK_LAYOUTS = ["diagonal", "horizontal"] as const;
export const NOTEPAD_WATERMARK_COLORS = ["#5f6b7c", "#1f5f99", "#b83232"] as const;
export type NotepadWatermarkLayout = typeof NOTEPAD_WATERMARK_LAYOUTS[number];
export type NotepadWatermarkColor = typeof NOTEPAD_WATERMARK_COLORS[number];

export interface NotepadWatermark {
  text: string;
  layout: NotepadWatermarkLayout;
  color: NotepadWatermarkColor;
  fontSizePt: number;
  opacity: number;
}

export const NOTEPAD_PAGE_NUMBER_FORMATS = ["decimal", "lowerRoman", "upperRoman", "cjk"] as const;
export type NotepadPageNumberFormat = typeof NOTEPAD_PAGE_NUMBER_FORMATS[number];

export interface NotepadPageNumbering {
  format: NotepadPageNumberFormat;
  startAt: number;
  restart: boolean;
}

export const NOTEPAD_LINE_NUMBER_MODES = ["none", "continuous", "restartPage", "restartSection"] as const;
export type NotepadLineNumberMode = typeof NOTEPAD_LINE_NUMBER_MODES[number];

export interface NotepadLineNumbering {
  mode: NotepadLineNumberMode;
  startAt: number;
  countBy: number;
  distanceMm: number;
}

export const NOTEPAD_PAGE_BACKGROUND_COLORS = ["#ffffff", "#f7f9fb", "#fffdf3", "#f3f8ff"] as const;
export const NOTEPAD_PAGE_BORDER_COLORS = ["#20252b", "#5f6b7c", "#1f5f99", "#d9822b"] as const;

export type NotepadPageBackgroundColor = typeof NOTEPAD_PAGE_BACKGROUND_COLORS[number];
export type NotepadPageBorderColor = typeof NOTEPAD_PAGE_BORDER_COLORS[number];
export type NotepadPageBorderStyle = "solid" | "double";

export interface NotepadPageDecoration {
  backgroundColor: NotepadPageBackgroundColor;
  borderStyle?: NotepadPageBorderStyle | null;
  borderColor?: NotepadPageBorderColor | null;
  borderWidthPt?: number | null;
  borderOffsetMm?: number | null;
}

export interface NotepadColumnLayout {
  count: 1 | 2 | 3;
  gapMm: number;
  separator: boolean;
  widthsPct?: number[];
}

export interface NotepadDocumentMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export const NOTEPAD_FONT_FAMILIES = [
  "ibmPlexSans", "microsoftYaHei", "simsun", "arial", "timesNewRoman"
] as const;

export type NotepadFontFamily = typeof NOTEPAD_FONT_FAMILIES[number];

export type NotepadBaselinePosition = "superscript" | "subscript";
export type NotepadCharacterCase = "uppercase" | "smallCaps";
export const NOTEPAD_TEXT_EMPHASIS_STYLES = ["dot", "circle", "sesame"] as const;
export const NOTEPAD_TEXT_EMPHASIS_POSITIONS = ["over", "under"] as const;
export type NotepadTextEmphasisStyle = typeof NOTEPAD_TEXT_EMPHASIS_STYLES[number];
export type NotepadTextEmphasisPosition = typeof NOTEPAD_TEXT_EMPHASIS_POSITIONS[number];
export const NOTEPAD_FONT_KERNING_MODES = ["auto", "normal", "none"] as const;
export const NOTEPAD_FONT_LIGATURE_MODES = ["common", "none"] as const;
export type NotepadFontKerningMode = typeof NOTEPAD_FONT_KERNING_MODES[number];
export type NotepadFontLigatureMode = typeof NOTEPAD_FONT_LIGATURE_MODES[number];
export const NOTEPAD_NUMERIC_SPACING_MODES = ["proportional", "tabular"] as const;
export const NOTEPAD_NUMERIC_FIGURE_MODES = ["lining", "oldstyle"] as const;
export type NotepadNumericSpacingMode = typeof NOTEPAD_NUMERIC_SPACING_MODES[number];
export type NotepadNumericFigureMode = typeof NOTEPAD_NUMERIC_FIGURE_MODES[number];
export const NOTEPAD_NUMERIC_FRACTION_MODES = ["diagonal", "stacked"] as const;
export type NotepadNumericFractionMode = typeof NOTEPAD_NUMERIC_FRACTION_MODES[number];
export const NOTEPAD_UNDERLINE_STYLES = ["single", "double", "dotted", "dashed", "wavy"] as const;
export type NotepadUnderlineStyle = typeof NOTEPAD_UNDERLINE_STYLES[number];

export interface NotepadUnderlineAttributes {
  underlineStyle?: NotepadUnderlineStyle | null;
  underlineColor?: string | null;
}

export const NOTEPAD_STRIKE_STYLES = ["single", "double"] as const;
export type NotepadStrikeStyle = typeof NOTEPAD_STRIKE_STYLES[number];

export interface NotepadStrikeAttributes {
  strikeStyle?: NotepadStrikeStyle | null;
  strikeColor?: string | null;
}
export const NOTEPAD_TEXT_LANGUAGES = ["zh-CN", "zh-HK", "en-US", "ja-JP", "de-DE"] as const;
export type NotepadTextLanguage = typeof NOTEPAD_TEXT_LANGUAGES[number];

export interface NotepadTextStyleAttributes {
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
}

export const NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES = [
  "lineSpacing", "lineSpacingMode", "exactLineSpacingPt", "paragraphDirection", "justificationMode", "lastLineAlignment", "compactSpacing", "spaceBeforePt", "spaceAfterPt", "leftIndentMm", "rightIndentMm", "firstLineIndentMm", "tabIntervalMm", "tabStops"
] as const;

export type NotepadParagraphFormatAttributeName = typeof NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES[number];

export const NOTEPAD_TAB_STOP_ALIGNMENTS = ["left", "center", "right", "decimal"] as const;
export type NotepadTabStopAlignment = typeof NOTEPAD_TAB_STOP_ALIGNMENTS[number];

export const NOTEPAD_TAB_STOP_LEADERS = ["none", "dots", "dashes", "line"] as const;
export type NotepadTabStopLeader = typeof NOTEPAD_TAB_STOP_LEADERS[number];

export interface NotepadTabStop {
  positionMm: number;
  alignment: NotepadTabStopAlignment;
  leader: NotepadTabStopLeader;
}

export interface NotepadParagraphFormatAttributes {
  lineSpacing?: number | null;
  lineSpacingMode?: "multiple" | "exact" | null;
  exactLineSpacingPt?: number | null;
  paragraphDirection?: "ltr" | "rtl" | null;
  justificationMode?: "auto" | "interWord" | "interCharacter" | null;
  lastLineAlignment?: "auto" | "left" | "center" | "right" | "justify" | null;
  compactSpacing?: boolean | null;
  spaceBeforePt?: number | null;
  spaceAfterPt?: number | null;
  leftIndentMm?: number | null;
  rightIndentMm?: number | null;
  firstLineIndentMm?: number | null;
  tabIntervalMm?: number | null;
  tabStops?: readonly NotepadTabStop[] | null;
}

export const NOTEPAD_DROP_CAP_MODES = ["dropped", "inMargin"] as const;
export type NotepadDropCapMode = typeof NOTEPAD_DROP_CAP_MODES[number];

export interface NotepadDropCapAttributes {
  dropCapMode?: NotepadDropCapMode | null;
  dropCapLines?: number | null;
}

export const NOTEPAD_LINE_BREAK_MODES = ["standard", "keepWords", "breakAnywhere"] as const;
export const NOTEPAD_HYPHENATION_MODES = ["none", "auto"] as const;
export const NOTEPAD_TEXT_WRAP_STYLES = ["auto", "balance", "pretty", "stable"] as const;
export const NOTEPAD_CJK_PUNCTUATION_SPACING_MODES = ["normal", "trimStart", "spaceAll"] as const;
export const NOTEPAD_CJK_TEXT_AUTOSPACE_MODES = ["normal", "none"] as const;
export const NOTEPAD_CJK_LINE_BREAK_RULES = ["auto", "loose", "normal", "strict"] as const;
export type NotepadLineBreakMode = typeof NOTEPAD_LINE_BREAK_MODES[number];
export type NotepadHyphenationMode = typeof NOTEPAD_HYPHENATION_MODES[number];
export type NotepadTextWrapStyle = typeof NOTEPAD_TEXT_WRAP_STYLES[number];
export type NotepadCjkPunctuationSpacingMode = typeof NOTEPAD_CJK_PUNCTUATION_SPACING_MODES[number];
export type NotepadCjkTextAutospaceMode = typeof NOTEPAD_CJK_TEXT_AUTOSPACE_MODES[number];
export type NotepadCjkLineBreakRule = typeof NOTEPAD_CJK_LINE_BREAK_RULES[number];

export interface NotepadTextFlowAttributes {
  lineBreakMode?: NotepadLineBreakMode | null;
  hyphenation?: NotepadHyphenationMode | null;
  textWrapStyle?: NotepadTextWrapStyle | null;
  cjkPunctuationSpacing?: NotepadCjkPunctuationSpacingMode | null;
  cjkTextAutospace?: NotepadCjkTextAutospaceMode | null;
  cjkLineBreakRule?: NotepadCjkLineBreakRule | null;
}

export const NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES = [
  "paragraphBackgroundColor", "paragraphBorderStyle", "paragraphBorderColor", "paragraphBorderWidthPt", "paragraphPaddingPt"
] as const;

export type NotepadParagraphBorderStyle = "none" | "solid" | "double";

export interface NotepadParagraphDecorationAttributes {
  paragraphBackgroundColor?: string | null;
  paragraphBorderStyle?: NotepadParagraphBorderStyle | null;
  paragraphBorderColor?: string | null;
  paragraphBorderWidthPt?: number | null;
  paragraphPaddingPt?: number | null;
}

export const NOTEPAD_PARAGRAPH_STYLES = [
  "normal", "bodyText", "bodyFirstLine", "title", "subtitle", "heading1", "heading2", "heading3", "quote", "caption"
] as const;

export type NotepadParagraphStyle = typeof NOTEPAD_PARAGRAPH_STYLES[number];

export const NOTEPAD_BULLET_LIST_STYLES = ["disc", "circle", "square", "dash"] as const;
export const NOTEPAD_NUMBERING_STYLES = [
  "decimal", "lowerAlpha", "upperAlpha", "lowerRoman", "upperRoman", "cjkIdeographic"
] as const;

export type NotepadBulletListStyle = typeof NOTEPAD_BULLET_LIST_STYLES[number];
export type NotepadNumberingStyle = typeof NOTEPAD_NUMBERING_STYLES[number];
export type NotepadListStyle = NotepadBulletListStyle | NotepadNumberingStyle;

export const NOTEPAD_TABLE_STYLES = ["plainGrid", "headerAccent", "bandedRows"] as const;
export const NOTEPAD_TABLE_LAYOUT_MODES = ["auto", "fixed"] as const;
export const NOTEPAD_TABLE_ALIGNMENTS = ["left", "center", "right"] as const;
export const NOTEPAD_TABLE_CELL_VERTICAL_ALIGNMENTS = ["top", "middle", "bottom"] as const;
export const NOTEPAD_TABLE_CELL_HORIZONTAL_ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export const NOTEPAD_TABLE_CELL_TEXT_DIRECTIONS = ["horizontal", "verticalRl", "verticalLr"] as const;
export const NOTEPAD_TABLE_CELL_BORDER_STYLES = ["none", "solid", "double", "dashed", "dotted"] as const;
export const NOTEPAD_TABLE_CELL_BORDER_SIDES = ["top", "right", "bottom", "left"] as const;

export type NotepadTableStyle = typeof NOTEPAD_TABLE_STYLES[number];
export type NotepadTableLayoutMode = typeof NOTEPAD_TABLE_LAYOUT_MODES[number];
export type NotepadTableAlignment = typeof NOTEPAD_TABLE_ALIGNMENTS[number];
export type NotepadTableCellVerticalAlignment = typeof NOTEPAD_TABLE_CELL_VERTICAL_ALIGNMENTS[number];
export type NotepadTableCellHorizontalAlignment = typeof NOTEPAD_TABLE_CELL_HORIZONTAL_ALIGNMENTS[number];
export type NotepadTableCellTextDirection = typeof NOTEPAD_TABLE_CELL_TEXT_DIRECTIONS[number];
export type NotepadTableCellBorderStyle = typeof NOTEPAD_TABLE_CELL_BORDER_STYLES[number];
export type NotepadTableCellBorderSide = typeof NOTEPAD_TABLE_CELL_BORDER_SIDES[number];

export interface NotepadTableFormatAttributes {
  tableStyle?: NotepadTableStyle | null;
  layoutMode?: NotepadTableLayoutMode | null;
  widthPct?: number | null;
  alignment?: NotepadTableAlignment | null;
  leftIndentMm?: number | null;
  cellSpacingPt?: number | null;
  repeatHeaderRows?: boolean | null;
  allowRowBreakAcrossPages?: boolean | null;
}

export interface NotepadTableCellFormatAttributes {
  align?: NotepadTableCellHorizontalAlignment | null;
  wrapText?: boolean | null;
  verticalAlign?: NotepadTableCellVerticalAlignment | null;
  textDirection?: NotepadTableCellTextDirection | null;
  borderStyle?: NotepadTableCellBorderStyle | null;
  borderColor?: string | null;
  borderWidthPt?: number | null;
  borderSides?: NotepadTableCellBorderSide[] | null;
  backgroundColor?: string | null;
  paddingTopPt?: number | null;
  paddingRightPt?: number | null;
  paddingBottomPt?: number | null;
  paddingLeftPt?: number | null;
}

export interface NotepadTableRowFormatAttributes {
  minimumHeightPt?: number | null;
}

export interface NotepadTableOfContentsEntry {
  targetNodeId: string;
  title: string;
  level: 1 | 2 | 3;
  pageNumber?: number | null;
}

export interface NotepadTableOfContentsAttributes {
  title: string;
  maxLevel: 1 | 2 | 3;
  includePageNumbers: boolean;
  entries: NotepadTableOfContentsEntry[];
}

export const NOTEPAD_CROSS_REFERENCE_DISPLAY_MODES = ["title", "pageNumber", "titleAndPage"] as const;
export const NOTEPAD_CROSS_REFERENCE_TARGET_STATUSES = ["resolved", "missing"] as const;
export type NotepadCrossReferenceDisplayMode = typeof NOTEPAD_CROSS_REFERENCE_DISPLAY_MODES[number];
export type NotepadCrossReferenceTargetStatus = typeof NOTEPAD_CROSS_REFERENCE_TARGET_STATUSES[number];

export interface NotepadBookmarkAttributes {
  name: string;
}

export interface NotepadCrossReferenceAttributes {
  targetNodeId: string;
  displayMode: NotepadCrossReferenceDisplayMode;
  resolvedText: string;
  fallbackText: string;
  targetStatus: NotepadCrossReferenceTargetStatus;
}

export const NOTEPAD_NOTE_KINDS = ["footnote", "endnote"] as const;
export type NotepadNoteKind = typeof NOTEPAD_NOTE_KINDS[number];

export interface NotepadNoteReferenceAttributes {
  noteId: string;
  noteKind: NotepadNoteKind;
  number: number;
  noteText: string;
}

export const NOTEPAD_CAPTION_KINDS = ["figure", "table", "equation"] as const;
export type NotepadCaptionKind = typeof NOTEPAD_CAPTION_KINDS[number];

export interface NotepadCaptionAttributes {
  captionKind: NotepadCaptionKind;
  number: number;
}

export interface NotepadCaptionIndexEntry {
  targetNodeId: string;
  number: number;
  title: string;
  pageNumber?: number | null;
}

export interface NotepadCaptionIndexAttributes {
  captionKind: NotepadCaptionKind;
  title: string;
  entries: NotepadCaptionIndexEntry[];
}

export const NOTEPAD_CITATION_STYLES = ["numeric", "authorYear"] as const;
export type NotepadCitationStyle = typeof NOTEPAD_CITATION_STYLES[number];

export interface NotepadCitationSource {
  sourceId: string;
  title: string;
  authors: string[];
  year?: number | null;
  publisher?: string | null;
  url?: string | null;
}

export interface NotepadCitationAttributes {
  sourceId: string;
  citationStyle: NotepadCitationStyle;
  locator?: string | null;
  resolvedText: string;
  sourceStatus: "resolved" | "missing";
}

export interface NotepadBibliographyEntry {
  sourceId: string;
  formattedText: string;
}

export interface NotepadBibliographyAttributes {
  title: string;
  citationStyle: NotepadCitationStyle;
  entries: NotepadBibliographyEntry[];
}

export type NotepadCommentStatus = "open" | "resolved";

export interface NotepadCommentReply {
  replyId: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface NotepadCommentThread {
  threadId: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  status: NotepadCommentStatus;
  resolvedAt?: string | null;
  replies: NotepadCommentReply[];
}

export interface NotepadCommentAnchorAttributes {
  threadId: string;
}

export type NotepadTrackedChangeKind = "replacement" | "insertion" | "deletion";
export type NotepadTrackedChangeStatus = "pending" | "accepted" | "rejected";

export interface NotepadTrackedChangeRecord {
  changeId: string;
  kind: NotepadTrackedChangeKind;
  authorId: string;
  authorName: string;
  createdAt: string;
  status: NotepadTrackedChangeStatus;
  decidedAt?: string | null;
  originalText: string;
  replacementText: string;
}

export interface NotepadTrackedChangeMarkAttributes {
  changeId: string;
}

export const NOTEPAD_HEADING_NUMBERING_STYLES = ["decimal", "cjk"] as const;
export type NotepadHeadingNumberingStyle = typeof NOTEPAD_HEADING_NUMBERING_STYLES[number];

export interface NotepadHeadingNumberingConfig {
  enabled: boolean;
  style: NotepadHeadingNumberingStyle;
  maxLevel: 1 | 2 | 3;
}

export interface NotepadDocumentNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: NotepadDocumentNode[];
  marks?: NotepadDocumentMark[];
  text?: string;
}

export const NOTEPAD_PAGE_FIELD_KINDS = ["pageNumber", "pageCount"] as const;
export type NotepadPageFieldKind = typeof NOTEPAD_PAGE_FIELD_KINDS[number];

export interface NotepadPageFieldAttributes {
  fieldKind: NotepadPageFieldKind;
}

export interface NotepadRubyAttributes {
  annotation: string;
}

export const NOTEPAD_IMAGE_WRAP_STYLES = ["inline", "square", "topBottom"] as const;
export const NOTEPAD_IMAGE_ALIGNMENTS = ["left", "center", "right"] as const;
export const NOTEPAD_IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type NotepadImageWrapStyle = typeof NOTEPAD_IMAGE_WRAP_STYLES[number];
export type NotepadImageAlignment = typeof NOTEPAD_IMAGE_ALIGNMENTS[number];
export type NotepadImageMimeType = typeof NOTEPAD_IMAGE_MIME_TYPES[number];

export interface NotepadImageAttributes {
  src: string;
  assetResourceId: string;
  assetFileId: string;
  fileName: string;
  mimeType: NotepadImageMimeType;
  alt: string;
  title?: string | null;
  widthMm: number;
  wrapStyle: NotepadImageWrapStyle;
  alignment: NotepadImageAlignment;
}

export const NOTEPAD_DOCUMENT_NODE_NAMES = [
  "doc", "paragraph", "heading", "blockquote", "codeBlock", "bulletList",
  "orderedList", "listItem", "horizontalRule", "pageBreak", "columnBreak", "sectionBreak", "hardBreak", "text", "table",
  "tableRow", "tableHeader", "tableCell", "tableOfContents", "captionIndex", "bibliography", "caption", "bookmark", "crossReference", "citation", "noteReference", "pageField", "ruby", "image", "foundryWidget"
] as const;

export const NOTEPAD_DOCUMENT_MARK_NAMES = [
  "bold", "italic", "underline", "strike", "code", "link", "highlight", "textStyle", "commentAnchor", "trackedInsertion", "trackedDeletion"
] as const;

export type NotepadDocumentNodeName = typeof NOTEPAD_DOCUMENT_NODE_NAMES[number];
export type NotepadDocumentMarkName = typeof NOTEPAD_DOCUMENT_MARK_NAMES[number];

/**
 * Serializable platform schema manifest. Runtime packages compare their editor
 * schema against this contract so an editor dependency upgrade cannot silently
 * widen the persisted Notepad format.
 */
export const NOTEPAD_DOCUMENT_SCHEMA_MANIFEST = {
  editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
  nodes: {
    doc: ["citationSources", "commentThreads", "trackedChanges", "headingNumbering"],
    paragraph: ["nodeId", "textAlign", "paragraphStyle", "keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore", "dropCapMode", "dropCapLines", "lineBreakMode", "hyphenation", "textWrapStyle", "cjkPunctuationSpacing", "cjkTextAutospace", "cjkLineBreakRule", ...NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES, ...NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES],
    heading: ["nodeId", "textAlign", "level", "paragraphStyle", "outlineNumber", "keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore", "lineBreakMode", "hyphenation", "textWrapStyle", "cjkPunctuationSpacing", "cjkTextAutospace", "cjkLineBreakRule", ...NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES, ...NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES],
    blockquote: ["nodeId"],
    codeBlock: ["nodeId", "language"],
    bulletList: ["nodeId", "bulletStyle", "keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore", ...NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES],
    orderedList: ["nodeId", "start", "type", "numberingStyle", "multilevel", "keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore", ...NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES],
    listItem: ["nodeId"],
    horizontalRule: ["nodeId"],
    pageBreak: ["nodeId"],
    columnBreak: ["nodeId"],
    sectionBreak: ["nodeId", "breakType", "sectionId"],
    hardBreak: [],
    text: [],
    table: ["nodeId", "tableStyle", "layoutMode", "widthPct", "alignment", "leftIndentMm", "cellSpacingPt", "repeatHeaderRows", "allowRowBreakAcrossPages"],
    tableRow: ["nodeId", "minimumHeightPt"],
    tableHeader: ["nodeId", "colspan", "rowspan", "colwidth", "align", "wrapText", "verticalAlign", "textDirection", "backgroundColor", "borderStyle", "borderColor", "borderWidthPt", "borderSides", "paddingTopPt", "paddingRightPt", "paddingBottomPt", "paddingLeftPt"],
    tableCell: ["nodeId", "colspan", "rowspan", "colwidth", "align", "wrapText", "verticalAlign", "textDirection", "backgroundColor", "borderStyle", "borderColor", "borderWidthPt", "borderSides", "paddingTopPt", "paddingRightPt", "paddingBottomPt", "paddingLeftPt"],
    tableOfContents: ["nodeId", "title", "maxLevel", "includePageNumbers", "entries"],
    captionIndex: ["nodeId", "captionKind", "title", "entries"],
    bibliography: ["nodeId", "title", "citationStyle", "entries"],
    caption: ["nodeId", "captionKind", "number"],
    bookmark: ["nodeId", "name"],
    crossReference: ["nodeId", "targetNodeId", "displayMode", "resolvedText", "fallbackText", "targetStatus"],
    citation: ["nodeId", "sourceId", "citationStyle", "locator", "resolvedText", "sourceStatus"],
    noteReference: ["nodeId", "noteId", "noteKind", "number", "noteText"],
    pageField: ["nodeId", "fieldKind"],
    ruby: ["nodeId", "annotation"],
    image: ["nodeId", "src", "assetResourceId", "assetFileId", "fileName", "mimeType", "alt", "title", "widthMm", "wrapStyle", "alignment"],
    foundryWidget: ["nodeId", "widgetType", "title", "resourceRid"]
  },
  marks: {
    bold: [],
    italic: [],
    underline: ["underlineStyle", "underlineColor"],
    strike: ["strikeStyle", "strikeColor"],
    code: [],
    link: ["href", "target", "rel", "class", "title"],
    highlight: ["color"],
    textStyle: [
      "fontFamily", "fontSizePt", "color", "letterSpacingPt", "horizontalScalePercent",
      "baselinePosition", "characterCase", "language", "emphasisStyle", "emphasisPosition", "fontKerning", "fontLigatures", "numericSpacing", "numericFigure", "numericFraction", "slashedZero"
    ],
    commentAnchor: ["threadId"],
    trackedInsertion: ["changeId"],
    trackedDeletion: ["changeId"]
  }
} as const;

export interface NotepadDocumentContentEnvelope {
  kind: typeof NOTEPAD_DOCUMENT_CONTENT_KIND;
  version: typeof NOTEPAD_DOCUMENT_CONTENT_VERSION;
  editorSchemaVersion: typeof NOTEPAD_EDITOR_SCHEMA_VERSION;
  collaborationProtocolVersion: typeof NOTEPAD_COLLABORATION_PROTOCOL_VERSION;
  pageSetup: NotepadPageSetup;
  pageRegionOptions: NotepadPageRegionOptions;
  header: NotepadDocumentNode;
  firstPageHeader: NotepadDocumentNode;
  evenPageHeader: NotepadDocumentNode;
  document: NotepadDocumentNode;
  footer: NotepadDocumentNode;
  firstPageFooter: NotepadDocumentNode;
  evenPageFooter: NotepadDocumentNode;
  sectionOverrides: NotepadSectionOverride[];
}

export interface NotepadSectionOverride {
  sectionId: string;
  pageSetup?: NotepadPageSetup;
  pageRegionOptions?: NotepadPageRegionOptions;
  header?: NotepadDocumentNode;
  firstPageHeader?: NotepadDocumentNode;
  evenPageHeader?: NotepadDocumentNode;
  footer?: NotepadDocumentNode;
  firstPageFooter?: NotepadDocumentNode;
  evenPageFooter?: NotepadDocumentNode;
}

export type NotepadPageRegion = "header" | "footer";
export type NotepadPageRegionVariant = "default" | "first" | "even";

export interface NotepadPageRegionOptions {
  differentFirstPage: boolean;
  differentOddEven: boolean;
}

export interface NotepadResolvedSectionRegion {
  document: NotepadDocumentNode;
  sourceSectionId: string;
}

export interface NotepadCollaborationRoomId {
  organizationId: string;
  spaceId: string;
  projectId: string;
  documentId: string;
}

export interface NotepadCollaborationSnapshot {
  protocolVersion: typeof NOTEPAD_COLLABORATION_PROTOCOL_VERSION;
  room: NotepadCollaborationRoomId;
  /** Base64-encoded Yjs update. This is authoritative collaboration state. */
  update: string;
  stateVector: string;
  sequence: number;
  storedAt: string;
}

export type NotepadCollaborationAccess = "read" | "write";

export interface NotepadCollaborationSessionDescriptor {
  protocolVersion: typeof NOTEPAD_COLLABORATION_PROTOCOL_VERSION;
  room: NotepadCollaborationRoomId;
  roomName: string;
  websocketPath: string;
  accessToken: string;
  access: NotepadCollaborationAccess;
  expiresAt: string;
}

export function createEmptyNotepadDocumentContent(): NotepadDocumentContentEnvelope {
  return {
    kind: NOTEPAD_DOCUMENT_CONTENT_KIND,
    version: NOTEPAD_DOCUMENT_CONTENT_VERSION,
    editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
    collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    pageSetup: {
      pageSize: "A4",
      orientation: "portrait",
      marginTopMm: 20,
      marginRightMm: 20,
      marginBottomMm: 20,
      marginLeftMm: 20,
      headerDistanceMm: 12.7,
      footerDistanceMm: 12.7,
      columnLayout: defaultNotepadColumnLayout(),
      pageDecoration: defaultNotepadPageDecoration()
    },
    pageRegionOptions: defaultNotepadPageRegionOptions(),
    header: emptyNotepadRegion("header-paragraph-1"),
    firstPageHeader: emptyNotepadRegion("first-page-header-paragraph-1"),
    evenPageHeader: emptyNotepadRegion("even-page-header-paragraph-1"),
    document: {
      type: "doc",
      attrs: {
        citationSources: [],
        commentThreads: [],
        trackedChanges: [],
        headingNumbering: defaultNotepadHeadingNumberingConfig()
      },
      content: [{ type: "paragraph", attrs: { nodeId: "paragraph-1" } }]
    },
    footer: emptyNotepadRegion("footer-paragraph-1"),
    firstPageFooter: emptyNotepadRegion("first-page-footer-paragraph-1"),
    evenPageFooter: emptyNotepadRegion("even-page-footer-paragraph-1"),
    sectionOverrides: []
  };
}

export function isNotepadDocumentContentEnvelope(value: unknown): value is NotepadDocumentContentEnvelope {
  if (!isRecord(value)) return false;
  if (value.kind !== NOTEPAD_DOCUMENT_CONTENT_KIND
    || value.version !== NOTEPAD_DOCUMENT_CONTENT_VERSION
    || value.editorSchemaVersion !== NOTEPAD_EDITOR_SCHEMA_VERSION
    || value.collaborationProtocolVersion !== NOTEPAD_COLLABORATION_PROTOCOL_VERSION
    || !isNotepadPageSetup(value.pageSetup)
    || !isNotepadPageRegionOptions(value.pageRegionOptions)
    || !isStandaloneNotepadDocument(value.header)
    || !isStandaloneNotepadDocument(value.firstPageHeader)
    || !isStandaloneNotepadDocument(value.evenPageHeader)
    || !isStandaloneNotepadDocument(value.document)
    || !isStandaloneNotepadDocument(value.footer)
    || !isStandaloneNotepadDocument(value.firstPageFooter)
    || !isStandaloneNotepadDocument(value.evenPageFooter)) return false;
  const sectionIds = collectSectionIds(value.document);
  if (!sectionIds) return false;
  return isNotepadSectionOverrides(value.sectionOverrides, new Set(sectionIds));
}

export function parseNotepadDocumentContentEnvelope(
  value: unknown
): NotepadDocumentContentEnvelope | null {
  return isNotepadDocumentContentEnvelope(value) ? structuredClone(value) : null;
}

export function notepadCollaborationRoomName(room: NotepadCollaborationRoomId): string {
  return [room.organizationId, room.spaceId, room.projectId, room.documentId]
    .map((segment) => encodeURIComponent(requiredText(segment, "Notepad collaboration room segment")))
    .join("/");
}

export function notepadDocumentPlainText(document: NotepadDocumentNode): string {
  if (!isNotepadDocumentTree(document)) {
    throw new Error("Notepad plain-text projection requires a valid document tree");
  }
  const lines: string[] = [];
  collectNotepadText(document, lines);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function notepadContentPlainText(content: NotepadDocumentContentEnvelope): string {
  if (!isNotepadDocumentContentEnvelope(content)) {
    throw new Error("Notepad plain-text projection requires a valid content envelope");
  }
  const overrideHeaders = content.sectionOverrides.flatMap((section) => [
    section.header,
    section.firstPageHeader,
    section.evenPageHeader
  ].filter((document): document is NotepadDocumentNode => Boolean(document)));
  const overrideFooters = content.sectionOverrides.flatMap((section) => [
    section.footer,
    section.firstPageFooter,
    section.evenPageFooter
  ].filter((document): document is NotepadDocumentNode => Boolean(document)));
  return [
    content.header,
    content.firstPageHeader,
    content.evenPageHeader,
    ...overrideHeaders,
    content.document,
    content.footer,
    content.firstPageFooter,
    content.evenPageFooter,
    ...overrideFooters
  ]
    .map(notepadDocumentPlainText)
    .filter(Boolean)
    .join("\n");
}

export function isNotepadCollaborationSessionDescriptor(
  value: unknown
): value is NotepadCollaborationSessionDescriptor {
  if (!isRecord(value) || !isRoom(value.room)) return false;
  return value.protocolVersion === NOTEPAD_COLLABORATION_PROTOCOL_VERSION
    && value.roomName === notepadCollaborationRoomName(value.room)
    && typeof value.websocketPath === "string"
    && /^\/(?!\/)[^?#]+$/u.test(value.websocketPath)
    && typeof value.accessToken === "string" && Boolean(value.accessToken)
    && (value.access === "read" || value.access === "write")
    && typeof value.expiresAt === "string" && Number.isFinite(Date.parse(value.expiresAt));
}

export function isNotepadPageSetup(value: unknown): value is NotepadPageSetup {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, [
    "pageSize", "orientation", "marginTopMm", "marginRightMm", "marginBottomMm", "marginLeftMm", "columnLayout",
    "pageDecoration", "pageNumbering", "lineNumbering", "watermark", "mirrorMargins", "gutterMm", "customWidthMm", "customHeightMm",
    "headerDistanceMm", "footerDistanceMm"
  ])) return false;
  if (!(NOTEPAD_PAGE_SIZES as readonly unknown[]).includes(value.pageSize)
    || (value.orientation !== "portrait" && value.orientation !== "landscape")) return false;
  const margins = [value.marginTopMm, value.marginRightMm, value.marginBottomMm, value.marginLeftMm];
  if (!margins.every((margin) => typeof margin === "number" && Number.isFinite(margin) && margin >= 0)) return false;
  const customPaper = value.pageSize === "Custom";
  if (customPaper) {
    if (!isCustomPaperDimension(value.customWidthMm) || !isCustomPaperDimension(value.customHeightMm)) return false;
  } else if ([value.customWidthMm, value.customHeightMm].some((dimension) => dimension !== undefined && dimension !== null)) {
    return false;
  }
  const pageSize = notepadPageDimensionsMm({
    pageSize: value.pageSize as NotepadPageSize,
    orientation: value.orientation as NotepadPageOrientation,
    customWidthMm: typeof value.customWidthMm === "number" ? value.customWidthMm : undefined,
    customHeightMm: typeof value.customHeightMm === "number" ? value.customHeightMm : undefined
  });
  const gutterMm = value.gutterMm === undefined ? 0 : Number(value.gutterMm);
  const pageRegionDistances = [value.headerDistanceMm, value.footerDistanceMm];
  return (value.mirrorMargins === undefined || typeof value.mirrorMargins === "boolean")
    && (value.gutterMm === undefined || (Number.isFinite(gutterMm) && gutterMm >= 0 && gutterMm <= 30 && gutterMm * 2 % 1 === 0))
    && Number(value.marginLeftMm) + Number(value.marginRightMm) + gutterMm < pageSize.widthMm - 20
    && Number(value.marginTopMm) + Number(value.marginBottomMm) < pageSize.heightMm - 20
    && pageRegionDistances.every((distance) => distance === undefined || (
      typeof distance === "number" && Number.isFinite(distance)
      && distance >= 0 && distance <= 50
      && Math.abs(distance * 10 - Math.round(distance * 10)) < 1e-9
    ))
    && (value.columnLayout === undefined || isNotepadColumnLayout(value.columnLayout))
    && (value.pageDecoration === undefined || isNotepadPageDecoration(value.pageDecoration))
    && (value.pageNumbering === undefined || isNotepadPageNumbering(value.pageNumbering))
    && (value.lineNumbering === undefined || isNotepadLineNumbering(value.lineNumbering))
    && (value.watermark === undefined || isNotepadWatermark(value.watermark));
}

export function notepadPageDimensionsMm(
  pageSetup: Pick<NotepadPageSetup, "pageSize" | "orientation" | "customWidthMm" | "customHeightMm">
): NotepadPageDimensionsMm {
  const standard: Record<Exclude<NotepadPageSize, "Custom">, NotepadPageDimensionsMm> = {
    A3: { widthMm: 297, heightMm: 420 },
    A4: { widthMm: 210, heightMm: 297 },
    A5: { widthMm: 148, heightMm: 210 },
    B4Jis: { widthMm: 257, heightMm: 364 },
    B5Jis: { widthMm: 182, heightMm: 257 },
    Letter: { widthMm: 215.9, heightMm: 279.4 },
    Legal: { widthMm: 215.9, heightMm: 355.6 },
    Executive: { widthMm: 184.15, heightMm: 266.7 }
  };
  const size = pageSetup.pageSize === "Custom"
    ? {
        widthMm: requiredCustomPaperDimension(pageSetup.customWidthMm, "width"),
        heightMm: requiredCustomPaperDimension(pageSetup.customHeightMm, "height")
      }
    : standard[pageSetup.pageSize];
  return pageSetup.orientation === "portrait"
    ? { ...size }
    : { widthMm: size.heightMm, heightMm: size.widthMm };
}

function isCustomPaperDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
    && value >= 100 && value <= 1_000
    && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9;
}

function requiredCustomPaperDimension(value: unknown, axis: "width" | "height"): number {
  if (!isCustomPaperDimension(value)) throw new Error(`Custom Notepad paper ${axis} must be 100-1000 mm`);
  return value;
}

export function resolveNotepadEffectiveHorizontalMargins(
  pageSetup: NotepadPageSetup,
  pageIndex: number
): NotepadEffectiveHorizontalMargins {
  const gutterMm = pageSetup.gutterMm ?? 0;
  const mirror = pageSetup.mirrorMargins === true;
  const evenPage = (pageIndex + 1) % 2 === 0;
  const insideMm = pageSetup.marginLeftMm + gutterMm;
  const outsideMm = pageSetup.marginRightMm;
  if (mirror && evenPage) {
    return { leftMm: outsideMm, rightMm: insideMm, insideMm, outsideMm, gutterMm };
  }
  return { leftMm: insideMm, rightMm: outsideMm, insideMm, outsideMm, gutterMm };
}

export function isNotepadWatermark(value: unknown): value is NotepadWatermark {
  return isRecord(value)
    && hasOnlyKeys(value, ["text", "layout", "color", "fontSizePt", "opacity"])
    && typeof value.text === "string" && Boolean(value.text.trim()) && value.text.length <= 80
    && !/[\u0000-\u001f\u007f]/u.test(value.text)
    && (NOTEPAD_WATERMARK_LAYOUTS as readonly unknown[]).includes(value.layout)
    && (NOTEPAD_WATERMARK_COLORS as readonly unknown[]).includes(value.color)
    && Number.isInteger(value.fontSizePt) && Number(value.fontSizePt) >= 24 && Number(value.fontSizePt) <= 72
    && Number(value.fontSizePt) % 2 === 0
    && typeof value.opacity === "number" && Number.isFinite(value.opacity)
    && Number(value.opacity) >= 0.05 && Number(value.opacity) <= 0.3
    && Math.abs(Number(value.opacity) * 20 - Math.round(Number(value.opacity) * 20)) < 1e-9;
}

export function defaultNotepadPageNumbering(): NotepadPageNumbering {
  return { format: "decimal", startAt: 1, restart: false };
}

export function resolveNotepadPageNumbering(pageSetup: NotepadPageSetup): NotepadPageNumbering {
  return pageSetup.pageNumbering ?? defaultNotepadPageNumbering();
}

export function isNotepadPageNumbering(value: unknown): value is NotepadPageNumbering {
  return isRecord(value)
    && hasOnlyKeys(value, ["format", "startAt", "restart"])
    && (NOTEPAD_PAGE_NUMBER_FORMATS as readonly unknown[]).includes(value.format)
    && Number.isInteger(value.startAt) && Number(value.startAt) >= 1 && Number(value.startAt) <= 9_999
    && typeof value.restart === "boolean";
}

export function defaultNotepadLineNumbering(): NotepadLineNumbering {
  return { mode: "none", startAt: 1, countBy: 1, distanceMm: 5 };
}

export function resolveNotepadLineNumbering(pageSetup: NotepadPageSetup): NotepadLineNumbering {
  return pageSetup.lineNumbering ?? defaultNotepadLineNumbering();
}

export function isNotepadLineNumbering(value: unknown): value is NotepadLineNumbering {
  return isRecord(value)
    && hasOnlyKeys(value, ["mode", "startAt", "countBy", "distanceMm"])
    && (NOTEPAD_LINE_NUMBER_MODES as readonly unknown[]).includes(value.mode)
    && Number.isInteger(value.startAt) && Number(value.startAt) >= 1 && Number(value.startAt) <= 9_999
    && Number.isInteger(value.countBy) && Number(value.countBy) >= 1 && Number(value.countBy) <= 100
    && typeof value.distanceMm === "number" && Number.isFinite(value.distanceMm)
    && Number(value.distanceMm) >= 0 && Number(value.distanceMm) <= 20
    && Math.abs(Number(value.distanceMm) * 2 - Math.round(Number(value.distanceMm) * 2)) < 1e-9;
}

export function formatNotepadPageNumber(value: number, format: NotepadPageNumberFormat): string {
  if (!Number.isInteger(value) || value < 1) return String(value);
  if (format === "lowerRoman" || format === "upperRoman") {
    const roman = value <= 3_999 ? romanPageNumber(value) : String(value);
    return format === "lowerRoman" ? roman.toLowerCase() : roman;
  }
  if (format === "cjk") return cjkPageNumber(value);
  return String(value);
}

export function defaultNotepadPageDecoration(): NotepadPageDecoration {
  return { backgroundColor: "#ffffff" };
}

export function resolveNotepadPageDecoration(pageSetup: NotepadPageSetup): NotepadPageDecoration {
  return pageSetup.pageDecoration ?? defaultNotepadPageDecoration();
}

export function isNotepadPageDecoration(value: unknown): value is NotepadPageDecoration {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "backgroundColor", "borderStyle", "borderColor", "borderWidthPt", "borderOffsetMm"
  ])) return false;
  if (!(typeof value.backgroundColor === "string"
    && (NOTEPAD_PAGE_BACKGROUND_COLORS as readonly string[]).includes(value.backgroundColor))) return false;
  const hasBorder = value.borderStyle === "solid" || value.borderStyle === "double";
  if (!hasBorder) {
    return (value.borderStyle === undefined || value.borderStyle === null)
      && [value.borderColor, value.borderWidthPt, value.borderOffsetMm]
        .every((item) => item === undefined || item === null);
  }
  return typeof value.borderColor === "string"
    && (NOTEPAD_PAGE_BORDER_COLORS as readonly string[]).includes(value.borderColor)
    && isOptionalSteppedNumber(value.borderWidthPt, 0.5, 3, 2)
    && value.borderWidthPt !== undefined && value.borderWidthPt !== null
    && isOptionalSteppedNumber(value.borderOffsetMm, 5, 20, 1)
    && value.borderOffsetMm !== undefined && value.borderOffsetMm !== null;
}

export function defaultNotepadColumnLayout(): NotepadColumnLayout {
  return { count: 1, gapMm: 10, separator: false };
}

export function resolveNotepadColumnLayout(pageSetup: NotepadPageSetup): NotepadColumnLayout {
  return pageSetup.columnLayout ?? defaultNotepadColumnLayout();
}

export function resolveNotepadColumnWidthsPercent(columnLayout: NotepadColumnLayout): number[] {
  if (columnLayout.widthsPct) return [...columnLayout.widthsPct];
  if (columnLayout.count === 2) return [50, 50];
  if (columnLayout.count === 3) return [33, 34, 33];
  return [100];
}

export function isNotepadColumnLayout(value: unknown): value is NotepadColumnLayout {
  if (!isRecord(value) || !hasOnlyKeys(value, ["count", "gapMm", "separator", "widthsPct"])) return false;
  if (value.count !== 1 && value.count !== 2 && value.count !== 3) return false;
  if (typeof value.gapMm !== "number" || !Number.isFinite(value.gapMm)
    || value.gapMm < 5 || value.gapMm > 30 || value.gapMm * 2 % 1 !== 0) return false;
  if (typeof value.separator !== "boolean") return false;
  if (value.widthsPct === undefined) return true;
  if (value.count === 1 || !Array.isArray(value.widthsPct) || value.widthsPct.length !== value.count) return false;
  return value.widthsPct.every((width) => Number.isInteger(width) && width >= 15 && width <= 70)
    && value.widthsPct.reduce((sum, width) => sum + Number(width), 0) === 100;
}

export function isNotepadPageRegionOptions(value: unknown): value is NotepadPageRegionOptions {
  return isRecord(value)
    && hasOnlyKeys(value, ["differentFirstPage", "differentOddEven"])
    && typeof value.differentFirstPage === "boolean"
    && typeof value.differentOddEven === "boolean";
}

function isRoom(value: unknown): value is NotepadCollaborationRoomId {
  return isRecord(value)
    && ["organizationId", "spaceId", "projectId", "documentId"]
      .every((key) => typeof value[key] === "string" && Boolean(String(value[key]).trim()));
}

const NOTEPAD_NODE_TYPES = new Set<string>(NOTEPAD_DOCUMENT_NODE_NAMES);
const NOTEPAD_MARK_TYPES = new Set<string>(NOTEPAD_DOCUMENT_MARK_NAMES);
const NOTEPAD_ADDRESSABLE_NODE_TYPES = new Set<string>([
  "paragraph", "heading", "blockquote", "codeBlock", "bulletList", "orderedList",
  "listItem", "horizontalRule", "pageBreak", "columnBreak", "sectionBreak", "table", "tableRow", "tableHeader", "tableCell", "tableOfContents", "captionIndex", "bibliography", "caption", "bookmark", "crossReference", "citation", "noteReference", "pageField", "ruby", "image", "foundryWidget"
]);
const NOTEPAD_BLOCK_NODE_TYPES = new Set<string>([
  "paragraph", "heading", "blockquote", "codeBlock", "bulletList", "orderedList",
  "horizontalRule", "pageBreak", "columnBreak", "sectionBreak", "table", "tableOfContents", "captionIndex", "bibliography", "caption", "foundryWidget"
]);
const NOTEPAD_TEXT_ALIGNMENTS = new Set(["left", "center", "right", "justify"]);
const NOTEPAD_TABLE_CELL_ALIGNMENT_SET = new Set<string>(NOTEPAD_TABLE_CELL_HORIZONTAL_ALIGNMENTS);
const NOTEPAD_ORDERED_LIST_TYPES = new Set(["1", "a", "A", "i", "I"]);
const NOTEPAD_BULLET_LIST_STYLE_SET = new Set<string>(NOTEPAD_BULLET_LIST_STYLES);
const NOTEPAD_NUMBERING_STYLE_SET = new Set<string>(NOTEPAD_NUMBERING_STYLES);
const NOTEPAD_TABLE_STYLE_SET = new Set<string>(NOTEPAD_TABLE_STYLES);
const NOTEPAD_TABLE_LAYOUT_MODE_SET = new Set<string>(NOTEPAD_TABLE_LAYOUT_MODES);
const NOTEPAD_TABLE_ALIGNMENT_SET = new Set<string>(NOTEPAD_TABLE_ALIGNMENTS);
const NOTEPAD_TABLE_CELL_VERTICAL_ALIGNMENT_SET = new Set<string>(NOTEPAD_TABLE_CELL_VERTICAL_ALIGNMENTS);
const NOTEPAD_TABLE_CELL_TEXT_DIRECTION_SET = new Set<string>(NOTEPAD_TABLE_CELL_TEXT_DIRECTIONS);
const NOTEPAD_TABLE_CELL_BORDER_STYLE_SET = new Set<string>(NOTEPAD_TABLE_CELL_BORDER_STYLES);
const NOTEPAD_TABLE_CELL_BORDER_SIDE_SET = new Set<string>(NOTEPAD_TABLE_CELL_BORDER_SIDES);
const NOTEPAD_CROSS_REFERENCE_DISPLAY_MODE_SET = new Set<string>(NOTEPAD_CROSS_REFERENCE_DISPLAY_MODES);
const NOTEPAD_CROSS_REFERENCE_TARGET_STATUS_SET = new Set<string>(NOTEPAD_CROSS_REFERENCE_TARGET_STATUSES);
const NOTEPAD_NOTE_KIND_SET = new Set<string>(NOTEPAD_NOTE_KINDS);
const NOTEPAD_CAPTION_KIND_SET = new Set<string>(NOTEPAD_CAPTION_KINDS);
const NOTEPAD_CITATION_STYLE_SET = new Set<string>(NOTEPAD_CITATION_STYLES);
const NOTEPAD_SIMPLE_MARK_TYPES = new Set(["bold", "italic", "code"]);
const NOTEPAD_SECTION_BREAK_TYPES = new Set(["nextPage", "continuous", "oddPage", "evenPage"]);
const NOTEPAD_FONT_FAMILY_SET = new Set<string>(NOTEPAD_FONT_FAMILIES);

function isNotepadDocument(value: unknown): value is NotepadDocumentNode {
  return isNotepadDocumentNode(value) && value.type === "doc";
}

function emptyNotepadRegion(nodeId: string): NotepadDocumentNode {
  return {
    type: "doc",
    content: [{ type: "paragraph", attrs: { nodeId } }]
  };
}

function defaultNotepadPageRegionOptions(): NotepadPageRegionOptions {
  return { differentFirstPage: false, differentOddEven: false };
}

function isStandaloneNotepadDocument(value: unknown): value is NotepadDocumentNode {
  return validateNotepadDocumentNode(value, 0, new Set())
    && isRecord(value)
    && value.type === "doc";
}

function collectSectionIds(document: NotepadDocumentNode): string[] | null {
  const ids = [NOTEPAD_ROOT_SECTION_ID];
  const seen = new Set(ids);
  let valid = true;
  visitDocumentNodes(document, (node) => {
    if (node.type !== "sectionBreak") return;
    const sectionId = typeof node.attrs?.sectionId === "string" ? node.attrs.sectionId.trim() : "";
    if (!sectionId || sectionId.length > 200 || seen.has(sectionId)) {
      valid = false;
      return;
    }
    seen.add(sectionId);
    ids.push(sectionId);
  });
  return valid ? ids : null;
}

function isNotepadSectionOverrides(value: unknown, sectionIds: ReadonlySet<string>): value is NotepadSectionOverride[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const override of value) {
    if (!isRecord(override) || !hasOnlyKeys(override, [
      "sectionId", "pageSetup", "pageRegionOptions", "header", "firstPageHeader", "evenPageHeader",
      "footer", "firstPageFooter", "evenPageFooter"
    ])) return false;
    const sectionId = typeof override.sectionId === "string" ? override.sectionId.trim() : "";
    if (!sectionId || sectionId === NOTEPAD_ROOT_SECTION_ID || !sectionIds.has(sectionId) || seen.has(sectionId)) return false;
    const hasPageSetup = override.pageSetup !== undefined;
    const hasPageRegionOptions = override.pageRegionOptions !== undefined;
    const regionKeys = [
      "header", "firstPageHeader", "evenPageHeader", "footer", "firstPageFooter", "evenPageFooter"
    ] as const;
    const hasRegion = regionKeys.some((key) => override[key] !== undefined);
    if (!hasPageSetup && !hasPageRegionOptions && !hasRegion) return false;
    if (hasPageSetup && !isNotepadPageSetup(override.pageSetup)) return false;
    if (hasPageRegionOptions && !isNotepadPageRegionOptions(override.pageRegionOptions)) return false;
    if (regionKeys.some((key) => override[key] !== undefined && !isStandaloneNotepadDocument(override[key]))) return false;
    seen.add(sectionId);
  }
  return true;
}

function visitDocumentNodes(node: NotepadDocumentNode, visitor: (node: NotepadDocumentNode) => void): void {
  visitor(node);
  for (const child of node.content ?? []) visitDocumentNodes(child, visitor);
}

export function notepadSectionIds(document: NotepadDocumentNode): string[] {
  if (!isNotepadDocumentTree(document)) {
    throw new Error("Notepad section resolution requires a valid document tree");
  }
  const sectionIds = collectSectionIds(document);
  if (!sectionIds) throw new Error("Notepad section ids must be unique");
  return sectionIds;
}

export function resolveNotepadSectionPageSetup(
  content: NotepadDocumentContentEnvelope,
  sectionId: string
): NotepadPageSetup {
  const ids = notepadSectionIds(content.document);
  const targetIndex = ids.indexOf(sectionId);
  if (targetIndex < 0) throw new Error(`Unknown Notepad section ${sectionId}`);
  let resolved = content.pageSetup;
  const overrides = new Map(content.sectionOverrides.map((override) => [override.sectionId, override]));
  for (let index = 1; index <= targetIndex; index += 1) {
    resolved = overrides.get(ids[index]!)?.pageSetup ?? resolved;
  }
  return structuredClone(resolved);
}

export function resolveNotepadSectionPageRegionOptions(
  content: NotepadDocumentContentEnvelope,
  sectionId: string
): NotepadPageRegionOptions {
  const ids = notepadSectionIds(content.document);
  const targetIndex = ids.indexOf(sectionId);
  if (targetIndex < 0) throw new Error(`Unknown Notepad section ${sectionId}`);
  let resolved = content.pageRegionOptions;
  const overrides = new Map(content.sectionOverrides.map((override) => [override.sectionId, override]));
  for (let index = 1; index <= targetIndex; index += 1) {
    resolved = overrides.get(ids[index]!)?.pageRegionOptions ?? resolved;
  }
  return structuredClone(resolved);
}

export function selectNotepadPageRegionVariant(
  options: NotepadPageRegionOptions,
  pageIndex: number,
  sectionPageIndex: number
): NotepadPageRegionVariant {
  if (options.differentFirstPage && sectionPageIndex === 0) return "first";
  if (options.differentOddEven && (pageIndex + 1) % 2 === 0) return "even";
  return "default";
}

export function notepadPageRegionProperty(
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant = "default"
): "header" | "firstPageHeader" | "evenPageHeader" | "footer" | "firstPageFooter" | "evenPageFooter" {
  if (variant === "first") return region === "header" ? "firstPageHeader" : "firstPageFooter";
  if (variant === "even") return region === "header" ? "evenPageHeader" : "evenPageFooter";
  return region;
}

export function resolveNotepadSectionRegion(
  content: NotepadDocumentContentEnvelope,
  sectionId: string,
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant = "default"
): NotepadResolvedSectionRegion {
  const ids = notepadSectionIds(content.document);
  const targetIndex = ids.indexOf(sectionId);
  if (targetIndex < 0) throw new Error(`Unknown Notepad section ${sectionId}`);
  const property = notepadPageRegionProperty(region, variant);
  let document = content[property];
  let sourceSectionId = NOTEPAD_ROOT_SECTION_ID;
  const overrides = new Map(content.sectionOverrides.map((override) => [override.sectionId, override]));
  for (let index = 1; index <= targetIndex; index += 1) {
    const override = overrides.get(ids[index]!);
    if (override?.[property]) {
      document = override[property];
      sourceSectionId = ids[index]!;
    }
  }
  return { document: structuredClone(document), sourceSectionId };
}

export function pruneNotepadSectionOverrides(
  document: NotepadDocumentNode,
  overrides: readonly NotepadSectionOverride[]
): NotepadSectionOverride[] {
  const sectionIds = new Set(notepadSectionIds(document));
  return structuredClone(overrides.filter((override) => sectionIds.has(override.sectionId)));
}

export function isNotepadDocumentNode(value: unknown, depth = 0): value is NotepadDocumentNode {
  return validateNotepadDocumentNode(value, depth, new Set());
}

export function isNotepadDocumentTree(value: unknown): value is NotepadDocumentNode {
  return isNotepadDocumentNode(value) && value.type === "doc";
}

export function normalizeNotepadDocumentTree(value: unknown): NotepadDocumentNode | null {
  return isNotepadDocumentTree(value) && collectSectionIds(value)
    ? canonicalizeNotepadPaginationRuleDefaults(value)
    : null;
}

function canonicalizeNotepadPaginationRuleDefaults(node: NotepadDocumentNode): NotepadDocumentNode {
  const { attrs: _attrs, content: _content, marks: _marks, ...base } = node;
  const defaults = node.type === "heading"
    ? { keepLinesTogether: true, keepWithNext: true, widowOrphanControl: true, pageBreakBefore: false }
    : node.type === "paragraph" || node.type === "bulletList" || node.type === "orderedList"
      ? { keepLinesTogether: false, keepWithNext: false, widowOrphanControl: true, pageBreakBefore: false }
      : null;
  const attributes = node.attrs ? { ...node.attrs } : undefined;
  if (defaults && attributes) {
    for (const [name, defaultValue] of Object.entries(defaults)) {
      if (attributes[name] === defaultValue) delete attributes[name];
    }
  }
  if (attributes && ["paragraph", "heading", "bulletList", "orderedList"].includes(node.type)) {
    for (const name of NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES) {
      if (attributes[name] === null || attributes[name] === undefined) delete attributes[name];
    }
  }
  if (attributes && (node.type === "paragraph" || node.type === "heading")) {
    for (const name of NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES) {
      if (attributes[name] === null || attributes[name] === undefined) delete attributes[name];
    }
    for (const name of ["lineBreakMode", "hyphenation"]) {
      if (attributes[name] === null || attributes[name] === undefined) delete attributes[name];
    }
  }
  if (attributes && (node.type === "paragraph" || node.type === "heading")
    && (attributes.paragraphStyle === null || attributes.paragraphStyle === undefined)) {
    delete attributes.paragraphStyle;
  }
  if (attributes && node.type === "bulletList"
    && (attributes.bulletStyle === null || attributes.bulletStyle === undefined)) {
    delete attributes.bulletStyle;
  }
  if (attributes && node.type === "orderedList"
    && (attributes.numberingStyle === null || attributes.numberingStyle === undefined)) {
    delete attributes.numberingStyle;
  }
  if (attributes && node.type === "table") {
    for (const name of ["tableStyle", "layoutMode", "widthPct", "alignment", "leftIndentMm", "cellSpacingPt"]) {
      if (attributes[name] === null || attributes[name] === undefined) delete attributes[name];
    }
  }
  if (attributes && (node.type === "tableCell" || node.type === "tableHeader")) {
    for (const name of ["align", "wrapText", "verticalAlign", "textDirection", "backgroundColor", "borderStyle", "borderColor", "borderWidthPt", "borderSides", "paddingTopPt", "paddingRightPt", "paddingBottomPt", "paddingLeftPt"]) {
      if (attributes[name] === null || attributes[name] === undefined) delete attributes[name];
    }
  }
  if (attributes && node.type === "tableRow"
    && (attributes.minimumHeightPt === null || attributes.minimumHeightPt === undefined)) {
    delete attributes.minimumHeightPt;
  }
  const marks = node.marks?.flatMap((mark): NotepadDocumentMark[] => {
    if (mark.type !== "textStyle") return [structuredClone(mark)];
    const attrs = Object.fromEntries(
      Object.entries(mark.attrs ?? {}).filter(([, value]) => value !== null && value !== undefined)
    );
    return Object.keys(attrs).length ? [{ type: mark.type, attrs }] : [];
  });
  return {
    ...base,
    ...(attributes && Object.keys(attributes).length ? { attrs: attributes } : {}),
    ...(marks?.length ? { marks } : {}),
    ...(node.content
      ? { content: node.content.map(canonicalizeNotepadPaginationRuleDefaults) }
      : {})
  };
}

function validateNotepadDocumentNode(
  value: unknown,
  depth: number,
  nodeIds: Set<string>
): value is NotepadDocumentNode {
  if (depth > 64 || !isRecord(value) || !hasOnlyKeys(value, ["type", "attrs", "content", "marks", "text"])) return false;
  if (typeof value.type !== "string" || !NOTEPAD_NODE_TYPES.has(value.type)) return false;
  if (!isNotepadNodeAttributes(value.type, value.attrs, nodeIds)) return false;

  if (value.type === "text") {
    return typeof value.text === "string" && value.text.length > 0
      && value.content === undefined
      && (value.marks === undefined || isNotepadMarkSet(value.marks));
  }
  if (value.text !== undefined || value.marks !== undefined) return false;
  const content = value.content === undefined ? [] : value.content;
  if (!Array.isArray(content) || !isNotepadContentModel(value.type, content)) return false;
  return content.every((node) => validateNotepadDocumentNode(node, depth + 1, nodeIds));
}

function isNotepadNodeAttributes(type: string, value: unknown, nodeIds: Set<string>): boolean {
  const attributes = value === undefined ? {} : value;
  if (!isRecord(attributes)) return false;
  const allowed = NOTEPAD_DOCUMENT_SCHEMA_MANIFEST.nodes[type as NotepadDocumentNodeName];
  if (!allowed || !hasOnlyKeys(attributes, allowed)) return false;

  if (NOTEPAD_ADDRESSABLE_NODE_TYPES.has(type)) {
    const nodeId = attributes.nodeId;
    if (typeof nodeId !== "string" || !nodeId.trim() || nodeId.length > 200 || nodeIds.has(nodeId)) return false;
    nodeIds.add(nodeId);
  }
  if ((type === "paragraph" || type === "heading")
    && !isNullableEnum(attributes.textAlign, NOTEPAD_TEXT_ALIGNMENTS)) return false;
  if ((type === "paragraph" || type === "heading")
    && !isNotepadParagraphStyleForNode(type, attributes.paragraphStyle, attributes.level)) return false;
  if (type === "paragraph" && !isNotepadDropCapAttributes({
    dropCapMode: attributes.dropCapMode,
    dropCapLines: attributes.dropCapLines
  })) return false;
  if ((type === "paragraph" || type === "heading") && !isNotepadTextFlowAttributes({
    lineBreakMode: attributes.lineBreakMode,
    hyphenation: attributes.hyphenation,
    textWrapStyle: attributes.textWrapStyle,
    cjkPunctuationSpacing: attributes.cjkPunctuationSpacing,
    cjkTextAutospace: attributes.cjkTextAutospace,
    cjkLineBreakRule: attributes.cjkLineBreakRule
  })) return false;
  if (type === "heading" && !isNullableText(attributes.outlineNumber, 50)) return false;
  if (["paragraph", "heading", "bulletList", "orderedList"].includes(type)
    && ![attributes.keepLinesTogether, attributes.keepWithNext, attributes.widowOrphanControl, attributes.pageBreakBefore]
      .every((attribute) => attribute === undefined || typeof attribute === "boolean")) return false;
  if (["paragraph", "heading", "bulletList", "orderedList"].includes(type)
    && !isNotepadParagraphFormatAttributes(Object.fromEntries(
      NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES.map((name) => [name, attributes[name]])
    ))) return false;
  if (["paragraph", "heading", "bulletList", "orderedList"].includes(type)) {
    if (attributes.lineSpacingMode === "exact") {
      if (typeof attributes.exactLineSpacingPt !== "number" || attributes.lineSpacing != null) return false;
    } else if (attributes.exactLineSpacingPt != null) return false;
  }
  if ((type === "paragraph" || type === "heading")
    && !isNotepadParagraphDecorationAttributes(Object.fromEntries(
      NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES.map((name) => [name, attributes[name]])
    ))) return false;
  if (type === "heading"
    && (!Number.isInteger(attributes.level) || Number(attributes.level) < 1 || Number(attributes.level) > 3)) return false;
  if (type === "codeBlock" && !isNullableText(attributes.language, 80)) return false;
  if (type === "bulletList" && !isNullableEnum(attributes.bulletStyle, NOTEPAD_BULLET_LIST_STYLE_SET)) return false;
  if (type === "orderedList") {
    if (attributes.start !== undefined
      && (!Number.isInteger(attributes.start) || Number(attributes.start) < 1 || Number(attributes.start) > 9_999)) return false;
    if (!isNullableEnum(attributes.type, NOTEPAD_ORDERED_LIST_TYPES)) return false;
    if (!isNullableEnum(attributes.numberingStyle, NOTEPAD_NUMBERING_STYLE_SET)) return false;
    if (attributes.multilevel !== undefined && typeof attributes.multilevel !== "boolean") return false;
    if (typeof attributes.numberingStyle === "string") {
      const expectedType = notepadOrderedListTypeForStyle(attributes.numberingStyle as NotepadNumberingStyle);
      if (attributes.type !== undefined && attributes.type !== null && attributes.type !== expectedType) return false;
    }
  }
  if (type === "table") {
    if (!isNotepadTableFormatAttributes({
      tableStyle: attributes.tableStyle,
      layoutMode: attributes.layoutMode,
      widthPct: attributes.widthPct,
      alignment: attributes.alignment,
      leftIndentMm: attributes.leftIndentMm,
      cellSpacingPt: attributes.cellSpacingPt,
      repeatHeaderRows: attributes.repeatHeaderRows,
      allowRowBreakAcrossPages: attributes.allowRowBreakAcrossPages
    })) return false;
  }
  if (type === "tableRow"
    && !isNotepadTableRowFormatAttributes({ minimumHeightPt: attributes.minimumHeightPt })) return false;
  if (type === "tableCell" || type === "tableHeader") {
    const colspan = attributes.colspan === undefined ? 1 : attributes.colspan;
    const rowspan = attributes.rowspan === undefined ? 1 : attributes.rowspan;
    if (!Number.isInteger(colspan) || Number(colspan) < 1 || !Number.isInteger(rowspan) || Number(rowspan) < 1) return false;
    if (!isNullableEnum(attributes.align, NOTEPAD_TABLE_CELL_ALIGNMENT_SET)) return false;
    if (!isNotepadTableCellFormatAttributes({
      align: attributes.align,
      wrapText: attributes.wrapText,
      verticalAlign: attributes.verticalAlign,
      textDirection: attributes.textDirection,
      backgroundColor: attributes.backgroundColor,
      borderStyle: attributes.borderStyle,
      borderColor: attributes.borderColor,
      borderWidthPt: attributes.borderWidthPt,
      borderSides: attributes.borderSides,
      paddingTopPt: attributes.paddingTopPt,
      paddingRightPt: attributes.paddingRightPt,
      paddingBottomPt: attributes.paddingBottomPt,
      paddingLeftPt: attributes.paddingLeftPt
    })) return false;
    const hasCellBorder = typeof attributes.borderStyle === "string" && attributes.borderStyle !== "none";
    if (hasCellBorder) {
      if (typeof attributes.borderColor !== "string" || typeof attributes.borderWidthPt !== "number") return false;
    } else if (attributes.borderColor != null || attributes.borderWidthPt != null || attributes.borderSides != null) return false;
    if (attributes.colwidth !== undefined && attributes.colwidth !== null) {
      if (!Array.isArray(attributes.colwidth)
        || attributes.colwidth.length !== Number(colspan)
        || !attributes.colwidth.every((width) => Number.isFinite(width) && Number(width) > 0)) return false;
    }
  }
  if (type === "tableOfContents" && !isNotepadTableOfContentsAttributes({
    title: attributes.title,
    maxLevel: attributes.maxLevel,
    includePageNumbers: attributes.includePageNumbers,
    entries: attributes.entries
  })) return false;
  if (type === "captionIndex" && !isNotepadCaptionIndexAttributes({
    captionKind: attributes.captionKind,
    title: attributes.title,
    entries: attributes.entries
  })) return false;
  if (type === "doc" && (!isNotepadCitationSources(attributes.citationSources ?? [])
    || !isNotepadCommentThreads(attributes.commentThreads ?? [])
    || !isNotepadTrackedChanges(attributes.trackedChanges ?? [])
    || !isNotepadHeadingNumberingConfig(attributes.headingNumbering ?? defaultNotepadHeadingNumberingConfig()))) return false;
  if (type === "bibliography" && !isNotepadBibliographyAttributes({
    title: attributes.title,
    citationStyle: attributes.citationStyle,
    entries: attributes.entries
  })) return false;
  if (type === "caption" && !isNotepadCaptionAttributes({
    captionKind: attributes.captionKind,
    number: attributes.number
  })) return false;
  if (type === "bookmark") {
    if (typeof attributes.name !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,99}$/u.test(attributes.name)) return false;
    const bookmarkKey = `bookmark-name:${attributes.name.toLocaleLowerCase()}`;
    if (nodeIds.has(bookmarkKey)) return false;
    nodeIds.add(bookmarkKey);
  }
  if (type === "crossReference" && !isNotepadCrossReferenceAttributes({
    targetNodeId: attributes.targetNodeId,
    displayMode: attributes.displayMode,
    resolvedText: attributes.resolvedText,
    fallbackText: attributes.fallbackText,
    targetStatus: attributes.targetStatus
  })) return false;
  if (type === "citation" && !isNotepadCitationAttributes({
    sourceId: attributes.sourceId,
    citationStyle: attributes.citationStyle,
    locator: attributes.locator,
    resolvedText: attributes.resolvedText,
    sourceStatus: attributes.sourceStatus
  })) return false;
  if (type === "noteReference") {
    if (!isNotepadNoteReferenceAttributes({
      noteId: attributes.noteId,
      noteKind: attributes.noteKind,
      number: attributes.number,
      noteText: attributes.noteText
    })) return false;
    const noteKey = `note-id:${String(attributes.noteId)}`;
    if (nodeIds.has(noteKey)) return false;
    nodeIds.add(noteKey);
  }
  if (type === "pageField" && !isNotepadPageFieldAttributes({ fieldKind: attributes.fieldKind })) return false;
  if (type === "ruby" && !isNotepadRubyAttributes({ annotation: attributes.annotation })) return false;
  if (type === "image" && !isNotepadImageAttributes({
    src: attributes.src,
    assetResourceId: attributes.assetResourceId,
    assetFileId: attributes.assetFileId,
    fileName: attributes.fileName,
    mimeType: attributes.mimeType,
    alt: attributes.alt,
    title: attributes.title,
    widthMm: attributes.widthMm,
    wrapStyle: attributes.wrapStyle,
    alignment: attributes.alignment
  })) return false;
  if (type === "foundryWidget") {
    if (typeof attributes.widgetType !== "string" || !attributes.widgetType.trim() || attributes.widgetType.length > 100) return false;
    if (typeof attributes.title !== "string" || !attributes.title.trim() || attributes.title.length > 500) return false;
    if (!isNullableText(attributes.resourceRid, 500)) return false;
  }
  if (type === "sectionBreak") {
    if (typeof attributes.breakType !== "string" || !NOTEPAD_SECTION_BREAK_TYPES.has(attributes.breakType)) return false;
    if (typeof attributes.sectionId !== "string"
      || !attributes.sectionId.trim()
      || attributes.sectionId.length > 200
      || attributes.sectionId === NOTEPAD_ROOT_SECTION_ID) return false;
  }
  return true;
}

export function isNotepadImageAttributes(value: unknown): value is NotepadImageAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "src", "assetResourceId", "assetFileId", "fileName", "mimeType", "alt", "title", "widthMm", "wrapStyle", "alignment"
  ])) return false;
  if (typeof value.src !== "string" || !/^\/api\/projects\/[^/?#]+\/resources\/[^/?#]+\/files\/[^/?#]+$/u.test(value.src)) return false;
  if (![value.assetResourceId, value.assetFileId, value.fileName]
    .every((item) => typeof item === "string" && Boolean(item.trim()) && item.length <= 500)) return false;
  if (!(NOTEPAD_IMAGE_MIME_TYPES as readonly unknown[]).includes(value.mimeType)) return false;
  if (typeof value.alt !== "string" || value.alt.length > 500 || !isNullableText(value.title, 500)) return false;
  if (typeof value.widthMm !== "number" || !Number.isFinite(value.widthMm)
    || value.widthMm < 20 || value.widthMm > 160
    || Math.abs(value.widthMm * 2 - Math.round(value.widthMm * 2)) > 1e-9) return false;
  return (NOTEPAD_IMAGE_WRAP_STYLES as readonly unknown[]).includes(value.wrapStyle)
    && (NOTEPAD_IMAGE_ALIGNMENTS as readonly unknown[]).includes(value.alignment);
}

function isNotepadContentModel(type: string, content: unknown[]): boolean {
  const childTypes = content.map((node) => isRecord(node) && typeof node.type === "string" ? node.type : null);
  if (childTypes.some((childType) => childType === null)) return false;
  if (type === "doc") return content.length > 0 && childTypes.every((childType) => NOTEPAD_BLOCK_NODE_TYPES.has(String(childType)));
  if (type === "paragraph" || type === "heading" || type === "caption") {
    return childTypes.every((childType) => ["text", "hardBreak", "bookmark", "crossReference", "citation", "noteReference", "pageField", "ruby", "image"].includes(String(childType)));
  }
  if (type === "blockquote" || type === "tableCell" || type === "tableHeader") {
    return content.length > 0 && childTypes.every((childType) => NOTEPAD_BLOCK_NODE_TYPES.has(String(childType)));
  }
  if (type === "codeBlock") {
    return childTypes.every((childType) => childType === "text")
      && content.every((node) => isRecord(node) && node.marks === undefined);
  }
  if (type === "ruby") return content.length > 0 && childTypes.every((childType) => childType === "text");
  if (type === "bulletList" || type === "orderedList") return content.length > 0 && childTypes.every((childType) => childType === "listItem");
  if (type === "listItem") {
    return content.length > 0 && childTypes[0] === "paragraph"
      && childTypes.slice(1).every((childType) => NOTEPAD_BLOCK_NODE_TYPES.has(String(childType)));
  }
  if (type === "table") return content.length > 0 && childTypes.every((childType) => childType === "tableRow");
  if (type === "tableRow") return content.length > 0 && childTypes.every((childType) => childType === "tableCell" || childType === "tableHeader");
  return content.length === 0;
}

function isNotepadMarkSet(value: unknown): value is NotepadDocumentMark[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const mark of value) {
    if (!isNotepadDocumentMark(mark) || seen.has(mark.type)) return false;
    seen.add(mark.type);
  }
  return true;
}

function isNotepadDocumentMark(value: unknown): value is NotepadDocumentMark {
  if (!isRecord(value) || !hasOnlyKeys(value, ["type", "attrs"])
    || typeof value.type !== "string" || !NOTEPAD_MARK_TYPES.has(value.type)) return false;
  const attributes = value.attrs === undefined ? {} : value.attrs;
  if (!isRecord(attributes)) return false;
  const allowed = NOTEPAD_DOCUMENT_SCHEMA_MANIFEST.marks[value.type as NotepadDocumentMarkName];
  if (!allowed || !hasOnlyKeys(attributes, allowed)) return false;
  if (NOTEPAD_SIMPLE_MARK_TYPES.has(value.type)) return Object.keys(attributes).length === 0;
  if (value.type === "link") {
    if (typeof attributes.href !== "string" || !isSafeNotepadLink(attributes.href)) return false;
    if (attributes.target !== undefined && attributes.target !== null
      && !["_blank", "_self", "_parent", "_top"].includes(String(attributes.target))) return false;
    return [attributes.rel, attributes.class, attributes.title].every((attribute) => isNullableText(attribute, 500));
  }
  if (value.type === "highlight") {
    return attributes.color === undefined || attributes.color === null
      || (typeof attributes.color === "string" && isSafeNotepadColor(attributes.color));
  }
  if (value.type === "underline") {
    if (!isNotepadUnderlineAttributes(attributes)) return false;
    return attributes.underlineColor == null || typeof attributes.underlineStyle === "string";
  }
  if (value.type === "strike") {
    if (!isNotepadStrikeAttributes(attributes)) return false;
    return attributes.strikeColor == null || typeof attributes.strikeStyle === "string";
  }
  if (value.type === "commentAnchor") {
    return isNotepadCommentAnchorAttributes(attributes);
  }
  if (value.type === "trackedInsertion" || value.type === "trackedDeletion") {
    return isNotepadTrackedChangeMarkAttributes(attributes);
  }
  if (!isNotepadTextStyleAttributes(attributes)
    || !Object.values(attributes).some((attribute) => attribute !== undefined && attribute !== null)) return false;
  const hasEmphasis = typeof attributes.emphasisStyle === "string";
  if (hasEmphasis !== (typeof attributes.emphasisPosition === "string")) return false;
  return true;
}

export function isNotepadTextStyleAttributes(value: unknown): value is NotepadTextStyleAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "fontFamily", "fontSizePt", "color", "letterSpacingPt", "horizontalScalePercent",
    "baselinePosition", "characterCase", "language", "emphasisStyle", "emphasisPosition", "fontKerning", "fontLigatures", "numericSpacing", "numericFigure", "numericFraction", "slashedZero"
  ])) return false;
  if (value.fontFamily !== undefined && value.fontFamily !== null
    && (typeof value.fontFamily !== "string" || !NOTEPAD_FONT_FAMILY_SET.has(value.fontFamily))) return false;
  if (value.fontSizePt !== undefined && value.fontSizePt !== null) {
    if (typeof value.fontSizePt !== "number" || !Number.isFinite(value.fontSizePt)
      || value.fontSizePt < 6 || value.fontSizePt > 96 || value.fontSizePt * 2 % 1 !== 0) return false;
  }
  if (value.color !== undefined && value.color !== null
    && (typeof value.color !== "string" || !isSafeNotepadColor(value.color))) return false;
  if (value.baselinePosition !== undefined && value.baselinePosition !== null
    && value.baselinePosition !== "superscript" && value.baselinePosition !== "subscript") return false;
  if (value.characterCase !== undefined && value.characterCase !== null
    && value.characterCase !== "uppercase" && value.characterCase !== "smallCaps") return false;
  if (value.language !== undefined && value.language !== null
    && !(NOTEPAD_TEXT_LANGUAGES as readonly unknown[]).includes(value.language)) return false;
  if (value.emphasisStyle !== undefined && value.emphasisStyle !== null
    && !(NOTEPAD_TEXT_EMPHASIS_STYLES as readonly unknown[]).includes(value.emphasisStyle)) return false;
  if (value.emphasisPosition !== undefined && value.emphasisPosition !== null
    && !(NOTEPAD_TEXT_EMPHASIS_POSITIONS as readonly unknown[]).includes(value.emphasisPosition)) return false;
  if (value.fontKerning !== undefined && value.fontKerning !== null
    && !(NOTEPAD_FONT_KERNING_MODES as readonly unknown[]).includes(value.fontKerning)) return false;
  if (value.fontLigatures !== undefined && value.fontLigatures !== null
    && !(NOTEPAD_FONT_LIGATURE_MODES as readonly unknown[]).includes(value.fontLigatures)) return false;
  if (value.numericSpacing !== undefined && value.numericSpacing !== null
    && !(NOTEPAD_NUMERIC_SPACING_MODES as readonly unknown[]).includes(value.numericSpacing)) return false;
  if (value.numericFigure !== undefined && value.numericFigure !== null
    && !(NOTEPAD_NUMERIC_FIGURE_MODES as readonly unknown[]).includes(value.numericFigure)) return false;
  if (value.numericFraction !== undefined && value.numericFraction !== null
    && !(NOTEPAD_NUMERIC_FRACTION_MODES as readonly unknown[]).includes(value.numericFraction)) return false;
  if (value.slashedZero !== undefined && value.slashedZero !== null && value.slashedZero !== true) return false;
  return isOptionalSteppedNumber(value.letterSpacingPt, -2, 10, 2)
    && isOptionalSteppedNumber(value.horizontalScalePercent, 50, 200, 0.2);
}

export function isNotepadUnderlineAttributes(value: unknown): value is NotepadUnderlineAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["underlineStyle", "underlineColor"])) return false;
  if (value.underlineStyle !== undefined && value.underlineStyle !== null
    && !(NOTEPAD_UNDERLINE_STYLES as readonly unknown[]).includes(value.underlineStyle)) return false;
  return value.underlineColor === undefined || value.underlineColor === null
    || (typeof value.underlineColor === "string" && isSafeNotepadColor(value.underlineColor));
}

export function isNotepadStrikeAttributes(value: unknown): value is NotepadStrikeAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["strikeStyle", "strikeColor"])) return false;
  if (value.strikeStyle !== undefined && value.strikeStyle !== null
    && !(NOTEPAD_STRIKE_STYLES as readonly unknown[]).includes(value.strikeStyle)) return false;
  return value.strikeColor === undefined || value.strikeColor === null
    || (typeof value.strikeColor === "string" && isSafeNotepadColor(value.strikeColor));
}

export function isNotepadParagraphFormatAttributes(value: unknown): value is NotepadParagraphFormatAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, NOTEPAD_PARAGRAPH_FORMAT_ATTRIBUTE_NAMES)) return false;
  return isOptionalSteppedNumber(value.lineSpacing, 1, 3, 20)
    && (value.lineSpacingMode === undefined || value.lineSpacingMode === null
      || value.lineSpacingMode === "multiple" || value.lineSpacingMode === "exact")
    && isOptionalSteppedNumber(value.exactLineSpacingPt, 8, 96, 2)
    && (value.paragraphDirection === undefined || value.paragraphDirection === null
      || value.paragraphDirection === "ltr" || value.paragraphDirection === "rtl")
    && (value.justificationMode === undefined || value.justificationMode === null
      || value.justificationMode === "auto" || value.justificationMode === "interWord"
      || value.justificationMode === "interCharacter")
    && (value.lastLineAlignment === undefined || value.lastLineAlignment === null
      || ["auto", "left", "center", "right", "justify"].includes(String(value.lastLineAlignment)))
    && (value.compactSpacing === undefined || value.compactSpacing === null || typeof value.compactSpacing === "boolean")
    && isOptionalSteppedNumber(value.spaceBeforePt, 0, 144, 2)
    && isOptionalSteppedNumber(value.spaceAfterPt, 0, 144, 2)
    && isOptionalSteppedNumber(value.leftIndentMm, 0, 100, 10)
    && isOptionalSteppedNumber(value.rightIndentMm, 0, 100, 10)
    && isOptionalSteppedNumber(value.firstLineIndentMm, -50, 100, 10)
    && isOptionalSteppedNumber(value.tabIntervalMm, 5, 40, 2)
    && isOptionalNotepadTabStops(value.tabStops);
}

function isOptionalNotepadTabStops(value: unknown): value is readonly NotepadTabStop[] | null | undefined {
  if (value === undefined || value === null) return true;
  if (!Array.isArray(value) || value.length > 16) return false;
  let previousPositionMm = 0;
  for (const stop of value) {
    if (!isRecord(stop) || !hasOnlyKeys(stop, ["positionMm", "alignment", "leader"])) return false;
    if (!isOptionalSteppedNumber(stop.positionMm, 0.5, 300, 2) || typeof stop.positionMm !== "number") return false;
    if (stop.positionMm <= previousPositionMm) return false;
    if (!(NOTEPAD_TAB_STOP_ALIGNMENTS as readonly unknown[]).includes(stop.alignment)) return false;
    if (!(NOTEPAD_TAB_STOP_LEADERS as readonly unknown[]).includes(stop.leader)) return false;
    previousPositionMm = stop.positionMm;
  }
  return true;
}

export function isNotepadDropCapAttributes(value: unknown): value is NotepadDropCapAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["dropCapMode", "dropCapLines"])) return false;
  if (value.dropCapMode !== undefined && value.dropCapMode !== null
    && !(NOTEPAD_DROP_CAP_MODES as readonly unknown[]).includes(value.dropCapMode)) return false;
  if (value.dropCapLines !== undefined && value.dropCapLines !== null
    && (!Number.isInteger(value.dropCapLines) || Number(value.dropCapLines) < 2 || Number(value.dropCapLines) > 5)) return false;
  return value.dropCapMode !== null && value.dropCapMode !== undefined
    ? value.dropCapLines !== null && value.dropCapLines !== undefined
    : value.dropCapLines === null || value.dropCapLines === undefined;
}

export function isNotepadTextFlowAttributes(value: unknown): value is NotepadTextFlowAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["lineBreakMode", "hyphenation", "textWrapStyle", "cjkPunctuationSpacing", "cjkTextAutospace", "cjkLineBreakRule"])
    && (value.lineBreakMode === undefined || value.lineBreakMode === null
      || (NOTEPAD_LINE_BREAK_MODES as readonly unknown[]).includes(value.lineBreakMode))
    && (value.hyphenation === undefined || value.hyphenation === null
      || (NOTEPAD_HYPHENATION_MODES as readonly unknown[]).includes(value.hyphenation))
    && (value.textWrapStyle === undefined || value.textWrapStyle === null
      || (NOTEPAD_TEXT_WRAP_STYLES as readonly unknown[]).includes(value.textWrapStyle))
    && (value.cjkPunctuationSpacing === undefined || value.cjkPunctuationSpacing === null
      || (NOTEPAD_CJK_PUNCTUATION_SPACING_MODES as readonly unknown[]).includes(value.cjkPunctuationSpacing))
    && (value.cjkTextAutospace === undefined || value.cjkTextAutospace === null
      || (NOTEPAD_CJK_TEXT_AUTOSPACE_MODES as readonly unknown[]).includes(value.cjkTextAutospace))
    && (value.cjkLineBreakRule === undefined || value.cjkLineBreakRule === null
      || (NOTEPAD_CJK_LINE_BREAK_RULES as readonly unknown[]).includes(value.cjkLineBreakRule));
}

export function isNotepadParagraphDecorationAttributes(
  value: unknown
): value is NotepadParagraphDecorationAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, NOTEPAD_PARAGRAPH_DECORATION_ATTRIBUTE_NAMES)) return false;
  if (value.paragraphBackgroundColor !== undefined && value.paragraphBackgroundColor !== null
    && (typeof value.paragraphBackgroundColor !== "string" || !isSafeNotepadColor(value.paragraphBackgroundColor))) return false;
  if (value.paragraphBorderStyle !== undefined && value.paragraphBorderStyle !== null
    && !["none", "solid", "double"].includes(String(value.paragraphBorderStyle))) return false;
  if (value.paragraphBorderColor !== undefined && value.paragraphBorderColor !== null
    && (typeof value.paragraphBorderColor !== "string" || !isSafeNotepadColor(value.paragraphBorderColor))) return false;
  if (value.paragraphBorderWidthPt !== undefined && value.paragraphBorderWidthPt !== null
    && (!Number.isFinite(value.paragraphBorderWidthPt)
      || Number(value.paragraphBorderWidthPt) < 0.5
      || Number(value.paragraphBorderWidthPt) > 3
      || Number(value.paragraphBorderWidthPt) * 2 % 1 !== 0)) return false;
  return value.paragraphPaddingPt === undefined || value.paragraphPaddingPt === null
    || (Number.isInteger(value.paragraphPaddingPt)
      && Number(value.paragraphPaddingPt) >= 0
      && Number(value.paragraphPaddingPt) <= 12);
}

export function isNotepadParagraphStyle(value: unknown): value is NotepadParagraphStyle {
  return typeof value === "string" && (NOTEPAD_PARAGRAPH_STYLES as readonly string[]).includes(value);
}

export function isNotepadBulletListStyle(value: unknown): value is NotepadBulletListStyle {
  return typeof value === "string" && NOTEPAD_BULLET_LIST_STYLE_SET.has(value);
}

export function isNotepadNumberingStyle(value: unknown): value is NotepadNumberingStyle {
  return typeof value === "string" && NOTEPAD_NUMBERING_STYLE_SET.has(value);
}

export function isNotepadListStyle(value: unknown): value is NotepadListStyle {
  return isNotepadBulletListStyle(value) || isNotepadNumberingStyle(value);
}

export function notepadOrderedListTypeForStyle(style: NotepadNumberingStyle): "1" | "a" | "A" | "i" | "I" | null {
  if (style === "lowerAlpha") return "a";
  if (style === "upperAlpha") return "A";
  if (style === "lowerRoman") return "i";
  if (style === "upperRoman") return "I";
  return style === "decimal" ? "1" : null;
}

export function notepadNumberingStyleFromOrderedListType(value: unknown): NotepadNumberingStyle {
  if (value === "a") return "lowerAlpha";
  if (value === "A") return "upperAlpha";
  if (value === "i") return "lowerRoman";
  if (value === "I") return "upperRoman";
  return "decimal";
}

export function isNotepadTableStyle(value: unknown): value is NotepadTableStyle {
  return typeof value === "string" && NOTEPAD_TABLE_STYLE_SET.has(value);
}

export function isNotepadTableLayoutMode(value: unknown): value is NotepadTableLayoutMode {
  return typeof value === "string" && NOTEPAD_TABLE_LAYOUT_MODE_SET.has(value);
}

export function isNotepadTableAlignment(value: unknown): value is NotepadTableAlignment {
  return typeof value === "string" && NOTEPAD_TABLE_ALIGNMENT_SET.has(value);
}

export function isNotepadTableCellVerticalAlignment(
  value: unknown
): value is NotepadTableCellVerticalAlignment {
  return typeof value === "string" && NOTEPAD_TABLE_CELL_VERTICAL_ALIGNMENT_SET.has(value);
}

export function isNotepadTableCellHorizontalAlignment(
  value: unknown
): value is NotepadTableCellHorizontalAlignment {
  return typeof value === "string" && NOTEPAD_TABLE_CELL_ALIGNMENT_SET.has(value);
}

export function isNotepadTableCellTextDirection(
  value: unknown
): value is NotepadTableCellTextDirection {
  return typeof value === "string" && NOTEPAD_TABLE_CELL_TEXT_DIRECTION_SET.has(value);
}

export function isNotepadTableFormatAttributes(value: unknown): value is NotepadTableFormatAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "tableStyle", "layoutMode", "widthPct", "alignment", "leftIndentMm", "cellSpacingPt", "repeatHeaderRows", "allowRowBreakAcrossPages"
  ])) return false;
  if (value.tableStyle !== undefined && value.tableStyle !== null && !isNotepadTableStyle(value.tableStyle)) return false;
  if (value.layoutMode !== undefined && value.layoutMode !== null && !isNotepadTableLayoutMode(value.layoutMode)) return false;
  if (value.widthPct !== undefined && value.widthPct !== null
    && (!Number.isInteger(value.widthPct) || Number(value.widthPct) < 25 || Number(value.widthPct) > 100)) return false;
  if (value.alignment !== undefined && value.alignment !== null && !isNotepadTableAlignment(value.alignment)) return false;
  if (value.leftIndentMm !== undefined && value.leftIndentMm !== null
    && (typeof value.leftIndentMm !== "number" || !Number.isFinite(value.leftIndentMm)
      || value.leftIndentMm < 0 || value.leftIndentMm > 100 || value.leftIndentMm * 2 % 1 !== 0)) return false;
  if (value.cellSpacingPt !== undefined && value.cellSpacingPt !== null
    && (typeof value.cellSpacingPt !== "number" || !Number.isFinite(value.cellSpacingPt)
      || value.cellSpacingPt < 0 || value.cellSpacingPt > 12 || value.cellSpacingPt * 2 % 1 !== 0)) return false;
  return [value.repeatHeaderRows, value.allowRowBreakAcrossPages]
    .every((setting) => setting === undefined || setting === null || typeof setting === "boolean");
}

export function isNotepadTableCellFormatAttributes(value: unknown): value is NotepadTableCellFormatAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "align", "wrapText", "verticalAlign", "textDirection", "backgroundColor", "borderStyle", "borderColor", "borderWidthPt", "borderSides", "paddingTopPt", "paddingRightPt", "paddingBottomPt", "paddingLeftPt"
  ])) return false;
  if (value.align !== undefined && value.align !== null
    && (typeof value.align !== "string" || !NOTEPAD_TABLE_CELL_ALIGNMENT_SET.has(value.align))) return false;
  if (value.wrapText !== undefined && value.wrapText !== null && typeof value.wrapText !== "boolean") return false;
  if (value.verticalAlign !== undefined && value.verticalAlign !== null
    && !isNotepadTableCellVerticalAlignment(value.verticalAlign)) return false;
  if (value.textDirection !== undefined && value.textDirection !== null
    && !isNotepadTableCellTextDirection(value.textDirection)) return false;
  if (value.backgroundColor !== undefined && value.backgroundColor !== null
    && (typeof value.backgroundColor !== "string" || !isSafeNotepadColor(value.backgroundColor))) return false;
  if (value.borderStyle !== undefined && value.borderStyle !== null
    && (typeof value.borderStyle !== "string" || !NOTEPAD_TABLE_CELL_BORDER_STYLE_SET.has(value.borderStyle))) return false;
  if (value.borderColor !== undefined && value.borderColor !== null
    && (typeof value.borderColor !== "string" || !isSafeNotepadColor(value.borderColor))) return false;
  if (value.borderWidthPt !== undefined && value.borderWidthPt !== null
    && (typeof value.borderWidthPt !== "number" || !Number.isFinite(value.borderWidthPt)
      || value.borderWidthPt < 0.5 || value.borderWidthPt > 3 || value.borderWidthPt * 2 % 1 !== 0)) return false;
  if (value.borderSides !== undefined && value.borderSides !== null) {
    if (!Array.isArray(value.borderSides) || value.borderSides.length < 1
      || !value.borderSides.every((side) => typeof side === "string" && NOTEPAD_TABLE_CELL_BORDER_SIDE_SET.has(side))) return false;
    const borderSides = value.borderSides as string[];
    const canonical = NOTEPAD_TABLE_CELL_BORDER_SIDES.filter((side) => borderSides.includes(side));
    if (canonical.length !== borderSides.length
      || canonical.some((side, index) => side !== borderSides[index])) return false;
  }
  return [value.paddingTopPt, value.paddingRightPt, value.paddingBottomPt, value.paddingLeftPt]
    .every((padding) => padding === undefined || padding === null
      || (Number.isInteger(padding) && Number(padding) >= 0 && Number(padding) <= 24));
}

export function isNotepadTableRowFormatAttributes(value: unknown): value is NotepadTableRowFormatAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["minimumHeightPt"])) return false;
  return value.minimumHeightPt === undefined || value.minimumHeightPt === null
    || (typeof value.minimumHeightPt === "number" && Number.isFinite(value.minimumHeightPt)
      && value.minimumHeightPt >= 10 && value.minimumHeightPt <= 200
      && value.minimumHeightPt * 2 % 1 === 0);
}

export function isNotepadTableOfContentsAttributes(value: unknown): value is NotepadTableOfContentsAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["title", "maxLevel", "includePageNumbers", "entries"])) return false;
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 200) return false;
  if (![1, 2, 3].includes(Number(value.maxLevel)) || !Number.isInteger(value.maxLevel)) return false;
  if (typeof value.includePageNumbers !== "boolean" || !Array.isArray(value.entries) || value.entries.length > 200) return false;
  const targets = new Set<string>();
  return value.entries.every((entry) => {
    if (!isRecord(entry) || !hasOnlyKeys(entry, ["targetNodeId", "title", "level", "pageNumber"])) return false;
    if (typeof entry.targetNodeId !== "string" || !entry.targetNodeId.trim() || entry.targetNodeId.length > 200
      || targets.has(entry.targetNodeId)) return false;
    targets.add(entry.targetNodeId);
    return typeof entry.title === "string" && Boolean(entry.title.trim()) && entry.title.length <= 500
      && Number.isInteger(entry.level) && Number(entry.level) >= 1 && Number(entry.level) <= Number(value.maxLevel)
      && (entry.pageNumber === undefined || entry.pageNumber === null
        || (Number.isInteger(entry.pageNumber) && Number(entry.pageNumber) >= 1));
  });
}

export function isNotepadCrossReferenceAttributes(value: unknown): value is NotepadCrossReferenceAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["targetNodeId", "displayMode", "resolvedText", "fallbackText", "targetStatus"])
    && typeof value.targetNodeId === "string" && Boolean(value.targetNodeId.trim()) && value.targetNodeId.length <= 200
    && typeof value.displayMode === "string" && NOTEPAD_CROSS_REFERENCE_DISPLAY_MODE_SET.has(value.displayMode)
    && typeof value.resolvedText === "string" && value.resolvedText.length <= 500
    && typeof value.fallbackText === "string" && Boolean(value.fallbackText.trim()) && value.fallbackText.length <= 500
    && typeof value.targetStatus === "string" && NOTEPAD_CROSS_REFERENCE_TARGET_STATUS_SET.has(value.targetStatus)
    && (value.targetStatus === "missing" || Boolean(value.resolvedText.trim()));
}

export function isNotepadNoteReferenceAttributes(value: unknown): value is NotepadNoteReferenceAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["noteId", "noteKind", "number", "noteText"])
    && typeof value.noteId === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(value.noteId)
    && typeof value.noteKind === "string" && NOTEPAD_NOTE_KIND_SET.has(value.noteKind)
    && Number.isInteger(value.number) && Number(value.number) >= 1 && Number(value.number) <= 9_999
    && typeof value.noteText === "string" && Boolean(value.noteText.trim()) && value.noteText.length <= 4_000
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.noteText);
}

export function isNotepadPageFieldAttributes(value: unknown): value is NotepadPageFieldAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["fieldKind"])
    && (NOTEPAD_PAGE_FIELD_KINDS as readonly unknown[]).includes(value.fieldKind);
}

export function isNotepadRubyAttributes(value: unknown): value is NotepadRubyAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["annotation"])
    && typeof value.annotation === "string"
    && Boolean(value.annotation.trim())
    && value.annotation.length <= 100
    && !/[\u0000-\u001f\u007f]/u.test(value.annotation);
}

export function isNotepadCaptionAttributes(value: unknown): value is NotepadCaptionAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["captionKind", "number"])
    && typeof value.captionKind === "string" && NOTEPAD_CAPTION_KIND_SET.has(value.captionKind)
    && Number.isInteger(value.number) && Number(value.number) >= 1 && Number(value.number) <= 9_999;
}

export function isNotepadCaptionIndexAttributes(value: unknown): value is NotepadCaptionIndexAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["captionKind", "title", "entries"])) return false;
  if (typeof value.captionKind !== "string" || !NOTEPAD_CAPTION_KIND_SET.has(value.captionKind)) return false;
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 200) return false;
  if (!Array.isArray(value.entries) || value.entries.length > 500) return false;
  const targets = new Set<string>();
  return value.entries.every((entry) => {
    if (!isRecord(entry) || !hasOnlyKeys(entry, ["targetNodeId", "number", "title", "pageNumber"])) return false;
    if (typeof entry.targetNodeId !== "string" || !entry.targetNodeId.trim() || entry.targetNodeId.length > 200
      || targets.has(entry.targetNodeId)) return false;
    targets.add(entry.targetNodeId);
    return Number.isInteger(entry.number) && Number(entry.number) >= 1 && Number(entry.number) <= 9_999
      && typeof entry.title === "string" && Boolean(entry.title.trim()) && entry.title.length <= 500
      && (entry.pageNumber === undefined || entry.pageNumber === null
        || (Number.isInteger(entry.pageNumber) && Number(entry.pageNumber) >= 1));
  });
}

export function isNotepadCitationSources(value: unknown): value is NotepadCitationSource[] {
  if (!Array.isArray(value) || value.length > 1_000) return false;
  const ids = new Set<string>();
  return value.every((source) => {
    if (!isRecord(source) || !hasOnlyKeys(source, ["sourceId", "title", "authors", "year", "publisher", "url"])) return false;
    if (typeof source.sourceId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(source.sourceId)
      || ids.has(source.sourceId)) return false;
    ids.add(source.sourceId);
    return typeof source.title === "string" && Boolean(source.title.trim()) && source.title.length <= 1_000
      && Array.isArray(source.authors) && source.authors.length > 0 && source.authors.length <= 50
      && source.authors.every((author) => typeof author === "string" && Boolean(author.trim()) && author.length <= 200)
      && (source.year === undefined || source.year === null
        || (Number.isInteger(source.year) && Number(source.year) >= 1000 && Number(source.year) <= 9999))
      && isNullableText(source.publisher, 500)
      && (source.url === undefined || source.url === null
        || (typeof source.url === "string" && isSafeNotepadLink(source.url)));
  });
}

export function isNotepadCitationAttributes(value: unknown): value is NotepadCitationAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["sourceId", "citationStyle", "locator", "resolvedText", "sourceStatus"])
    && typeof value.sourceId === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(value.sourceId)
    && typeof value.citationStyle === "string" && NOTEPAD_CITATION_STYLE_SET.has(value.citationStyle)
    && isNullableText(value.locator, 100)
    && typeof value.resolvedText === "string" && value.resolvedText.length <= 500
    && (value.sourceStatus === "resolved" || value.sourceStatus === "missing")
    && (value.sourceStatus === "missing" || Boolean(value.resolvedText.trim()));
}

export function isNotepadBibliographyAttributes(value: unknown): value is NotepadBibliographyAttributes {
  if (!isRecord(value) || !hasOnlyKeys(value, ["title", "citationStyle", "entries"])) return false;
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 200) return false;
  if (typeof value.citationStyle !== "string" || !NOTEPAD_CITATION_STYLE_SET.has(value.citationStyle)) return false;
  if (!Array.isArray(value.entries) || value.entries.length > 1_000) return false;
  const ids = new Set<string>();
  return value.entries.every((entry) => isRecord(entry)
    && hasOnlyKeys(entry, ["sourceId", "formattedText"])
    && typeof entry.sourceId === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(entry.sourceId)
    && !ids.has(entry.sourceId) && Boolean(ids.add(entry.sourceId))
    && typeof entry.formattedText === "string" && Boolean(entry.formattedText.trim()) && entry.formattedText.length <= 2_000);
}

export function isNotepadCommentAnchorAttributes(value: unknown): value is NotepadCommentAnchorAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["threadId"])
    && typeof value.threadId === "string"
    && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(value.threadId);
}

export function isNotepadCommentThreads(value: unknown): value is NotepadCommentThread[] {
  if (!Array.isArray(value) || value.length > 2_000) return false;
  const threadIds = new Set<string>();
  const replyIds = new Set<string>();
  return value.every((thread) => {
    if (!isRecord(thread) || !hasOnlyKeys(thread, [
      "threadId", "authorId", "authorName", "body", "createdAt", "status", "resolvedAt", "replies"
    ])) return false;
    if (!isNotepadCommentId(thread.threadId) || threadIds.has(thread.threadId)) return false;
    threadIds.add(thread.threadId);
    if (!isNotepadCommentAuthor(thread.authorId, thread.authorName)
      || !isNotepadCommentBody(thread.body)
      || !isNotepadIsoTimestamp(thread.createdAt)
      || (thread.status !== "open" && thread.status !== "resolved")
      || !Array.isArray(thread.replies) || thread.replies.length > 500) return false;
    if (thread.status === "resolved") {
      if (!isNotepadIsoTimestamp(thread.resolvedAt)) return false;
    } else if (thread.resolvedAt !== undefined && thread.resolvedAt !== null) return false;
    return thread.replies.every((reply) => {
      if (!isRecord(reply) || !hasOnlyKeys(reply, ["replyId", "authorId", "authorName", "body", "createdAt"])) return false;
      if (!isNotepadCommentId(reply.replyId) || replyIds.has(reply.replyId)) return false;
      replyIds.add(reply.replyId);
      return isNotepadCommentAuthor(reply.authorId, reply.authorName)
        && isNotepadCommentBody(reply.body)
        && isNotepadIsoTimestamp(reply.createdAt);
    });
  });
}

export function isNotepadTrackedChangeMarkAttributes(value: unknown): value is NotepadTrackedChangeMarkAttributes {
  return isRecord(value)
    && hasOnlyKeys(value, ["changeId"])
    && isNotepadCommentId(value.changeId);
}

export function isNotepadTrackedChanges(value: unknown): value is NotepadTrackedChangeRecord[] {
  if (!Array.isArray(value) || value.length > 5_000) return false;
  const ids = new Set<string>();
  return value.every((change) => {
    if (!isRecord(change) || !hasOnlyKeys(change, [
      "changeId", "kind", "authorId", "authorName", "createdAt", "status", "decidedAt", "originalText", "replacementText"
    ])) return false;
    if (!isNotepadCommentId(change.changeId) || ids.has(change.changeId)) return false;
    ids.add(change.changeId);
    if (!isNotepadCommentAuthor(change.authorId, change.authorName)
      || !isNotepadIsoTimestamp(change.createdAt)
      || !["replacement", "insertion", "deletion"].includes(String(change.kind))
      || !["pending", "accepted", "rejected"].includes(String(change.status))
      || !isNotepadTrackedText(change.originalText)
      || !isNotepadTrackedText(change.replacementText)) return false;
    if (change.kind === "replacement" && (!change.originalText || !change.replacementText)) return false;
    if (change.kind === "insertion" && (change.originalText !== "" || !change.replacementText)) return false;
    if (change.kind === "deletion" && (!change.originalText || change.replacementText !== "")) return false;
    return change.status === "pending"
      ? change.decidedAt === undefined || change.decidedAt === null
      : isNotepadIsoTimestamp(change.decidedAt);
  });
}

export function defaultNotepadHeadingNumberingConfig(): NotepadHeadingNumberingConfig {
  return { enabled: false, style: "decimal", maxLevel: 3 };
}

export function isNotepadHeadingNumberingConfig(value: unknown): value is NotepadHeadingNumberingConfig {
  return isRecord(value)
    && hasOnlyKeys(value, ["enabled", "style", "maxLevel"])
    && typeof value.enabled === "boolean"
    && typeof value.style === "string"
    && (NOTEPAD_HEADING_NUMBERING_STYLES as readonly string[]).includes(value.style)
    && Number.isInteger(value.maxLevel)
    && Number(value.maxLevel) >= 1
    && Number(value.maxLevel) <= 3;
}

function isNotepadTrackedText(value: unknown): value is string {
  return typeof value === "string" && value.length <= 20_000
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

function isNotepadCommentId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/u.test(value);
}

function isNotepadCommentAuthor(authorId: unknown, authorName: unknown): boolean {
  return typeof authorId === "string" && Boolean(authorId.trim()) && authorId.length <= 200
    && typeof authorName === "string" && Boolean(authorName.trim()) && authorName.length <= 200;
}

function isNotepadCommentBody(value: unknown): boolean {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= 8_000
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

function isNotepadIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)
    && Number.isFinite(Date.parse(value));
}

export function notepadCaptionLabel(kind: NotepadCaptionKind, number: number): string {
  if (kind === "table") return `表 ${String(number)} / Table ${String(number)}`;
  if (kind === "equation") return `公式 ${String(number)} / Equation ${String(number)}`;
  return `图 ${String(number)} / Figure ${String(number)}`;
}

function isNotepadParagraphStyleForNode(type: string, value: unknown, level: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!isNotepadParagraphStyle(value)) return false;
  if (type === "paragraph") return ["normal", "bodyText", "bodyFirstLine", "title", "subtitle", "quote", "caption"].includes(value);
  return value === `heading${String(level)}`;
}

function collectNotepadText(node: NotepadDocumentNode, lines: string[]): void {
  if (node.type === "text") return;
  const text = notepadNodeText(node).trim();
  if (["heading", "paragraph", "blockquote", "codeBlock", "caption", "captionIndex", "bibliography", "tableOfContents", "foundryWidget"].includes(node.type) && text) {
    lines.push(text);
    return;
  }
  for (const child of node.content ?? []) collectNotepadText(child, lines);
}

function notepadNodeText(node: NotepadDocumentNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "foundryWidget") {
    return typeof node.attrs?.title === "string" ? node.attrs.title : "";
  }
  if (node.type === "tableOfContents") {
    const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
    const entries = Array.isArray(node.attrs?.entries)
      ? node.attrs.entries.flatMap((entry) => isRecord(entry) && typeof entry.title === "string" ? [entry.title] : [])
      : [];
    return [title, ...entries].filter(Boolean).join(" ");
  }
  if (node.type === "captionIndex") {
    const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
    const entries = Array.isArray(node.attrs?.entries)
      ? node.attrs.entries.flatMap((entry) => isRecord(entry) && typeof entry.title === "string" ? [entry.title] : [])
      : [];
    return [title, ...entries].filter(Boolean).join(" ");
  }
  if (node.type === "bibliography") {
    const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
    const entries = Array.isArray(node.attrs?.entries)
      ? node.attrs.entries.flatMap((entry) => isRecord(entry) && typeof entry.formattedText === "string" ? [entry.formattedText] : [])
      : [];
    return [title, ...entries].filter(Boolean).join(" ");
  }
  if (node.type === "crossReference") {
    return typeof node.attrs?.resolvedText === "string" && node.attrs.resolvedText
      ? node.attrs.resolvedText
      : typeof node.attrs?.fallbackText === "string" ? node.attrs.fallbackText : "";
  }
  if (node.type === "bookmark") return "";
  if (node.type === "noteReference") {
    return Number.isInteger(node.attrs?.number) ? `[${String(node.attrs?.number)}]` : "";
  }
  if (node.type === "pageField") {
    return node.attrs?.fieldKind === "pageCount" ? "{NUMPAGES}" : "{PAGE}";
  }
  if (node.type === "citation") {
    return typeof node.attrs?.resolvedText === "string" && node.attrs.resolvedText
      ? node.attrs.resolvedText
      : "[Missing citation]";
  }
  return (node.content ?? []).map(notepadNodeText).join(node.type === "listItem" ? " " : "");
}

function romanPageNumber(value: number): string {
  const numerals: ReadonlyArray<readonly [number, string]> = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]
  ];
  let remaining = value;
  let result = "";
  for (const [amount, numeral] of numerals) {
    while (remaining >= amount) {
      result += numeral;
      remaining -= amount;
    }
  }
  return result;
}

function cjkPageNumber(value: number): string {
  if (value > 9_999) return String(value);
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  const units = ["", "十", "百", "千"];
  let result = "";
  let pendingZero = false;
  for (let position = 3; position >= 0; position -= 1) {
    const divisor = 10 ** position;
    const digit = Math.floor(value / divisor) % 10;
    if (digit === 0) {
      if (result && value % divisor !== 0) pendingZero = true;
      continue;
    }
    if (pendingZero) result += digits[0];
    if (!(position === 1 && digit === 1 && !result)) result += digits[digit];
    result += units[position];
    pendingZero = false;
  }
  return result;
}

function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  const allowed = new Set(allowedKeys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isNullableText(value: unknown, maxLength: number): boolean {
  return value === undefined || value === null
    || (typeof value === "string" && value.length <= maxLength);
}

function isNullableEnum(value: unknown, allowed: ReadonlySet<string>): boolean {
  return value === undefined || value === null || (typeof value === "string" && allowed.has(value));
}

function isOptionalSteppedNumber(
  value: unknown,
  minimum: number,
  maximum: number,
  stepsPerUnit: number
): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) return false;
  const scaled = value * stepsPerUnit;
  return Math.abs(scaled - Math.round(scaled)) < 1e-9;
}

export function isSafeNotepadLink(value: string): boolean {
  const href = value.trim();
  if (!href || href.length > 2_048 || /[\u0000-\u001f\u007f]/u.test(href)) return false;
  if (href.startsWith("#") || href.startsWith("/") || href.startsWith("./") || href.startsWith("../")) return true;
  return /^(?:https?|mailto|tel):/iu.test(href);
}

function isSafeNotepadColor(value: string): boolean {
  const color = value.trim();
  return color.length <= 64 && (
    /^#[0-9a-f]{3,8}$/iu.test(color)
    || /^(?:rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)$/iu.test(color)
    || /^[a-z]+$/iu.test(color)
  );
}

function requiredText(value: string, context: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${context} is required`);
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
