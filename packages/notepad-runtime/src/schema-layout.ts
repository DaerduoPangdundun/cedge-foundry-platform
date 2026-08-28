import { Extension, Mark, Node, mergeAttributes, type Extensions } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TableKit, TableView } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import StarterKit from "@tiptap/starter-kit";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { AllSelection, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ySyncPluginKey } from "y-prosemirror";
import {
  NOTEPAD_TABLE_CELL_BORDER_SIDES,
  isNotepadBulletListStyle,
  isNotepadCaptionAttributes,
  isNotepadCaptionIndexAttributes,
  isNotepadBibliographyAttributes,
  isNotepadCitationAttributes,
  isNotepadCitationSources,
  isNotepadCommentAnchorAttributes,
  isNotepadCommentThreads,
  isNotepadTrackedChangeMarkAttributes,
  isNotepadTrackedChanges,
  isNotepadHeadingNumberingConfig,
  isNotepadImageAttributes,
  isNotepadDropCapAttributes,
  isNotepadCrossReferenceAttributes,
  isNotepadListStyle,
  isNotepadNoteReferenceAttributes,
  isNotepadNumberingStyle,
  isNotepadParagraphFormatAttributes,
  isNotepadParagraphDecorationAttributes,
  isNotepadParagraphStyle,
  isNotepadPageFieldAttributes,
  isNotepadTextFlowAttributes,
  isNotepadRubyAttributes,
  isNotepadTextStyleAttributes,
  isNotepadUnderlineAttributes,
  isNotepadStrikeAttributes,
  isNotepadTableCellFormatAttributes,
  isNotepadTableRowFormatAttributes,
  isNotepadTableOfContentsAttributes,
  isNotepadTableCellVerticalAlignment,
  isNotepadTableCellHorizontalAlignment,
  isNotepadTableCellTextDirection,
  isNotepadTableFormatAttributes,
  isNotepadTableAlignment,
  isNotepadTableLayoutMode,
  isNotepadTableStyle,
  notepadOrderedListTypeForStyle,
  notepadCaptionLabel,
  type NotepadCaptionKind,
  type NotepadCaptionIndexAttributes,
  type NotepadCaptionIndexEntry,
  type NotepadBibliographyAttributes,
  type NotepadCitationSource,
  type NotepadCommentThread,
  type NotepadTrackedChangeRecord,
  type NotepadHeadingNumberingConfig,
  type NotepadImageAlignment,
  type NotepadImageAttributes,
  type NotepadImageMimeType,
  type NotepadImageWrapStyle,
  type NotepadBulletListStyle,
  type NotepadFontFamily,
  type NotepadDropCapAttributes,
  type NotepadListStyle,
  type NotepadNumberingStyle,
  type NotepadParagraphFormatAttributes,
  type NotepadParagraphDecorationAttributes,
  type NotepadParagraphStyle,
  type NotepadTableCellFormatAttributes,
  type NotepadTableRowFormatAttributes,
  type NotepadTableOfContentsAttributes,
  type NotepadTableOfContentsEntry,
  type NotepadTableCellVerticalAlignment,
  type NotepadTableCellHorizontalAlignment,
  type NotepadTableCellTextDirection,
  type NotepadTableFormatAttributes,
  type NotepadTableAlignment,
  type NotepadTableLayoutMode,
  type NotepadTableStyle,
  type NotepadTextStyleAttributes,
  type NotepadUnderlineAttributes,
  type NotepadStrikeAttributes,
  type NotepadTextFlowAttributes
} from "#shared/notepad";
import { NotepadStableNodeId } from "./stable-node-id.js";
import { notepadRenumberCaptionsTransaction, notepadRenumberNotesTransaction } from "./navigation.js";

import {
  NotepadPaginationRuleName,
  NotepadProtectedCharacter,
  NotepadWordDeleteDirection,
  NotepadWordNavigationDirection,
  NotepadDocumentNavigationDirection,
  NotepadParagraphNavigationDirection,
  notepadTextStyleTransaction,
  notepadStepFontSizeTransaction,
  notepadNudgeFontSizeTransaction,
  NOTEPAD_DIRECT_TEXT_FORMAT_MARK_TYPES,
  NOTEPAD_FORMAT_PAINTER_BLOCK_ATTRIBUTES,
  notepadSelectionHasDirectTextFormatting,
  notepadSelectionUniformMarkAttribute,
  notepadSelectionListContext,
  notepadAllSelectionListToggleTransaction,
  notepadUnderlineTransaction,
  notepadStrikeTransaction,
  NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES,
  selectedNotepadParagraphPositions,
  notepadDirectParagraphResetAttributes,
  notepadClearAllFormattingTransaction
} from "./schema-text.js";

export const NotepadPaginationRules = Extension.create({
  name: "notepadPaginationRules",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "bulletList", "orderedList"],
        attributes: paginationRuleAttributes({
          keepLinesTogether: false,
          keepWithNext: false,
          widowOrphanControl: true,
          pageBreakBefore: false
        })
      },
      {
        types: ["heading"],
        attributes: paginationRuleAttributes({
          keepLinesTogether: true,
          keepWithNext: true,
          widowOrphanControl: true,
          pageBreakBefore: false
        })
      }
    ];
  },

  addCommands() {
    return {
      setNotepadPaginationRule: (rule, value) => ({ state, dispatch }) => {
        const transaction = notepadPaginationRuleTransaction(state, rule, value);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }
    };
  }
});

export const NotepadParagraphStyles = Extension.create({
  name: "notepadParagraphStyle",
  priority: 110,

  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading"],
      attributes: {
        paragraphStyle: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-paragraph-style");
            return isNotepadParagraphStyle(value) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.paragraphStyle;
            return isNotepadParagraphStyle(value)
              ? { "data-notepad-paragraph-style": value }
              : {};
          }
        }
      }
    }];
  },

  addCommands() {
    return {
      setNotepadParagraphStyle: (style) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadParagraphStyleTransaction(state, style);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  },

  addKeyboardShortcuts() {
    const applyStyle = (style: NotepadParagraphStyle) => {
      this.editor.commands.setNotepadParagraphStyle(style);
      return true;
    };
    return {
      "Mod-Shift-n": () => applyStyle("normal"),
      "Mod-Alt-1": () => applyStyle("heading1"),
      "Mod-Alt-2": () => applyStyle("heading2"),
      "Mod-Alt-3": () => applyStyle("heading3")
    };
  }
});

export function notepadParagraphStyleTransaction(
  state: EditorState,
  style: NotepadParagraphStyle
): Transaction | null {
  if (!isNotepadParagraphStyle(style)) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const headingLevel = style.startsWith("heading") ? Number(style.slice("heading".length)) : null;
  const targetType = headingLevel ? state.schema.nodes.heading : state.schema.nodes.paragraph;
  if (!targetType) return null;
  const transaction = state.tr.setMeta("notepadParagraphStyle", style);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !["paragraph", "heading"].includes(node.type.name)) return;
    const { level: _level, ...currentAttributes } = node.attrs;
    const attributes = {
      ...currentAttributes,
      paragraphStyle: style,
      keepLinesTogether: headingLevel ? true : false,
      keepWithNext: headingLevel ? true : false,
      widowOrphanControl: true,
      ...(headingLevel ? { level: headingLevel } : {})
    };
    if (node.type === targetType
      && node.attrs.paragraphStyle === style
      && (!headingLevel || node.attrs.level === headingLevel)) return;
    transaction.setNodeMarkup(offset, targetType, attributes);
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

const NOTEPAD_BULLET_LIST_STYLE_CSS: Record<NotepadBulletListStyle, string> = {
  disc: "disc",
  circle: "circle",
  square: "square",
  dash: '"–  "'
};

const NOTEPAD_NUMBERING_STYLE_CSS: Record<NotepadNumberingStyle, string> = {
  decimal: "decimal",
  lowerAlpha: "lower-alpha",
  upperAlpha: "upper-alpha",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
  cjkIdeographic: "cjk-ideographic"
};

export const NotepadListStyles = Extension.create({
  name: "notepadListStyle",

  addGlobalAttributes() {
    return [
      {
        types: ["bulletList"],
        attributes: {
          bulletStyle: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute("data-notepad-bullet-style");
              return isNotepadBulletListStyle(value) ? value : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.bulletStyle;
              return isNotepadBulletListStyle(value)
                ? {
                    "data-notepad-bullet-style": value,
                    style: `list-style-type: ${NOTEPAD_BULLET_LIST_STYLE_CSS[value]}`
                  }
                : {};
            }
          }
        }
      },
      {
        types: ["orderedList"],
        attributes: {
          numberingStyle: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute("data-notepad-numbering-style");
              return isNotepadNumberingStyle(value) ? value : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.numberingStyle;
              return isNotepadNumberingStyle(value)
                ? {
                    "data-notepad-numbering-style": value,
                    style: `list-style-type: ${NOTEPAD_NUMBERING_STYLE_CSS[value]}`
                  }
                : {};
            }
          },
          multilevel: {
            default: false,
            parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-multilevel") === "true",
            renderHTML: (attributes: Record<string, unknown>) => attributes.multilevel === true
              ? { "data-notepad-multilevel": "true" }
              : {}
          }
        }
      }
    ];
  },

  addCommands() {
    return {
      setNotepadListStyle: (style) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadListStyleTransaction(state, style);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      setNotepadMultilevelList: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadMultilevelListTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      toggleNotepadList: (listTypeName) => ({ state, dispatch, commands }) => {
        const allSelectionToggle = notepadAllSelectionListToggleTransaction(state, listTypeName);
        if (allSelectionToggle) {
          dispatch?.(allSelectionToggle);
          return true;
        }
        return commands.toggleList(listTypeName, "listItem");
      }
    };
  }
});

export function notepadListStyleTransaction(
  state: EditorState,
  style: NotepadListStyle
): Transaction | null {
  if (!isNotepadListStyle(style)) return null;
  const bullet = isNotepadBulletListStyle(style);
  const targetType = bullet ? "bulletList" : "orderedList";
  const positions = new Set<number>();
  const addAncestor = (resolved: typeof state.selection.$from) => {
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      if (resolved.node(depth).type.name !== targetType) continue;
      positions.add(resolved.before(depth));
      break;
    }
  };
  addAncestor(state.selection.$from);
  addAncestor(state.selection.$to);
  if (!state.selection.empty) {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type.name === targetType) positions.add(position);
    });
  }
  if (!positions.size) return null;
  const transaction = state.tr.setMeta("notepadListStyle", style);
  let changed = false;
  for (const position of [...positions].sort((left, right) => right - left)) {
    const node = state.doc.nodeAt(position);
    if (!node || node.type.name !== targetType) continue;
    const orderedType = bullet ? null : notepadOrderedListTypeForStyle(style as NotepadNumberingStyle);
    const attributes = bullet
      ? { ...node.attrs, bulletStyle: style }
      : {
          ...node.attrs,
          numberingStyle: style,
          type: orderedType
        };
    if (bullet
      ? node.attrs.bulletStyle === style
      : node.attrs.numberingStyle === style && node.attrs.type === orderedType) continue;
    transaction.setNodeMarkup(position, undefined, attributes);
    changed = true;
  }
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadMultilevelListTransaction(state: EditorState): Transaction | null {
  const positions = new Set<number>();
  const addAncestor = (resolved: typeof state.selection.$from) => {
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      if (resolved.node(depth).type.name !== "orderedList") continue;
      positions.add(resolved.before(depth));
      break;
    }
  };
  addAncestor(state.selection.$from);
  addAncestor(state.selection.$to);
  if (!state.selection.empty) {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type.name === "orderedList") positions.add(position);
    });
  }
  if (!positions.size) return null;
  const transaction = state.tr.setMeta("notepadMultilevelList", true);
  let changed = false;
  for (const position of [...positions].sort((left, right) => right - left)) {
    const node = state.doc.nodeAt(position);
    if (!node || node.type.name !== "orderedList") continue;
    if (node.attrs.multilevel === true
      && node.attrs.numberingStyle === "decimal"
      && node.attrs.type === "1") continue;
    transaction.setNodeMarkup(position, undefined, {
      ...node.attrs,
      multilevel: true,
      numberingStyle: "decimal",
      type: "1"
    });
    changed = true;
  }
  return changed ? transaction.scrollIntoView() : null;
}

export const NotepadTableFormats = Extension.create({
  name: "notepadTableFormat",

  addGlobalAttributes() {
    return [
      {
        types: ["table"],
        attributes: {
          tableStyle: controlledEnumAttribute(
            "data-notepad-table-style",
            "plainGrid",
            isNotepadTableStyle
          ),
          layoutMode: controlledEnumAttribute(
            "data-notepad-table-layout",
            "fixed",
            isNotepadTableLayoutMode,
            (value: NotepadTableLayoutMode) => ({ style: `table-layout: ${value}` })
          ),
          widthPct: {
            default: 100,
            parseHTML: (element: HTMLElement) => {
              const value = Number(element.getAttribute("data-notepad-table-width-pct"));
              return Number.isInteger(value) && value >= 25 && value <= 100 ? value : 100;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.widthPct;
              return Number.isInteger(value) && Number(value) >= 25 && Number(value) <= 100
                ? {
                    "data-notepad-table-width-pct": String(value),
                    style: `width: ${String(value)}%`
                  }
                : {};
            }
          },
          alignment: controlledEnumAttribute(
            "data-notepad-table-alignment",
            "left",
            isNotepadTableAlignment
          ),
          leftIndentMm: {
            default: 0,
            parseHTML: (element: HTMLElement) => {
              const value = Number(element.getAttribute("data-notepad-table-left-indent-mm"));
              return isNotepadTableFormatAttributes({ leftIndentMm: value }) ? value : 0;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.leftIndentMm;
              return typeof value === "number" && isNotepadTableFormatAttributes({ leftIndentMm: value })
                ? { "data-notepad-table-left-indent-mm": String(value) }
                : {};
            }
          },
          cellSpacingPt: {
            default: 0,
            parseHTML: (element: HTMLElement) => {
              const value = Number(element.getAttribute("data-notepad-table-cell-spacing-pt"));
              return isNotepadTableFormatAttributes({ cellSpacingPt: value }) ? value : 0;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.cellSpacingPt;
              return typeof value === "number" && isNotepadTableFormatAttributes({ cellSpacingPt: value })
                ? { "data-notepad-table-cell-spacing-pt": String(value) }
                : {};
            }
          },
          repeatHeaderRows: controlledBooleanAttribute("data-notepad-repeat-header-rows", true),
          allowRowBreakAcrossPages: controlledBooleanAttribute("data-notepad-allow-row-break", true)
        }
      },
      {
        types: ["tableRow"],
        attributes: {
          minimumHeightPt: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const raw = element.getAttribute("data-notepad-row-minimum-height-pt");
              const value = raw === null ? null : Number(raw);
              return isNotepadTableRowFormatAttributes({ minimumHeightPt: value }) ? value : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.minimumHeightPt;
              return typeof value === "number" && isNotepadTableRowFormatAttributes({ minimumHeightPt: value })
                ? {
                    "data-notepad-row-minimum-height-pt": String(value),
                    style: `height: ${value}pt`
                  }
                : {};
            }
          }
        }
      },
      {
        types: ["tableCell", "tableHeader"],
        attributes: {
          align: controlledEnumAttribute(
            "data-notepad-cell-horizontal-align",
            "left",
            isNotepadTableCellHorizontalAlignment,
            (value: NotepadTableCellHorizontalAlignment) => ({ style: `text-align: ${value}` })
          ),
          wrapText: {
            default: true,
            parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-cell-wrap-text") !== "false",
            renderHTML: (attributes: Record<string, unknown>) => {
              const wrap = attributes.wrapText !== false;
              return {
                "data-notepad-cell-wrap-text": String(wrap),
                style: wrap ? "white-space: normal" : "white-space: nowrap; overflow-wrap: normal"
              };
            }
          },
          verticalAlign: controlledEnumAttribute(
            "data-notepad-cell-vertical-align",
            "top",
            isNotepadTableCellVerticalAlignment,
            (value: NotepadTableCellVerticalAlignment) => ({ style: `vertical-align: ${value}` })
          ),
          textDirection: {
            default: "horizontal",
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute("data-notepad-cell-text-direction");
              return isNotepadTableCellTextDirection(value) ? value : "horizontal";
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value: NotepadTableCellTextDirection = isNotepadTableCellTextDirection(attributes.textDirection)
                ? attributes.textDirection
                : "horizontal";
              return {
                "data-notepad-cell-text-direction": value,
                style: value === "horizontal"
                  ? "writing-mode: horizontal-tb; text-orientation: mixed"
                  : `writing-mode: ${value === "verticalRl" ? "vertical-rl" : "vertical-lr"}; text-orientation: mixed`
              };
            }
          },
          backgroundColor: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute("data-notepad-cell-background-color");
              return isNotepadTableCellFormatAttributes({ backgroundColor: value }) ? value : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.backgroundColor;
              return typeof value === "string" && isNotepadTableCellFormatAttributes({ backgroundColor: value })
                ? {
                    "data-notepad-cell-background-color": value,
                    style: `background-color: ${value}`
                  }
                : {};
              }
          },
          borderStyle: tableCellBorderAttribute("borderStyle", "data-notepad-cell-border-style"),
          borderColor: tableCellBorderAttribute("borderColor", "data-notepad-cell-border-color"),
          borderWidthPt: tableCellBorderAttribute("borderWidthPt", "data-notepad-cell-border-width-pt"),
          borderSides: tableCellBorderSidesAttribute(),
          paddingTopPt: tableCellPaddingAttribute("paddingTopPt", "data-notepad-cell-padding-top-pt", "padding-top"),
          paddingRightPt: tableCellPaddingAttribute("paddingRightPt", "data-notepad-cell-padding-right-pt", "padding-right"),
          paddingBottomPt: tableCellPaddingAttribute("paddingBottomPt", "data-notepad-cell-padding-bottom-pt", "padding-bottom"),
          paddingLeftPt: tableCellPaddingAttribute("paddingLeftPt", "data-notepad-cell-padding-left-pt", "padding-left")
        }
      }
    ];
  },

  addCommands() {
    return {
      setNotepadTableFormat: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadTableFormatTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      setNotepadTableCellFormat: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadTableCellFormatTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      setNotepadTableRowFormat: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadTableRowFormatTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

/**
 * Tiptap's resizable TableView owns the table DOM and does not project global
 * extension attributes when a table node is updated. Keep that dependency
 * detail inside the runtime adapter and expose only governed Notepad attrs.
 */
export class PlatformNotepadTableView extends TableView {
  constructor(
    node: ProseMirrorNode,
    cellMinWidth: number,
    view?: EditorView,
    htmlAttributes: Record<string, unknown> = {}
  ) {
    super(node, cellMinWidth, view, htmlAttributes);
    this.projectNotepadAttributes(node);
  }

  override update(node: ProseMirrorNode): boolean {
    if (!super.update(node)) return false;
    this.projectNotepadAttributes(node);
    return true;
  }

  private projectNotepadAttributes(node: ProseMirrorNode): void {
    const tableStyle = isNotepadTableStyle(node.attrs.tableStyle)
      ? node.attrs.tableStyle
      : "plainGrid";
    const layoutMode = isNotepadTableLayoutMode(node.attrs.layoutMode)
      ? node.attrs.layoutMode
      : "fixed";
    const widthPct = Number.isInteger(node.attrs.widthPct)
      && Number(node.attrs.widthPct) >= 25
      && Number(node.attrs.widthPct) <= 100
      ? Number(node.attrs.widthPct)
      : 100;
    const alignment: NotepadTableAlignment = isNotepadTableAlignment(node.attrs.alignment)
      ? node.attrs.alignment
      : "left";
    const leftIndentMm = typeof node.attrs.leftIndentMm === "number"
      && isNotepadTableFormatAttributes({ leftIndentMm: node.attrs.leftIndentMm })
      ? node.attrs.leftIndentMm
      : 0;
    const cellSpacingPt = typeof node.attrs.cellSpacingPt === "number"
      && isNotepadTableFormatAttributes({ cellSpacingPt: node.attrs.cellSpacingPt })
      ? node.attrs.cellSpacingPt
      : 0;
    this.table.setAttribute("data-notepad-table-style", tableStyle);
    this.table.setAttribute("data-notepad-table-layout", layoutMode);
    this.table.setAttribute("data-notepad-table-width-pct", String(widthPct));
    this.table.setAttribute("data-notepad-table-alignment", alignment);
    this.table.setAttribute("data-notepad-table-left-indent-mm", String(leftIndentMm));
    this.table.setAttribute("data-notepad-table-cell-spacing-pt", String(cellSpacingPt));
    this.table.setAttribute("data-notepad-repeat-header-rows", String(node.attrs.repeatHeaderRows !== false));
    this.table.setAttribute("data-notepad-allow-row-break", String(node.attrs.allowRowBreakAcrossPages !== false));
    this.table.style.tableLayout = layoutMode;
    this.table.style.width = `${String(widthPct)}%`;
    this.table.style.maxWidth = alignment === "left" && leftIndentMm > 0
      ? `calc(100% - ${String(leftIndentMm)}mm)`
      : "100%";
    this.table.style.marginLeft = alignment === "right" || alignment === "center"
      ? "auto"
      : `${String(leftIndentMm)}mm`;
    this.table.style.marginRight = alignment === "center" ? "auto" : "0px";
    this.table.style.borderCollapse = cellSpacingPt > 0 ? "separate" : "collapse";
    this.table.style.borderSpacing = cellSpacingPt > 0 ? `${String(cellSpacingPt)}pt` : "0px";
  }
}

export function notepadTableFormatTransaction(
  state: EditorState,
  patch: NotepadTableFormatAttributes
): Transaction | null {
  if (!isNotepadTableFormatAttributes(patch)) return null;
  const position = ancestorNodePosition(state.selection.$from, "table")
    ?? selectedNodePosition(state, "table");
  if (position === null) return null;
  const node = state.doc.nodeAt(position);
  if (!node || node.type.name !== "table") return null;
  const attributes = {
    ...node.attrs,
    tableStyle: patch.tableStyle === undefined
      ? node.attrs.tableStyle
      : patch.tableStyle ?? "plainGrid",
    layoutMode: patch.layoutMode === undefined
      ? node.attrs.layoutMode
      : patch.layoutMode ?? "fixed",
    widthPct: patch.widthPct === undefined
      ? node.attrs.widthPct
      : patch.widthPct ?? 100,
    alignment: patch.alignment === undefined
      ? node.attrs.alignment
      : patch.alignment ?? "left",
    leftIndentMm: patch.leftIndentMm === undefined
      ? node.attrs.leftIndentMm
      : patch.leftIndentMm ?? 0,
    cellSpacingPt: patch.cellSpacingPt === undefined
      ? node.attrs.cellSpacingPt
      : patch.cellSpacingPt ?? 0,
    repeatHeaderRows: patch.repeatHeaderRows === undefined
      ? node.attrs.repeatHeaderRows
      : patch.repeatHeaderRows ?? true,
    allowRowBreakAcrossPages: patch.allowRowBreakAcrossPages === undefined
      ? node.attrs.allowRowBreakAcrossPages
      : patch.allowRowBreakAcrossPages ?? true
  };
  if (!isNotepadTableFormatAttributes({
    tableStyle: attributes.tableStyle,
    layoutMode: attributes.layoutMode,
    widthPct: attributes.widthPct,
    alignment: attributes.alignment,
    leftIndentMm: attributes.leftIndentMm,
    cellSpacingPt: attributes.cellSpacingPt,
    repeatHeaderRows: attributes.repeatHeaderRows,
    allowRowBreakAcrossPages: attributes.allowRowBreakAcrossPages
  })) return null;
  if (node.attrs.tableStyle === attributes.tableStyle
    && node.attrs.layoutMode === attributes.layoutMode
    && node.attrs.widthPct === attributes.widthPct
    && node.attrs.alignment === attributes.alignment
    && node.attrs.leftIndentMm === attributes.leftIndentMm
    && node.attrs.cellSpacingPt === attributes.cellSpacingPt
    && node.attrs.repeatHeaderRows === attributes.repeatHeaderRows
    && node.attrs.allowRowBreakAcrossPages === attributes.allowRowBreakAcrossPages) return null;
  return state.tr
    .setNodeMarkup(position, undefined, attributes)
    .setMeta("notepadTableFormat", true)
    .scrollIntoView();
}

export function notepadTableCellFormatTransaction(
  state: EditorState,
  patch: NotepadTableCellFormatAttributes
): Transaction | null {
  if (!isNotepadTableCellFormatAttributes(patch)) return null;
  const positions = new Set<number>();
  for (const resolved of [state.selection.$from, state.selection.$to]) {
    const position = ancestorNodePosition(resolved, "tableCell")
      ?? ancestorNodePosition(resolved, "tableHeader");
    if (position !== null) positions.add(position);
  }
  if (!state.selection.empty) {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type.name === "tableCell" || node.type.name === "tableHeader") positions.add(position);
    });
  }
  const selectedCell = selectedNodePosition(state, "tableCell")
    ?? selectedNodePosition(state, "tableHeader");
  if (selectedCell !== null) positions.add(selectedCell);
  if (!positions.size) return null;
  const transaction = state.tr.setMeta("notepadTableCellFormat", true);
  let changed = false;
  for (const position of [...positions].sort((left, right) => right - left)) {
    const node = state.doc.nodeAt(position);
    if (!node || (node.type.name !== "tableCell" && node.type.name !== "tableHeader")) continue;
    const attributes = {
      ...node.attrs,
      align: patch.align === undefined ? node.attrs.align : patch.align,
      wrapText: patch.wrapText === undefined ? node.attrs.wrapText : patch.wrapText,
      verticalAlign: patch.verticalAlign === undefined ? node.attrs.verticalAlign : patch.verticalAlign,
      textDirection: patch.textDirection === undefined ? node.attrs.textDirection : patch.textDirection,
      backgroundColor: patch.backgroundColor === undefined ? node.attrs.backgroundColor : patch.backgroundColor,
      borderStyle: patch.borderStyle === undefined ? node.attrs.borderStyle : patch.borderStyle,
      borderColor: patch.borderColor === undefined ? node.attrs.borderColor : patch.borderColor,
      borderWidthPt: patch.borderWidthPt === undefined ? node.attrs.borderWidthPt : patch.borderWidthPt,
      borderSides: patch.borderSides === undefined ? node.attrs.borderSides : patch.borderSides,
      paddingTopPt: patch.paddingTopPt === undefined ? node.attrs.paddingTopPt : patch.paddingTopPt,
      paddingRightPt: patch.paddingRightPt === undefined ? node.attrs.paddingRightPt : patch.paddingRightPt,
      paddingBottomPt: patch.paddingBottomPt === undefined ? node.attrs.paddingBottomPt : patch.paddingBottomPt,
      paddingLeftPt: patch.paddingLeftPt === undefined ? node.attrs.paddingLeftPt : patch.paddingLeftPt
    };
    if (attributes.borderStyle === null || attributes.borderStyle === "none") {
      attributes.borderStyle = null;
      attributes.borderColor = null;
      attributes.borderWidthPt = null;
      attributes.borderSides = null;
    } else if (typeof attributes.borderStyle === "string") {
      attributes.borderColor = typeof attributes.borderColor === "string" ? attributes.borderColor : "#5f6b7c";
      attributes.borderWidthPt = typeof attributes.borderWidthPt === "number" ? attributes.borderWidthPt : 1;
      attributes.borderSides = Array.isArray(attributes.borderSides)
        ? attributes.borderSides
        : [...NOTEPAD_TABLE_CELL_BORDER_SIDES];
    }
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
    })) continue;
    if (Object.entries(patch).every(([name, value]) => node.attrs[name] === value)) continue;
    transaction.setNodeMarkup(position, undefined, attributes);
    changed = true;
  }
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadTableRowFormatTransaction(
  state: EditorState,
  patch: NotepadTableRowFormatAttributes
): Transaction | null {
  if (!isNotepadTableRowFormatAttributes(patch)) return null;
  const positions = new Set<number>();
  for (const resolved of [state.selection.$from, state.selection.$to]) {
    const position = ancestorNodePosition(resolved, "tableRow");
    if (position !== null) positions.add(position);
  }
  if (!state.selection.empty) {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (node.type.name === "tableRow") positions.add(position);
    });
  }
  const selectedRow = selectedNodePosition(state, "tableRow");
  if (selectedRow !== null) positions.add(selectedRow);
  if (!positions.size) return null;
  const transaction = state.tr.setMeta("notepadTableRowFormat", true);
  let changed = false;
  for (const position of [...positions].sort((left, right) => right - left)) {
    const node = state.doc.nodeAt(position);
    if (!node || node.type.name !== "tableRow") continue;
    const minimumHeightPt = patch.minimumHeightPt === undefined
      ? node.attrs.minimumHeightPt
      : patch.minimumHeightPt;
    if (!isNotepadTableRowFormatAttributes({ minimumHeightPt }) || node.attrs.minimumHeightPt === minimumHeightPt) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, minimumHeightPt });
    changed = true;
  }
  return changed ? transaction.scrollIntoView() : null;
}

function ancestorNodePosition(
  resolved: ResolvedPos,
  type: string
): number | null {
  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    if (resolved.node(depth).type.name === type) return resolved.before(depth);
  }
  return null;
}

function selectedNodePosition(state: EditorState, type: string): number | null {
  return state.selection.$from.nodeAfter?.type.name === type ? state.selection.from : null;
}

function controlledEnumAttribute<T extends string>(
  attribute: string,
  defaultValue: T,
  validator: (value: unknown) => value is T,
  projection?: (value: T) => Record<string, string>
) {
  return {
    default: defaultValue,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute(attribute);
      return validator(value) ? value : defaultValue;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes[attributeNameFromDataAttribute(attribute)];
      return validator(value) ? { [attribute]: value, ...projection?.(value) } : {};
    }
  };
}

function tableCellBorderAttribute(
  property: "borderStyle" | "borderColor" | "borderWidthPt",
  dataAttribute: string
) {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute(dataAttribute);
      const value = property === "borderWidthPt" && raw !== null ? Number(raw) : raw;
      return isNotepadTableCellFormatAttributes({ [property]: value }) ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes[property];
      return value !== null && value !== undefined && isNotepadTableCellFormatAttributes({ [property]: value })
        ? { [dataAttribute]: String(value) }
        : {};
    }
  };
}

function tableCellBorderSidesAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute("data-notepad-cell-border-sides");
      const value = raw ? raw.split(",") : null;
      return isNotepadTableCellFormatAttributes({ borderSides: value }) ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const style = attributes.borderStyle;
      const color = attributes.borderColor;
      const width = attributes.borderWidthPt;
      if (typeof style !== "string" || style === "none"
        || typeof color !== "string" || typeof width !== "number") {
        return { style: "border-style: none" };
      }
      const explicitSides = Array.isArray(attributes.borderSides) ? attributes.borderSides : null;
      const sides = explicitSides ?? NOTEPAD_TABLE_CELL_BORDER_SIDES;
      const sideStyles = NOTEPAD_TABLE_CELL_BORDER_SIDES
        .map((side) => `border-${side}-style: ${sides.includes(side) ? style : "none"}`)
        .join("; ");
      return {
        ...(explicitSides ? { "data-notepad-cell-border-sides": explicitSides.join(",") } : {}),
        style: `border-color: ${color}; border-width: ${String(width)}pt; ${sideStyles}`
      };
    }
  };
}

function tableCellPaddingAttribute(
  property: "paddingTopPt" | "paddingRightPt" | "paddingBottomPt" | "paddingLeftPt",
  dataAttribute: string,
  cssProperty: string
) {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute(dataAttribute);
      const value = raw === null ? null : Number(raw);
      return isNotepadTableCellFormatAttributes({ [property]: value }) ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes[property];
      return typeof value === "number" && isNotepadTableCellFormatAttributes({ [property]: value })
        ? { [dataAttribute]: String(value), style: `${cssProperty}: ${value}pt` }
        : {};
    }
  };
}

function controlledBooleanAttribute(attribute: string, defaultValue: boolean) {
  return {
    default: defaultValue,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute(attribute);
      return value === "true" ? true : value === "false" ? false : defaultValue;
    },
    renderHTML: (attributes: Record<string, unknown>) => ({
      [attribute]: String(attributes[attributeNameFromDataAttribute(attribute)] !== false)
    })
  };
}

function attributeNameFromDataAttribute(attribute: string): string {
  if (attribute === "data-notepad-table-style") return "tableStyle";
  if (attribute === "data-notepad-table-layout") return "layoutMode";
  if (attribute === "data-notepad-table-alignment") return "alignment";
  if (attribute === "data-notepad-cell-horizontal-align") return "align";
  if (attribute === "data-notepad-repeat-header-rows") return "repeatHeaderRows";
  if (attribute === "data-notepad-allow-row-break") return "allowRowBreakAcrossPages";
  return "verticalAlign";
}
const NOTEPAD_PARAGRAPH_DECORATION_NODE_TYPES = ["paragraph", "heading"];

export const NotepadParagraphDecoration = Extension.create({
  name: "notepadParagraphDecoration",

  addGlobalAttributes() {
    return [{
      types: NOTEPAD_PARAGRAPH_DECORATION_NODE_TYPES,
      attributes: {
        paragraphBackgroundColor: paragraphDecorationAttribute("data-notepad-paragraph-background", "background-color"),
        paragraphBorderStyle: paragraphDecorationAttribute("data-notepad-paragraph-border-style", "border-style"),
        paragraphBorderColor: paragraphDecorationAttribute("data-notepad-paragraph-border-color", "border-color"),
        paragraphBorderWidthPt: paragraphDecorationAttribute("data-notepad-paragraph-border-width-pt", "border-width", "pt"),
        paragraphPaddingPt: paragraphDecorationAttribute("data-notepad-paragraph-padding-pt", "padding", "pt")
      }
    }];
  },

  addCommands() {
    return {
      setNotepadParagraphDecoration: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadParagraphDecorationTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      clearNotepadParagraphDecoration: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadParagraphDecorationTransaction(state, {
          paragraphBackgroundColor: null,
          paragraphBorderStyle: null,
          paragraphBorderColor: null,
          paragraphBorderWidthPt: null,
          paragraphPaddingPt: null
        });
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

export function notepadParagraphDecorationTransaction(
  state: EditorState,
  patch: NotepadParagraphDecorationAttributes
): Transaction | null {
  if (!isNotepadParagraphDecorationAttributes(patch)) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr.setMeta("notepadParagraphDecoration", true);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_DECORATION_NODE_TYPES.includes(node.type.name)) return;
    if (Object.entries(patch).every(([name, value]) => node.attrs[name] === value)) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, ...patch });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

function paragraphDecorationAttribute(dataAttribute: string, cssProperty: string, unit = "") {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute(dataAttribute);
      if (raw === null) return null;
      const candidate = paragraphDecorationCandidate(dataAttribute, raw);
      return isNotepadParagraphDecorationAttributes(candidate) ? Object.values(candidate)[0] : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const name = paragraphDecorationProperty(dataAttribute);
      const value = attributes[name];
      if (value === null || value === undefined || !isNotepadParagraphDecorationAttributes({ [name]: value })) return {};
      return { [dataAttribute]: String(value), style: `${cssProperty}: ${String(value)}${unit}` };
    }
  };
}

function paragraphDecorationProperty(dataAttribute: string): keyof NotepadParagraphDecorationAttributes {
  if (dataAttribute.endsWith("background")) return "paragraphBackgroundColor";
  if (dataAttribute.endsWith("border-style")) return "paragraphBorderStyle";
  if (dataAttribute.endsWith("border-color")) return "paragraphBorderColor";
  if (dataAttribute.endsWith("border-width-pt")) return "paragraphBorderWidthPt";
  return "paragraphPaddingPt";
}

function paragraphDecorationCandidate(dataAttribute: string, raw: string): NotepadParagraphDecorationAttributes {
  const property = paragraphDecorationProperty(dataAttribute);
  return { [property]: property === "paragraphBorderWidthPt" || property === "paragraphPaddingPt" ? Number(raw) : raw };
}

export function notepadProtectedCharacterTransaction(
  state: EditorState,
  character: NotepadProtectedCharacter
): Transaction | null {
  if (character !== "\u00a0" && character !== "\u2011") return null;
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.$from.parent.inlineContent) return null;
  return state.tr
    .insertText(character, selection.from, selection.to)
    .setMeta("notepadProtectedCharacter", character)
    .scrollIntoView();
}

export function notepadWordDeletionTransaction(
  state: EditorState,
  direction: NotepadWordDeleteDirection
): Transaction | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return null;
  if (!selection.empty) {
    return state.tr.deleteSelection().setMeta("notepadWordDeletion", direction).scrollIntoView();
  }
  const { $from } = selection;
  if (!$from.parent.isTextblock) return null;

  const protectedBoundary = "\ufffc";
  if (direction === "backward") {
    if ($from.parentOffset === 0) return null;
    const precedingText = $from.parent.textBetween(0, $from.parentOffset, protectedBoundary, protectedBoundary);
    const boundaryIndex = precedingText.lastIndexOf(protectedBoundary);
    const contiguousText = precedingText.slice(boundaryIndex + 1);
    const characterCount = notepadWordDeletionCharacterCount(contiguousText, "backward");
    if (characterCount === 0) return null;
    return state.tr
      .delete(selection.from - characterCount, selection.from)
      .setMeta("notepadWordDeletion", direction)
      .scrollIntoView();
  }

  if ($from.parentOffset === $from.parent.content.size) return null;
  const followingText = $from.parent.textBetween(
    $from.parentOffset,
    $from.parent.content.size,
    protectedBoundary,
    protectedBoundary
  );
  const boundaryIndex = followingText.indexOf(protectedBoundary);
  const contiguousText = boundaryIndex < 0 ? followingText : followingText.slice(0, boundaryIndex);
  const characterCount = notepadWordDeletionCharacterCount(contiguousText, "forward");
  if (characterCount === 0) return null;
  return state.tr
    .delete(selection.from, selection.from + characterCount)
    .setMeta("notepadWordDeletion", direction)
    .scrollIntoView();
}

function notepadWordDeletionCharacterCount(text: string, direction: NotepadWordDeleteDirection): number {
  if (!text) return 0;
  const segments = Array.from(new Intl.Segmenter(["zh-CN", "en-US"], { granularity: "word" }).segment(text));
  if (direction === "backward") {
    let start = text.length;
    for (let index = segments.length - 1; index >= 0; index -= 1) {
      const segment = segments[index];
      if (!segment) continue;
      start = segment.index;
      if (segment.isWordLike) break;
    }
    return text.length - start;
  }

  let end = 0;
  for (const segment of segments) {
    end = segment.index + segment.segment.length;
    if (segment.isWordLike) break;
  }
  return end;
}

export function notepadWordNavigationTransaction(
  state: EditorState,
  direction: NotepadWordNavigationDirection,
  extend = false
): Transaction | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return null;
  if (!extend && !selection.empty) {
    const target = direction === "backward" ? selection.from : selection.to;
    return state.tr
      .setSelection(TextSelection.create(state.doc, target))
      .setMeta("notepadWordNavigation", direction);
  }

  const { $head } = selection;
  if (!$head.parent.isTextblock) return null;
  const protectedBoundary = "\ufffc";
  let target: number;
  if (direction === "backward") {
    if ($head.parentOffset === 0) return null;
    const precedingText = $head.parent.textBetween(0, $head.parentOffset, protectedBoundary, protectedBoundary);
    const boundaryIndex = precedingText.lastIndexOf(protectedBoundary);
    const contiguousText = precedingText.slice(boundaryIndex + 1);
    const characterCount = notepadWordDeletionCharacterCount(contiguousText, "backward");
    if (characterCount === 0) return null;
    target = selection.head - characterCount;
  } else {
    if ($head.parentOffset === $head.parent.content.size) return null;
    const followingText = $head.parent.textBetween(
      $head.parentOffset,
      $head.parent.content.size,
      protectedBoundary,
      protectedBoundary
    );
    const boundaryIndex = followingText.indexOf(protectedBoundary);
    const contiguousText = boundaryIndex < 0 ? followingText : followingText.slice(0, boundaryIndex);
    const characterCount = notepadForwardWordNavigationCharacterCount(contiguousText);
    if (characterCount === 0) return null;
    target = selection.head + characterCount;
  }

  return state.tr
    .setSelection(TextSelection.create(state.doc, extend ? selection.anchor : target, target))
    .setMeta("notepadWordNavigation", direction);
}

function notepadForwardWordNavigationCharacterCount(text: string): number {
  if (!text) return 0;
  const segments = Array.from(new Intl.Segmenter(["zh-CN", "en-US"], { granularity: "word" }).segment(text));
  const first = segments[0];
  if (!first) return 0;
  if (!first.isWordLike) {
    return segments.find((segment) => segment.isWordLike)?.index ?? text.length;
  }
  return segments.slice(1).find((segment) => segment.isWordLike)?.index ?? text.length;
}

export function notepadDocumentNavigationTransaction(
  state: EditorState,
  direction: NotepadDocumentNavigationDirection,
  extend = false
): Transaction | null {
  const targetSelection = direction === "start"
    ? Selection.findFrom(state.doc.resolve(0), 1, true)
    : Selection.findFrom(state.doc.resolve(state.doc.content.size), -1, true);
  if (!(targetSelection instanceof TextSelection)) return null;

  if (extend) {
    if (!(state.selection instanceof TextSelection)) return null;
    const target = direction === "start" ? targetSelection.from : targetSelection.to;
    return state.tr
      .setSelection(TextSelection.create(state.doc, state.selection.anchor, target))
      .setMeta("notepadDocumentNavigation", direction);
  }

  return state.tr
    .setSelection(targetSelection)
    .setMeta("notepadDocumentNavigation", direction);
}

export function notepadParagraphNavigationTransaction(
  state: EditorState,
  direction: NotepadParagraphNavigationDirection,
  extend = false
): Transaction | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return null;
  if (!extend && !selection.empty) {
    const target = direction === "previous" ? selection.from : selection.to;
    return state.tr
      .setSelection(TextSelection.create(state.doc, target))
      .setMeta("notepadParagraphNavigation", direction);
  }

  const textblocks: Array<{ from: number; to: number }> = [];
  state.doc.descendants((node, position) => {
    if (node.isTextblock) {
      textblocks.push({ from: position + 1, to: position + node.nodeSize - 1 });
      return false;
    }
    return true;
  });
  const currentIndex = textblocks.findIndex(({ from, to }) => selection.head >= from && selection.head <= to);
  if (currentIndex < 0) return null;
  const current = textblocks[currentIndex];
  if (!current) return null;

  let target: number;
  if (direction === "previous") {
    target = selection.head > current.from
      ? current.from
      : (textblocks[currentIndex - 1]?.from ?? current.from);
  } else {
    target = textblocks[currentIndex + 1]?.from ?? current.to;
  }

  return state.tr
    .setSelection(TextSelection.create(state.doc, extend ? selection.anchor : target, target))
    .setMeta("notepadParagraphNavigation", direction);
}

export interface NotepadLastEditPluginState {
  position: number | null;
}

const NOTEPAD_LAST_EDIT_PLUGIN_KEY = new PluginKey<NotepadLastEditPluginState>("notepadLastEdit");

export function notepadLastEditNavigationTransaction(state: EditorState): Transaction | null {
  const position = NOTEPAD_LAST_EDIT_PLUGIN_KEY.getState(state)?.position;
  if (position === null || position === undefined) return null;
  const resolved = state.doc.resolve(Math.max(0, Math.min(state.doc.content.size, position)));
  const target = Selection.findFrom(resolved, -1, true) ?? Selection.findFrom(resolved, 1, true);
  if (!(target instanceof TextSelection)) return null;
  return state.tr
    .setSelection(target)
    .setMeta("notepadLastEditNavigation", true)
    .scrollIntoView();
}

export function createNotepadLastEditPlugin(): Plugin<NotepadLastEditPluginState> {
  return new Plugin<NotepadLastEditPluginState>({
    key: NOTEPAD_LAST_EDIT_PLUGIN_KEY,
    state: {
      init: () => ({ position: null }),
      apply: (transaction, current) => {
        const mappedPosition = current.position === null
          ? null
          : transaction.mapping.map(current.position, 1);
        const syncMeta = transaction.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
        if (!transaction.docChanged || syncMeta?.isChangeOrigin) {
          return { position: mappedPosition };
        }
        return { position: transaction.selection.head };
      }
    }
  });
}

export const NotepadLastEditNavigation = Extension.create({
  name: "notepadLastEditNavigation",

  addCommands() {
    return {
      navigateToLastNotepadEdit: () => ({ state, dispatch }) => {
        const transaction = notepadLastEditNavigationTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }
    };
  },

  addKeyboardShortcuts() {
    return {
      "Shift-F5": () => {
        this.editor.commands.navigateToLastNotepadEdit();
        return true;
      }
    };
  },

  addProseMirrorPlugins() {
    return [createNotepadLastEditPlugin()];
  }
});

export type NotepadRepeatFormattingCommand =
  | { kind: "textStyle"; patch: NotepadTextStyleAttributes }
  | { kind: "fontSizeStep" | "fontSizeNudge"; direction: -1 | 1 }
  | { kind: "underline"; patch: NotepadUnderlineAttributes }
  | { kind: "strike"; patch: NotepadStrikeAttributes }
  | { kind: "paragraphFormat"; patch: NotepadParagraphFormatAttributes }
  | { kind: "paragraphIndent" | "firstLineIndent" | "hangingIndent"; direction: -1 | 1 };

export interface NotepadRepeatFormattingPluginState {
  command: NotepadRepeatFormattingCommand | null;
}

const NOTEPAD_REPEAT_FORMATTING_PLUGIN_KEY = new PluginKey<NotepadRepeatFormattingPluginState>("notepadRepeatFormatting");

function isNotepadRepeatFormattingCommand(value: unknown): value is NotepadRepeatFormattingCommand {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown; patch?: unknown; direction?: unknown };
  if (candidate.kind === "textStyle") return isNotepadTextStyleAttributes(candidate.patch);
  if (candidate.kind === "underline") return isNotepadUnderlineAttributes(candidate.patch);
  if (candidate.kind === "strike") return isNotepadStrikeAttributes(candidate.patch);
  if (candidate.kind === "paragraphFormat") return isNotepadParagraphFormatAttributes(candidate.patch);
  if (candidate.kind === "fontSizeStep" || candidate.kind === "fontSizeNudge"
    || candidate.kind === "paragraphIndent" || candidate.kind === "firstLineIndent"
    || candidate.kind === "hangingIndent") {
    return candidate.direction === -1 || candidate.direction === 1;
  }
  return false;
}

export function notepadRepeatFormattingTransaction(state: EditorState): Transaction | null {
  const command = NOTEPAD_REPEAT_FORMATTING_PLUGIN_KEY.getState(state)?.command;
  if (!command) return null;
  switch (command.kind) {
    case "textStyle": return notepadTextStyleTransaction(state, command.patch);
    case "fontSizeStep": return notepadStepFontSizeTransaction(state, command.direction);
    case "fontSizeNudge": return notepadNudgeFontSizeTransaction(state, command.direction);
    case "underline": return notepadUnderlineTransaction(state, command.patch);
    case "strike": return notepadStrikeTransaction(state, command.patch);
    case "paragraphFormat": return notepadParagraphFormatTransaction(state, command.patch);
    case "paragraphIndent": return notepadAdjustParagraphIndentTransaction(state, command.direction);
    case "firstLineIndent": return notepadAdjustFirstLineIndentTransaction(state, command.direction);
    case "hangingIndent": return notepadAdjustHangingIndentTransaction(state, command.direction);
  }
}

export function createNotepadRepeatFormattingPlugin(): Plugin<NotepadRepeatFormattingPluginState> {
  return new Plugin<NotepadRepeatFormattingPluginState>({
    key: NOTEPAD_REPEAT_FORMATTING_PLUGIN_KEY,
    state: {
      init: () => ({ command: null }),
      apply: (transaction, current) => {
        const syncMeta = transaction.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined;
        if (syncMeta?.isChangeOrigin) return current;
        const command = transaction.getMeta("notepadRepeatFormattingCommand");
        if (isNotepadRepeatFormattingCommand(command)) return { command };
        return transaction.docChanged ? { command: null } : current;
      }
    }
  });
}

export const NotepadRepeatFormatting = Extension.create({
  name: "notepadRepeatFormatting",

  addCommands() {
    return {
      repeatLastNotepadFormatting: () => ({ state, dispatch }) => {
        const transaction = notepadRepeatFormattingTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }
    };
  },

  addKeyboardShortcuts() {
    return {
      F4: () => {
        this.editor.commands.repeatLastNotepadFormatting();
        return true;
      }
    };
  },

  addProseMirrorPlugins() {
    return [createNotepadRepeatFormattingPlugin()];
  }
});

export const NotepadParagraphFormat = Extension.create({
  name: "notepadParagraphFormat",

  addGlobalAttributes() {
    return [{
      types: NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES,
      attributes: {
        lineSpacing: paragraphFormatAttribute("data-notepad-line-spacing", "line-height", 1, 3, 20),
        lineSpacingMode: exactLineSpacingModeAttribute(),
        exactLineSpacingPt: exactLineSpacingValueAttribute(),
        paragraphDirection: paragraphDirectionAttribute(),
        justificationMode: justificationModeAttribute(),
        lastLineAlignment: lastLineAlignmentAttribute(),
        spaceBeforePt: paragraphFormatAttribute("data-notepad-space-before-pt", "margin-top", 0, 144, 2, "pt"),
        spaceAfterPt: paragraphFormatAttribute("data-notepad-space-after-pt", "margin-bottom", 0, 144, 2, "pt"),
        leftIndentMm: paragraphFormatAttribute("data-notepad-left-indent-mm", "margin-left", 0, 100, 10, "mm"),
        rightIndentMm: paragraphFormatAttribute("data-notepad-right-indent-mm", "margin-right", 0, 100, 10, "mm"),
        firstLineIndentMm: paragraphFormatAttribute("data-notepad-first-line-indent-mm", "text-indent", -50, 100, 10, "mm"),
        tabIntervalMm: paragraphFormatAttribute("data-notepad-tab-interval-mm", "tab-size", 5, 40, 2, "mm"),
        tabStops: tabStopsAttribute(),
        compactSpacing: compactParagraphSpacingAttribute()
      }
    }];
  },

  addCommands() {
    return {
      setNotepadParagraphFormat: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadParagraphFormatTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      clearNotepadParagraphFormat: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadClearDirectParagraphFormattingTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      adjustNotepadParagraphIndent: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadAdjustParagraphIndentTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      adjustNotepadContextualIndent: (direction) => ({ state, dispatch, commands }) => {
        const context = notepadSelectionListContext(state);
        const adjustContainerIndent = () => {
          const transaction = notepadAdjustParagraphIndentTransaction(state, direction);
          if (!transaction) return false;
          dispatch?.(transaction);
          return true;
        };
        if (!context.onlyLists) return adjustContainerIndent();
        if (context.listCount > 1 || state.selection instanceof AllSelection
          || (direction < 0 && context.hasContainerIndent)) {
          return adjustContainerIndent();
        }
        const changedListLevel = direction > 0
          ? commands.sinkListItem("listItem")
          : commands.liftListItem("listItem");
        return changedListLevel || adjustContainerIndent();
      },
      adjustNotepadFirstLineIndent: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadAdjustFirstLineIndentTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      adjustNotepadHangingIndent: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadAdjustHangingIndentTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      toggleNotepadParagraphSpaceBefore: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadToggleParagraphSpaceBeforeTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      insertNotepadTab: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const { $from } = state.selection;
        if ($from.depth !== 1 || ($from.parent.type.name !== "paragraph" && $from.parent.type.name !== "heading")) {
          return false;
        }
        dispatch?.(state.tr.insertText("\t").setMeta("notepadTab", true).scrollIntoView());
        return true;
      }),
      insertNotepadProtectedCharacter: (character) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadProtectedCharacterTransaction(state, character);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      deleteNotepadWord: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadWordDeletionTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      navigateNotepadWord: (direction, extend = false) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadWordNavigationTransaction(state, direction, extend);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      navigateNotepadDocument: (direction, extend = false) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadDocumentNavigationTransaction(state, direction, extend);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      navigateNotepadParagraph: (direction, extend = false) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadParagraphNavigationTransaction(state, direction, extend);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  },

  addKeyboardShortcuts() {
    const setLineSpacing = (lineSpacing: 1 | 1.5 | 2) => this.editor.commands.setNotepadParagraphFormat({
      lineSpacing,
      lineSpacingMode: null,
      exactLineSpacingPt: null
    });
    const toggleBaselinePosition = (baselinePosition: "superscript" | "subscript") => {
      const active = notepadSelectionUniformMarkAttribute(
        this.editor.state,
        "textStyle",
        "baselinePosition"
      ) === baselinePosition;
      return this.editor.commands.setNotepadTextStyle({ baselinePosition: active ? null : baselinePosition });
    };
    const toggleCharacterCase = (characterCase: "uppercase" | "smallCaps") => {
      const active = notepadSelectionUniformMarkAttribute(
        this.editor.state,
        "textStyle",
        "characterCase"
      ) === characterCase;
      return this.editor.commands.setNotepadTextStyle({ characterCase: active ? null : characterCase });
    };
    const adjustIndent = (direction: -1 | 1) => this.editor.commands.adjustNotepadContextualIndent(direction);
    const handleTab = (direction: -1 | 1) => {
      if (notepadSelectionListContext(this.editor.state).onlyLists) {
        return this.editor.commands.adjustNotepadContextualIndent(direction);
      }
      const { selection } = this.editor.state;
      const { $from } = selection;
      const paragraphStart = selection.empty
        && $from.depth === 1
        && ($from.parent.type.name === "paragraph" || $from.parent.type.name === "heading")
        && $from.parentOffset === 0;
      if (paragraphStart) {
        this.editor.commands.adjustNotepadFirstLineIndent(direction);
        return true;
      }
      return direction > 0 ? this.editor.commands.insertNotepadTab() : false;
    };
    return {
      Tab: () => handleTab(1),
      "Shift-Tab": () => handleTab(-1),
      "Mod-l": () => this.editor.commands.setTextAlign("left"),
      "Mod-e": () => this.editor.commands.setTextAlign("center"),
      "Mod-r": () => this.editor.commands.setTextAlign("right"),
      "Mod-j": () => this.editor.commands.setTextAlign("justify"),
      "Mod-1": () => setLineSpacing(1),
      "Mod-2": () => setLineSpacing(2),
      "Mod-5": () => setLineSpacing(1.5),
      "Mod-m": () => adjustIndent(1),
      "Mod-Shift-m": () => adjustIndent(-1),
      "Mod-t": () => this.editor.commands.adjustNotepadHangingIndent(1),
      "Mod-Shift-t": () => this.editor.commands.adjustNotepadHangingIndent(-1),
      "Mod-0": () => this.editor.commands.toggleNotepadParagraphSpaceBefore(),
      "Mod-Shift-l": () => this.editor.commands.toggleNotepadList("bulletList"),
      "Mod-Shift-Space": () => this.editor.commands.insertNotepadProtectedCharacter("\u00a0"),
      "Mod-Shift-_": () => this.editor.commands.insertNotepadProtectedCharacter("\u2011"),
      "Mod-Backspace": () => this.editor.commands.deleteNotepadWord("backward"),
      "Mod-Delete": () => this.editor.commands.deleteNotepadWord("forward"),
      "Mod-ArrowLeft": () => this.editor.commands.navigateNotepadWord("backward"),
      "Mod-ArrowRight": () => this.editor.commands.navigateNotepadWord("forward"),
      "Mod-Shift-ArrowLeft": () => this.editor.commands.navigateNotepadWord("backward", true),
      "Mod-Shift-ArrowRight": () => this.editor.commands.navigateNotepadWord("forward", true),
      "Mod-Home": () => this.editor.commands.navigateNotepadDocument("start"),
      "Mod-End": () => this.editor.commands.navigateNotepadDocument("end"),
      "Mod-Shift-Home": () => this.editor.commands.navigateNotepadDocument("start", true),
      "Mod-Shift-End": () => this.editor.commands.navigateNotepadDocument("end", true),
      "Mod-ArrowUp": () => this.editor.commands.navigateNotepadParagraph("previous"),
      "Mod-ArrowDown": () => this.editor.commands.navigateNotepadParagraph("next"),
      "Mod-Shift-ArrowUp": () => this.editor.commands.navigateNotepadParagraph("previous", true),
      "Mod-Shift-ArrowDown": () => this.editor.commands.navigateNotepadParagraph("next", true),
      "Mod-=": () => toggleBaselinePosition("subscript"),
      "Mod-Shift-=": () => toggleBaselinePosition("superscript"),
      "Mod-Shift-a": () => toggleCharacterCase("uppercase"),
      "Mod-Shift-k": () => toggleCharacterCase("smallCaps"),
      "Mod-q": () => this.editor.commands.clearNotepadParagraphFormat()
    };
  }
});

export const NotepadDropCap = Extension.create({
  name: "notepadDropCap",

  addGlobalAttributes() {
    return [{
      types: ["paragraph"],
      attributes: {
        dropCapMode: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const mode = element.getAttribute("data-notepad-drop-cap");
            return isNotepadDropCapAttributes({
              dropCapMode: mode,
              dropCapLines: Number(element.getAttribute("data-notepad-drop-cap-lines"))
            }) ? mode : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => typeof attributes.dropCapMode === "string"
            && typeof attributes.dropCapLines === "number"
            && isNotepadDropCapAttributes({
              dropCapMode: attributes.dropCapMode,
              dropCapLines: attributes.dropCapLines
            }) ? { "data-notepad-drop-cap": attributes.dropCapMode } : {}
        },
        dropCapLines: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const mode = element.getAttribute("data-notepad-drop-cap");
            const lines = Number(element.getAttribute("data-notepad-drop-cap-lines"));
            return isNotepadDropCapAttributes({ dropCapMode: mode, dropCapLines: lines }) ? lines : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => typeof attributes.dropCapMode === "string"
            && typeof attributes.dropCapLines === "number"
            && isNotepadDropCapAttributes({
              dropCapMode: attributes.dropCapMode,
              dropCapLines: attributes.dropCapLines
            }) ? {
            "data-notepad-drop-cap-lines": String(attributes.dropCapLines),
            style: `--notepad-drop-cap-lines: ${attributes.dropCapLines}`
          } : {}
        }
      }
    }];
  },

  addCommands() {
    return {
      setNotepadDropCap: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadDropCapTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      clearNotepadDropCap: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadDropCapTransaction(state, { dropCapMode: null, dropCapLines: null });
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

export const NotepadTextFlow = Extension.create({
  name: "notepadTextFlow",

  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading"],
      attributes: {
        lineBreakMode: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-line-break");
            return isNotepadTextFlowAttributes({ lineBreakMode: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.lineBreakMode;
            if (!isNotepadTextFlowAttributes({ lineBreakMode: value }) || value === null || value === undefined) return {};
            const style = value === "keepWords"
              ? "word-break: keep-all; overflow-wrap: normal"
              : value === "breakAnywhere"
                ? "word-break: normal; overflow-wrap: anywhere"
                : "word-break: normal; overflow-wrap: normal";
            return { "data-notepad-line-break": value, style };
          }
        },
        hyphenation: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-hyphenation");
            return isNotepadTextFlowAttributes({ hyphenation: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.hyphenation;
            return isNotepadTextFlowAttributes({ hyphenation: value }) && value !== null && value !== undefined
              ? { "data-notepad-hyphenation": value, style: `hyphens: ${value}` }
              : {};
          }
        },
        textWrapStyle: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-text-wrap-style");
            return isNotepadTextFlowAttributes({ textWrapStyle: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.textWrapStyle;
            return isNotepadTextFlowAttributes({ textWrapStyle: value }) && value !== null && value !== undefined
              ? { "data-notepad-text-wrap-style": value, style: `text-wrap-style: ${value}` }
              : {};
          }
        },
        cjkPunctuationSpacing: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-cjk-punctuation-spacing");
            return isNotepadTextFlowAttributes({ cjkPunctuationSpacing: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.cjkPunctuationSpacing;
            if (!isNotepadTextFlowAttributes({ cjkPunctuationSpacing: value }) || value === null || value === undefined) return {};
            const cssValue = value === "trimStart" ? "trim-start" : value === "spaceAll" ? "space-all" : "normal";
            return {
              "data-notepad-cjk-punctuation-spacing": value,
              style: `text-spacing-trim: ${cssValue}`
            };
          }
        },
        cjkTextAutospace: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-cjk-text-autospace");
            return isNotepadTextFlowAttributes({ cjkTextAutospace: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.cjkTextAutospace;
            return isNotepadTextFlowAttributes({ cjkTextAutospace: value }) && value !== null && value !== undefined
              ? { "data-notepad-cjk-text-autospace": value, style: `text-autospace: ${value}` }
              : {};
          }
        },
        cjkLineBreakRule: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute("data-notepad-cjk-line-break-rule");
            return isNotepadTextFlowAttributes({ cjkLineBreakRule: value }) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) => {
            const value = attributes.cjkLineBreakRule;
            return isNotepadTextFlowAttributes({ cjkLineBreakRule: value }) && value !== null && value !== undefined
              ? { "data-notepad-cjk-line-break-rule": value, style: `line-break: ${value}` }
              : {};
          }
        }
      }
    }];
  },

  addCommands() {
    return {
      setNotepadTextFlow: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadTextFlowTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      clearNotepadTextFlow: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadTextFlowTransaction(state, {
          lineBreakMode: null, hyphenation: null, textWrapStyle: null,
          cjkPunctuationSpacing: null, cjkTextAutospace: null, cjkLineBreakRule: null
        });
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

export function notepadTextFlowTransaction(
  state: EditorState,
  attributes: NotepadTextFlowAttributes
): Transaction | null {
  if (!isNotepadTextFlowAttributes(attributes)) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr.setMeta("notepadTextFlow", true);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || (node.type.name !== "paragraph" && node.type.name !== "heading")) return;
    if (Object.entries(attributes).every(([name, value]) => node.attrs[name] === value)) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, ...attributes });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadDropCapTransaction(
  state: EditorState,
  attributes: NotepadDropCapAttributes
): Transaction | null {
  if (!isNotepadDropCapAttributes(attributes)) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr.setMeta("notepadDropCap", true);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || node.type.name !== "paragraph" || !node.textContent.trim()) return;
    if (node.attrs.dropCapMode === attributes.dropCapMode && node.attrs.dropCapLines === attributes.dropCapLines) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, ...attributes });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadParagraphFormatTransaction(
  state: EditorState,
  patch: NotepadParagraphFormatAttributes
): Transaction | null {
  if (!isNotepadParagraphFormatAttributes(patch)) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr
    .setMeta("notepadParagraphFormat", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "paragraphFormat", patch: { ...patch } });
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const attrs = normalizedParagraphFormatAttributes(node.attrs, patch);
    if (Object.entries(patch).every(([name, value]) => node.attrs[name] === value)) return;
    transaction.setNodeMarkup(offset, undefined, attrs);
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadAdjustParagraphIndentTransaction(
  state: EditorState,
  direction: -1 | 1,
  stepMm = 12.5
): Transaction | null {
  if ((direction !== -1 && direction !== 1) || !Number.isFinite(stepMm) || stepMm <= 0) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr
    .setMeta("notepadParagraphIndent", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "paragraphIndent", direction });
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const current = typeof node.attrs.leftIndentMm === "number" ? node.attrs.leftIndentMm : 0;
    const next = Math.max(0, Math.min(100, Math.round((current + (direction * stepMm)) * 10) / 10));
    const leftIndentMm = next === 0 ? null : next;
    if (node.attrs.leftIndentMm === leftIndentMm) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, leftIndentMm });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadAdjustFirstLineIndentTransaction(
  state: EditorState,
  direction: -1 | 1,
  stepMm = 12.5
): Transaction | null {
  if ((direction !== -1 && direction !== 1) || !Number.isFinite(stepMm) || stepMm <= 0) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr
    .setMeta("notepadFirstLineIndent", direction)
    .setMeta("notepadRepeatFormattingCommand", { kind: "firstLineIndent", direction });
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || (node.type.name !== "paragraph" && node.type.name !== "heading")) return;
    const current = typeof node.attrs.firstLineIndentMm === "number" ? node.attrs.firstLineIndentMm : 0;
    if (current < 0) return;
    const next = Math.max(0, Math.min(100, Math.round((current + (direction * stepMm)) * 10) / 10));
    const firstLineIndentMm = next === 0 ? null : next;
    if (node.attrs.firstLineIndentMm === firstLineIndentMm) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, firstLineIndentMm });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadAdjustHangingIndentTransaction(
  state: EditorState,
  direction: -1 | 1,
  stepMm = 12.5
): Transaction | null {
  if ((direction !== -1 && direction !== 1) || !Number.isFinite(stepMm) || stepMm <= 0) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr
    .setMeta("notepadHangingIndent", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "hangingIndent", direction });
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const currentLeft = typeof node.attrs.leftIndentMm === "number" ? node.attrs.leftIndentMm : 0;
    const currentFirstLine = typeof node.attrs.firstLineIndentMm === "number" ? node.attrs.firstLineIndentMm : 0;
    const available = direction > 0
      ? Math.min(stepMm, 100 - currentLeft, currentFirstLine + 50)
      : Math.min(stepMm, currentLeft, Math.max(0, -currentFirstLine));
    const delta = Math.max(0, Math.round(available * 10) / 10);
    if (delta === 0) return;
    const nextLeft = Math.round((currentLeft + (direction * delta)) * 10) / 10;
    const nextFirstLine = Math.round((currentFirstLine - (direction * delta)) * 10) / 10;
    const leftIndentMm = nextLeft === 0 ? null : nextLeft;
    const firstLineIndentMm = nextFirstLine === 0 ? null : nextFirstLine;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, leftIndentMm, firstLineIndentMm });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadToggleParagraphSpaceBeforeTransaction(
  state: EditorState,
  spaceBeforePt = 12
): Transaction | null {
  if (!Number.isFinite(spaceBeforePt) || spaceBeforePt < 0 || spaceBeforePt > 144
    || Math.abs((spaceBeforePt * 2) - Math.round(spaceBeforePt * 2)) > 1e-9) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr.setMeta("notepadParagraphSpaceBefore", true);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const next = node.attrs.spaceBeforePt === spaceBeforePt ? 0 : spaceBeforePt;
    if (node.attrs.spaceBeforePt === next) return;
    transaction.setNodeMarkup(offset, undefined, { ...node.attrs, spaceBeforePt: next });
    changed = true;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadSelectionHasDirectParagraphFormatting(state: EditorState): boolean {
  return selectedNotepadParagraphPositions(state).some((position) => {
    const node = state.doc.nodeAt(position);
    if (!node) return false;
    const reset = notepadDirectParagraphResetAttributes(node);
    return Object.entries(reset).some(([name, value]) => node.attrs[name] !== value);
  });
}

export function notepadClearDirectParagraphFormattingTransaction(
  state: EditorState
): Transaction | null {
  const positions = selectedNotepadParagraphPositions(state);
  if (!positions.length) return null;
  const transaction = state.tr.setMeta("notepadClearDirectParagraphFormatting", true);
  let changed = false;
  for (const position of positions) {
    const node = state.doc.nodeAt(position);
    if (!node) continue;
    const reset = notepadDirectParagraphResetAttributes(node);
    if (Object.entries(reset).every(([name, value]) => node.attrs[name] === value)) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, ...reset });
    changed = true;
  }
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadParagraphLayoutTransaction(
  state: EditorState,
  textAlign: "left" | "center" | "right" | "justify" | null,
  patch: NotepadParagraphFormatAttributes,
  paginationPatch: Partial<Record<NotepadPaginationRuleName, boolean>> = {}
): Transaction | null {
  const paginationEntries = Object.entries(paginationPatch);
  if (textAlign !== null && !["left", "center", "right", "justify"].includes(textAlign)
    || !isNotepadParagraphFormatAttributes(patch)
    || paginationEntries.some(([rule, value]) => (
      !["keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore"].includes(rule)
      || typeof value !== "boolean"
    ))) return null;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  const transaction = state.tr.setMeta("notepadParagraphLayout", true);
  let changed = false;
  state.doc.forEach((node, offset, index) => {
    if (index < fromIndex || index > toIndex || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const attrs = normalizedParagraphFormatAttributes(node.attrs, patch);
    for (const [rule, value] of paginationEntries) attrs[rule] = value;
    if (textAlign !== null && (node.type.name === "paragraph" || node.type.name === "heading")) {
      attrs.textAlign = textAlign;
    }
    if (Object.entries(attrs).some(([name, value]) => node.attrs[name] !== value)) {
      transaction.setNodeMarkup(offset, undefined, attrs);
      changed = true;
    }
    if (textAlign !== null && (node.type.name === "bulletList" || node.type.name === "orderedList")) {
      node.descendants((child, relativePosition) => {
        if (child.type.name !== "paragraph" && child.type.name !== "heading") return true;
        if (child.attrs.textAlign === textAlign) return false;
        transaction.setNodeMarkup(offset + relativePosition + 1, undefined, {
          ...child.attrs,
          textAlign
        });
        changed = true;
        return false;
      });
    }
  });
  return changed ? transaction.scrollIntoView() : null;
}

function normalizedParagraphFormatAttributes(
  current: Readonly<Record<string, unknown>>,
  patch: NotepadParagraphFormatAttributes
): Record<string, unknown> {
  const attrs = { ...current, ...patch };
  if (attrs.lineSpacingMode === "exact") {
    attrs.lineSpacing = null;
    attrs.exactLineSpacingPt = typeof attrs.exactLineSpacingPt === "number" ? attrs.exactLineSpacingPt : 18;
  } else {
    attrs.lineSpacingMode = null;
    attrs.exactLineSpacingPt = null;
  }
  return attrs;
}

function paragraphFormatAttribute(
  dataAttribute: string,
  cssProperty: string,
  minimum: number,
  maximum: number,
  stepsPerUnit: number,
  unit = ""
) {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute(dataAttribute);
      if (raw === null) return null;
      const value = Number(raw);
      const scaled = value * stepsPerUnit;
      return Number.isFinite(value) && value >= minimum && value <= maximum
        && Math.abs(scaled - Math.round(scaled)) < 1e-9
        ? value
        : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = paragraphFormatAttributeValue(attributes, dataAttribute);
      if (value === null) return {};
      const exactLineSpacing = dataAttribute === "data-notepad-line-spacing"
        && attributes.lineSpacingMode === "exact";
      return {
        [dataAttribute]: String(value),
        ...(exactLineSpacing ? {} : { style: `${cssProperty}: ${value}${unit}` })
      };
    }
  };
}

function paragraphFormatAttributeValue(attributes: Record<string, unknown>, dataAttribute: string): number | null {
  const property = dataAttribute === "data-notepad-line-spacing" ? "lineSpacing"
    : dataAttribute === "data-notepad-space-before-pt" ? "spaceBeforePt"
      : dataAttribute === "data-notepad-space-after-pt" ? "spaceAfterPt"
        : dataAttribute === "data-notepad-left-indent-mm" ? "leftIndentMm"
          : dataAttribute === "data-notepad-right-indent-mm" ? "rightIndentMm"
            : dataAttribute === "data-notepad-first-line-indent-mm" ? "firstLineIndentMm"
              : "tabIntervalMm";
  const value = attributes[property];
  return typeof value === "number" && isNotepadParagraphFormatAttributes({ [property]: value })
    ? value
    : null;
}

function tabStopsAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const serialized = element.getAttribute("data-notepad-tab-stops");
      if (!serialized) return null;
      try {
        const tabStops = JSON.parse(serialized) as unknown;
        return isNotepadParagraphFormatAttributes({ tabStops }) ? tabStops : null;
      } catch {
        return null;
      }
    },
    renderHTML: (attributes: Record<string, unknown>) => isNotepadParagraphFormatAttributes({ tabStops: attributes.tabStops })
      && Array.isArray(attributes.tabStops)
      && attributes.tabStops.length
      ? { "data-notepad-tab-stops": JSON.stringify(attributes.tabStops) }
      : {}
  };
}

function exactLineSpacingModeAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-line-spacing-mode") === "exact"
      ? "exact"
      : null,
    renderHTML: (attributes: Record<string, unknown>) => attributes.lineSpacingMode === "exact"
      && typeof attributes.exactLineSpacingPt === "number"
      ? {
          "data-notepad-line-spacing-mode": "exact",
          style: `line-height: ${String(attributes.exactLineSpacingPt)}pt; overflow: visible`
        }
      : {}
  };
}

function exactLineSpacingValueAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = Number(element.getAttribute("data-notepad-exact-line-spacing-pt"));
      return isNotepadParagraphFormatAttributes({ exactLineSpacingPt: value }) ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => attributes.lineSpacingMode === "exact"
      && typeof attributes.exactLineSpacingPt === "number"
      ? { "data-notepad-exact-line-spacing-pt": String(attributes.exactLineSpacingPt) }
      : {}
  };
}

function paragraphDirectionAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute("data-notepad-paragraph-direction") ?? element.getAttribute("dir");
      return value === "ltr" || value === "rtl" ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes.paragraphDirection;
      return value === "ltr" || value === "rtl"
        ? {
            "data-notepad-paragraph-direction": value,
            dir: value,
            style: `direction: ${value}; unicode-bidi: plaintext`
          }
        : {};
    }
  };
}

function justificationModeAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute("data-notepad-justification-mode");
      return value === "auto" || value === "interWord" || value === "interCharacter" ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes.justificationMode;
      if (value !== "auto" && value !== "interWord" && value !== "interCharacter") return {};
      const cssValue = value === "interWord" ? "inter-word" : value === "interCharacter" ? "inter-character" : "auto";
      return {
        "data-notepad-justification-mode": value,
        style: `text-justify: ${cssValue}`
      };
    }
  };
}

function lastLineAlignmentAttribute() {
  const values = new Set(["auto", "left", "center", "right", "justify"]);
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute("data-notepad-last-line-alignment");
      return value && values.has(value) ? value : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes.lastLineAlignment;
      return typeof value === "string" && values.has(value)
        ? {
            "data-notepad-last-line-alignment": value,
            style: `text-align-last: ${value}`
          }
        : {};
    }
  };
}

function compactParagraphSpacingAttribute() {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-compact-spacing") === "true"
      ? true
      : null,
    renderHTML: (attributes: Record<string, unknown>) => attributes.compactSpacing === true
      ? {
          "data-notepad-compact-spacing": "true",
          style: "margin-top: 0 !important; margin-bottom: 0 !important"
        }
      : {}
  };
}

export function notepadPaginationRuleTransaction(
  state: EditorState,
  rule: NotepadPaginationRuleName,
  value: boolean
): Transaction | null {
  const position = state.selection.$from.depth > 0
    ? state.selection.$from.before(1)
    : state.selection.from;
  const node = state.doc.nodeAt(position);
  if (!node || !["paragraph", "heading", "bulletList", "orderedList"].includes(node.type.name)) {
    return null;
  }
  if (node.attrs[rule] === value) return null;
  return state.tr
    .setNodeMarkup(position, undefined, { ...node.attrs, [rule]: value })
    .setMeta("notepadPaginationRule", rule)
    .scrollIntoView();
}

function paginationRuleAttributes(defaults: Record<NotepadPaginationRuleName, boolean>) {
  return {
    keepLinesTogether: booleanPaginationAttribute("data-notepad-keep-lines-together", defaults.keepLinesTogether),
    keepWithNext: booleanPaginationAttribute("data-notepad-keep-with-next", defaults.keepWithNext),
    widowOrphanControl: booleanPaginationAttribute("data-notepad-widow-orphan-control", defaults.widowOrphanControl),
    pageBreakBefore: booleanPaginationAttribute("data-notepad-page-break-before", defaults.pageBreakBefore)
  };
}

function booleanPaginationAttribute(attribute: string, defaultValue: boolean) {
  const rule = paginationRuleNameForAttribute(attribute);
  return {
    default: defaultValue,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute(attribute);
      return value === null ? defaultValue : value === "true";
    },
    renderHTML: (attributes: Record<string, unknown>) => ({
      [attribute]: String(typeof attributes[rule] === "boolean" ? attributes[rule] : defaultValue)
    })
  };
}

function paginationRuleNameForAttribute(attribute: string): NotepadPaginationRuleName {
  if (attribute === "data-notepad-keep-lines-together") return "keepLinesTogether";
  if (attribute === "data-notepad-keep-with-next") return "keepWithNext";
  if (attribute === "data-notepad-page-break-before") return "pageBreakBefore";
  return "widowOrphanControl";
}
