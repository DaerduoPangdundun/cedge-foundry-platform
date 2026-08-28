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

export type NotepadPaginationRuleName = "keepLinesTogether" | "keepWithNext" | "widowOrphanControl" | "pageBreakBefore";
export type NotepadChangeCaseMode = "sentenceCase" | "lowercase" | "uppercase" | "capitalizeEachWord" | "toggleCase";
export type NotepadProtectedCharacter = "\u00a0" | "\u2011";
export type NotepadWordDeleteDirection = "backward" | "forward";
export type NotepadWordNavigationDirection = "backward" | "forward";
export type NotepadDocumentNavigationDirection = "start" | "end";
export type NotepadParagraphNavigationDirection = "previous" | "next";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    notepadPaginationRules: {
      setNotepadPaginationRule: (rule: NotepadPaginationRuleName, value: boolean) => ReturnType;
    };
    notepadTextStyle: {
      setNotepadTextStyle: (attributes: NotepadTextStyleAttributes) => ReturnType;
      clearNotepadTextStyle: () => ReturnType;
      clearNotepadFormatting: () => ReturnType;
      stepNotepadFontSize: (direction: -1 | 1) => ReturnType;
      nudgeNotepadFontSize: (direction: -1 | 1) => ReturnType;
      changeNotepadCase: (mode: NotepadChangeCaseMode) => ReturnType;
    };
    notepadUnderline: {
      setNotepadUnderline: (attributes: NotepadUnderlineAttributes) => ReturnType;
    };
    notepadStrike: {
      setNotepadStrike: (attributes: NotepadStrikeAttributes) => ReturnType;
    };
    notepadParagraphFormat: {
      setNotepadParagraphFormat: (attributes: NotepadParagraphFormatAttributes) => ReturnType;
      clearNotepadParagraphFormat: () => ReturnType;
      adjustNotepadParagraphIndent: (direction: -1 | 1) => ReturnType;
      adjustNotepadContextualIndent: (direction: -1 | 1) => ReturnType;
      adjustNotepadFirstLineIndent: (direction: -1 | 1) => ReturnType;
      adjustNotepadHangingIndent: (direction: -1 | 1) => ReturnType;
      toggleNotepadParagraphSpaceBefore: () => ReturnType;
      insertNotepadTab: () => ReturnType;
      insertNotepadProtectedCharacter: (character: NotepadProtectedCharacter) => ReturnType;
      deleteNotepadWord: (direction: NotepadWordDeleteDirection) => ReturnType;
      navigateNotepadWord: (direction: NotepadWordNavigationDirection, extend?: boolean) => ReturnType;
      navigateNotepadDocument: (direction: NotepadDocumentNavigationDirection, extend?: boolean) => ReturnType;
      navigateNotepadParagraph: (direction: NotepadParagraphNavigationDirection, extend?: boolean) => ReturnType;
    };
    notepadLastEditNavigation: {
      navigateToLastNotepadEdit: () => ReturnType;
    };
    notepadRepeatFormatting: {
      repeatLastNotepadFormatting: () => ReturnType;
    };
    notepadDropCap: {
      setNotepadDropCap: (attributes: NotepadDropCapAttributes) => ReturnType;
      clearNotepadDropCap: () => ReturnType;
    };
    notepadTextFlow: {
      setNotepadTextFlow: (attributes: NotepadTextFlowAttributes) => ReturnType;
      clearNotepadTextFlow: () => ReturnType;
    };
    notepadRuby: {
      setNotepadRuby: (annotation: string) => ReturnType;
      removeNotepadRuby: () => ReturnType;
    };
    notepadParagraphDecoration: {
      setNotepadParagraphDecoration: (attributes: NotepadParagraphDecorationAttributes) => ReturnType;
      clearNotepadParagraphDecoration: () => ReturnType;
    };
    notepadParagraphStyle: {
      setNotepadParagraphStyle: (style: NotepadParagraphStyle) => ReturnType;
    };
    notepadListStyle: {
      setNotepadListStyle: (style: NotepadListStyle) => ReturnType;
      setNotepadMultilevelList: () => ReturnType;
      toggleNotepadList: (listTypeName: "bulletList" | "orderedList") => ReturnType;
    };
    notepadTableFormat: {
      setNotepadTableFormat: (attributes: NotepadTableFormatAttributes) => ReturnType;
      setNotepadTableCellFormat: (attributes: NotepadTableCellFormatAttributes) => ReturnType;
      setNotepadTableRowFormat: (attributes: NotepadTableRowFormatAttributes) => ReturnType;
    };
  }
}

export interface NotepadSchemaExtensionOptions {
  undoRedo?: boolean;
}

const NOTEPAD_FONT_FAMILY_CSS: Record<NotepadFontFamily, string> = {
  ibmPlexSans: '"IBM Plex Sans SC", "IBM Plex Sans", sans-serif',
  microsoftYaHei: '"Microsoft YaHei", "PingFang SC", sans-serif',
  simsun: 'SimSun, "Songti SC", serif',
  arial: 'Arial, sans-serif',
  timesNewRoman: '"Times New Roman", serif'
};

export const NOTEPAD_WORD_FONT_SIZE_STEPS_PT = [
  6, 6.5, 7, 7.5, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72, 96
] as const;

const NOTEPAD_DEFAULT_FONT_SIZE_PT = 11;

export const NotepadTextStyle = Mark.create({
  name: "textStyle",
  inclusive: true,

  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-font-family"),
        renderHTML: (attributes) => {
          const family = attributes.fontFamily;
          if (typeof family !== "string" || !(family in NOTEPAD_FONT_FAMILY_CSS)) return {};
          return {
            "data-notepad-font-family": family,
            style: `font-family: ${NOTEPAD_FONT_FAMILY_CSS[family as NotepadFontFamily]}`
          };
        }
      },
      fontSizePt: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("data-notepad-font-size-pt");
          if (raw === null) return null;
          const value = Number(raw);
          return Number.isFinite(value) ? value : null;
        },
        renderHTML: (attributes) => {
          const size = attributes.fontSizePt;
          return typeof size === "number" && isNotepadTextStyleAttributes({ fontSizePt: size })
            ? { "data-notepad-font-size-pt": String(size), style: `font-size: ${size}pt` }
            : {};
        }
      },
      color: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-text-color"),
        renderHTML: (attributes) => {
          const color = attributes.color;
          return typeof color === "string" && isNotepadTextStyleAttributes({ color })
            ? { "data-notepad-text-color": color, style: `color: ${color}` }
            : {};
        }
      },
      letterSpacingPt: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("data-notepad-letter-spacing-pt");
          if (raw === null) return null;
          const value = Number(raw);
          return Number.isFinite(value) ? value : null;
        },
        renderHTML: (attributes) => {
          const spacing = attributes.letterSpacingPt;
          return typeof spacing === "number" && isNotepadTextStyleAttributes({ letterSpacingPt: spacing })
            ? { "data-notepad-letter-spacing-pt": String(spacing), style: `letter-spacing: ${spacing}pt` }
            : {};
        }
      },
      horizontalScalePercent: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("data-notepad-horizontal-scale-percent");
          if (raw === null) return null;
          const value = Number(raw);
          return Number.isFinite(value) ? value : null;
        },
        renderHTML: (attributes) => {
          const scale = attributes.horizontalScalePercent;
          return typeof scale === "number" && isNotepadTextStyleAttributes({ horizontalScalePercent: scale })
            ? { "data-notepad-horizontal-scale-percent": String(scale), style: `font-stretch: ${scale}%` }
            : {};
        }
      },
      baselinePosition: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-baseline-position"),
        renderHTML: (attributes) => {
          const position = attributes.baselinePosition;
          return isNotepadTextStyleAttributes({ baselinePosition: position }) && typeof position === "string"
            ? {
                "data-notepad-baseline-position": position,
                style: `vertical-align: ${position === "superscript" ? "super" : "sub"}; font-size: 75%`
              }
            : {};
        }
      },
      characterCase: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-character-case"),
        renderHTML: (attributes) => {
          const characterCase = attributes.characterCase;
          if (!isNotepadTextStyleAttributes({ characterCase }) || typeof characterCase !== "string") return {};
          return characterCase === "uppercase"
            ? { "data-notepad-character-case": characterCase, style: "text-transform: uppercase" }
            : { "data-notepad-character-case": characterCase, style: "font-variant-caps: small-caps" };
        }
      },
      language: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-language") ?? element.getAttribute("lang"),
        renderHTML: (attributes) => {
          const language = attributes.language;
          return typeof language === "string" && isNotepadTextStyleAttributes({ language })
            ? { "data-notepad-language": language, lang: language }
            : {};
        }
      },
      emphasisStyle: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-emphasis-style"),
        renderHTML: (attributes) => {
          const style = attributes.emphasisStyle;
          return typeof style === "string" && isNotepadTextStyleAttributes({ emphasisStyle: style })
            ? { "data-notepad-emphasis-style": style, style: `text-emphasis-style: filled ${style}` }
            : {};
        }
      },
      emphasisPosition: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-emphasis-position"),
        renderHTML: (attributes) => {
          const position = attributes.emphasisPosition;
          return typeof position === "string" && isNotepadTextStyleAttributes({ emphasisPosition: position })
            ? { "data-notepad-emphasis-position": position, style: `text-emphasis-position: ${position} right` }
            : {};
        }
      },
      fontKerning: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-font-kerning"),
        renderHTML: (attributes) => {
          const mode = attributes.fontKerning;
          return typeof mode === "string" && isNotepadTextStyleAttributes({ fontKerning: mode })
            ? { "data-notepad-font-kerning": mode, style: `font-kerning: ${mode}` }
            : {};
        }
      },
      fontLigatures: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-font-ligatures"),
        renderHTML: (attributes) => {
          const mode = attributes.fontLigatures;
          return typeof mode === "string" && isNotepadTextStyleAttributes({ fontLigatures: mode })
            ? {
                "data-notepad-font-ligatures": mode,
                style: `font-variant-ligatures: ${mode === "common" ? "common-ligatures" : "no-common-ligatures"}`
              }
            : {};
        }
      },
      numericSpacing: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-numeric-spacing"),
        renderHTML: (attributes) => {
          const spacing = attributes.numericSpacing;
          const figure = attributes.numericFigure;
          const fraction = attributes.numericFraction;
          const slashedZero = attributes.slashedZero === true;
          const validSpacing = typeof spacing === "string" && isNotepadTextStyleAttributes({ numericSpacing: spacing });
          const validFigure = typeof figure === "string" && isNotepadTextStyleAttributes({ numericFigure: figure });
          const validFraction = typeof fraction === "string" && isNotepadTextStyleAttributes({ numericFraction: fraction });
          if (!validSpacing && !validFigure && !validFraction && !slashedZero) return {};
          const variants = [
            validSpacing ? `${spacing}-nums` : null,
            validFigure ? `${figure}-nums` : null,
            validFraction ? `${fraction}-fractions` : null,
            slashedZero ? "slashed-zero" : null
          ].filter((value): value is string => value !== null);
          return {
            ...(validSpacing ? { "data-notepad-numeric-spacing": spacing } : {}),
            style: `font-variant-numeric: ${variants.join(" ")}`
          };
        }
      },
      numericFigure: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-numeric-figure"),
        renderHTML: (attributes) => {
          const figure = attributes.numericFigure;
          return typeof figure === "string" && isNotepadTextStyleAttributes({ numericFigure: figure })
            ? { "data-notepad-numeric-figure": figure }
            : {};
        }
      },
      numericFraction: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-numeric-fraction"),
        renderHTML: (attributes) => {
          const fraction = attributes.numericFraction;
          return typeof fraction === "string" && isNotepadTextStyleAttributes({ numericFraction: fraction })
            ? { "data-notepad-numeric-fraction": fraction }
            : {};
        }
      },
      slashedZero: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-slashed-zero") === "true" ? true : null,
        renderHTML: (attributes) => attributes.slashedZero === true
          ? { "data-notepad-slashed-zero": "true" }
          : {}
      }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-text-style]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-notepad-text-style": "true"
    }), 0];
  },

  addCommands() {
    return {
      setNotepadTextStyle: (attributes) => ({ commands }) => {
        return commands.command(({ state, dispatch }) => {
          const transaction = notepadTextStyleTransaction(state, attributes);
          if (!transaction) return false;
          dispatch?.(transaction);
          return true;
        });
      },
      clearNotepadTextStyle: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadClearDirectTextFormattingTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      clearNotepadFormatting: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadClearAllFormattingTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      stepNotepadFontSize: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadStepFontSizeTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      nudgeNotepadFontSize: (direction) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadNudgeFontSizeTransaction(state, direction);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      changeNotepadCase: (mode) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadChangeCaseTransaction(state, mode);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Shift->": () => this.editor.commands.stepNotepadFontSize(1),
      "Mod-Shift-<": () => this.editor.commands.stepNotepadFontSize(-1),
      "Mod-]": () => this.editor.commands.nudgeNotepadFontSize(1),
      "Mod-[": () => this.editor.commands.nudgeNotepadFontSize(-1),
      "Mod-Space": () => this.editor.commands.clearNotepadTextStyle(),
      "Shift-F3": () => this.editor.commands.changeNotepadCase(notepadNextWordCaseMode(this.editor.state))
    };
  }
});

const NOTEPAD_CHANGE_CASE_MODES = new Set<NotepadChangeCaseMode>([
  "sentenceCase", "lowercase", "uppercase", "capitalizeEachWord", "toggleCase"
]);

interface NotepadCaseTextOperation {
  from: number;
  to: number;
  text: string;
  marks: ProseMirrorNode["marks"];
}

export function notepadChangeCaseTransaction(
  state: EditorState,
  mode: NotepadChangeCaseMode
): Transaction | null {
  if (!NOTEPAD_CHANGE_CASE_MODES.has(mode)) return null;
  const range = notepadCaseSelectionRange(state);
  if (!range) return null;
  const transform = notepadCaseTransformer(mode);
  const operations: NotepadCaseTextOperation[] = [];
  let previousTextEnd: number | null = null;
  state.doc.nodesBetween(range.from, range.to, (node, position) => {
    if (!node.isText || !node.text) return true;
    const from = Math.max(range.from, position);
    const to = Math.min(range.to, position + node.nodeSize);
    if (from >= to) return false;
    const source = node.text.slice(from - position, to - position);
    const text = transform(source, previousTextEnd !== null && position > previousTextEnd);
    previousTextEnd = position + node.nodeSize;
    if (text !== source) operations.push({ from, to, text, marks: node.marks });
    return false;
  });
  if (operations.length === 0) return null;

  const transaction = state.tr.setMeta("notepadChangeCase", mode);
  for (const operation of operations.reverse()) {
    transaction.replaceWith(
      operation.from,
      operation.to,
      state.schema.text(operation.text, operation.marks)
    );
  }
  if (state.selection instanceof AllSelection) {
    transaction.setSelection(new AllSelection(transaction.doc));
  } else if (state.selection.empty) {
    transaction.setSelection(TextSelection.create(
      transaction.doc,
      transaction.mapping.map(state.selection.from, 1)
    ));
  } else {
    transaction.setSelection(TextSelection.create(
      transaction.doc,
      transaction.mapping.map(range.from, -1),
      transaction.mapping.map(range.to, 1)
    ));
  }
  return transaction.scrollIntoView();
}

export function notepadNextWordCaseMode(state: EditorState): NotepadChangeCaseMode {
  const range = notepadCaseSelectionRange(state);
  if (!range) return "lowercase";
  const text = state.doc.textBetween(range.from, range.to, " ");
  const lower = text.toLocaleLowerCase();
  const upper = text.toLocaleUpperCase();
  if (text === lower && text !== upper) return "uppercase";
  if (text === upper && text !== lower) return "capitalizeEachWord";
  return "lowercase";
}

function notepadCaseSelectionRange(state: EditorState): { from: number; to: number } | null {
  if (!state.selection.empty) return { from: state.selection.from, to: state.selection.to };
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return null;
  const text = $from.parent.textBetween(0, $from.parent.content.size, "\uFFFC", "\uFFFC");
  let cursor = Math.min($from.parentOffset, text.length);
  if (!notepadWordCaseCharacter(text[cursor] ?? "") && cursor > 0 && notepadWordCaseCharacter(text[cursor - 1] ?? "")) {
    cursor -= 1;
  }
  if (!notepadWordCaseCharacter(text[cursor] ?? "")) return null;
  let start = cursor;
  let end = cursor + 1;
  while (start > 0 && notepadWordCaseCharacter(text[start - 1] ?? "")) start -= 1;
  while (end < text.length && notepadWordCaseCharacter(text[end] ?? "")) end += 1;
  return { from: $from.start() + start, to: $from.start() + end };
}

function notepadWordCaseCharacter(value: string): boolean {
  return value.length > 0 && /[\p{L}\p{M}\p{N}]/u.test(value);
}

function notepadCaseTransformer(mode: NotepadChangeCaseMode): (value: string, reset: boolean) => string {
  let atWordStart = true;
  let atSentenceStart = true;
  return (value, reset) => {
    if (reset) {
      atWordStart = true;
      atSentenceStart = true;
    }
    return Array.from(value, (character) => {
    const lower = character.toLocaleLowerCase();
    const upper = character.toLocaleUpperCase();
    const cased = lower !== upper;
    if (mode === "lowercase") return lower;
    if (mode === "uppercase") return upper;
    if (mode === "toggleCase") return cased && character === upper ? lower : upper;
    if (mode === "capitalizeEachWord") {
      if (!notepadWordCaseCharacter(character)) {
        atWordStart = true;
        return character;
      }
      const result = cased && atWordStart ? upper : lower;
      atWordStart = false;
      return result;
    }
    const result = cased && atSentenceStart ? upper : lower;
    if (cased) atSentenceStart = false;
    if (/[.!?。！？]/u.test(character)) atSentenceStart = true;
    return result;
    }).join("");
  };
}

export function notepadTextStyleTransaction(
  state: EditorState,
  patch: NotepadTextStyleAttributes
): Transaction | null {
  if (!isNotepadTextStyleAttributes(patch)) return null;
  const markType = state.schema.marks.textStyle;
  if (!markType) return null;
  const transaction = state.tr
    .setMeta("notepadTextStyle", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "textStyle", patch: { ...patch } });
  if (state.selection.empty) {
    const currentMark = (state.storedMarks ?? state.selection.$from.marks())
      .find((mark) => mark.type === markType);
    const attributes = textStyleAttributes({ ...(currentMark?.attrs ?? {}), ...patch });
    if (!attributes) return null;
    const active = Object.values(attributes).some((value) => value !== null && value !== undefined);
    if (!active) return transaction.removeStoredMark(markType);
    return transaction.addStoredMark(markType.create(attributes));
  }

  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
    if (!node.isText) return true;
    const from = Math.max(state.selection.from, position);
    const to = Math.min(state.selection.to, position + node.nodeSize);
    if (from >= to) return false;
    const currentMark = node.marks.find((mark) => mark.type === markType);
    const attributes = textStyleAttributes({ ...(currentMark?.attrs ?? {}), ...patch });
    if (!attributes) return false;
    const currentAttributes = textStyleAttributes(currentMark?.attrs ?? {});
    if (currentAttributes && Object.entries(attributes)
      .every(([name, value]) => currentAttributes[name as keyof NotepadTextStyleAttributes] === value)) return false;
    const active = Object.values(attributes).some((value) => value !== null && value !== undefined);
    if (currentMark) transaction.removeMark(from, to, markType);
    if (active) transaction.addMark(from, to, markType.create(attributes));
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export function notepadStepFontSizeTransaction(
  state: EditorState,
  direction: -1 | 1
): Transaction | null {
  return notepadFontSizeChangeTransaction(
    state,
    direction,
    "notepadFontSizeStep",
    nextNotepadWordFontSize
  );
}

export function notepadNudgeFontSizeTransaction(
  state: EditorState,
  direction: -1 | 1
): Transaction | null {
  return notepadFontSizeChangeTransaction(
    state,
    direction,
    "notepadFontSizeNudge",
    (current, change) => {
      const next = current + change;
      return next >= 6 && next <= 96 ? next : null;
    }
  );
}

function notepadFontSizeChangeTransaction(
  state: EditorState,
  direction: -1 | 1,
  metadata: "notepadFontSizeStep" | "notepadFontSizeNudge",
  nextFontSize: (current: number, direction: -1 | 1) => number | null
): Transaction | null {
  if (direction !== -1 && direction !== 1) return null;
  const markType = state.schema.marks.textStyle;
  if (!markType) return null;
  const transaction = state.tr
    .setMeta(metadata, direction)
    .setMeta("notepadRepeatFormattingCommand", {
      kind: metadata === "notepadFontSizeStep" ? "fontSizeStep" : "fontSizeNudge",
      direction
    });
  if (state.selection.empty) {
    const currentMark = (state.storedMarks ?? state.selection.$from.marks())
      .find((mark) => mark.type === markType);
    const currentSize = typeof currentMark?.attrs.fontSizePt === "number"
      ? currentMark.attrs.fontSizePt
      : NOTEPAD_DEFAULT_FONT_SIZE_PT;
    const nextSize = nextFontSize(currentSize, direction);
    if (nextSize === null) return null;
    const attributes = textStyleAttributes({
      ...(currentMark?.attrs ?? {}),
      fontSizePt: nextSize
    });
    if (!attributes) return null;
    transaction.removeStoredMark(markType);
    return transaction.addStoredMark(markType.create(attributes));
  }

  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
    if (!node.isText) return true;
    const from = Math.max(state.selection.from, position);
    const to = Math.min(state.selection.to, position + node.nodeSize);
    if (from >= to) return false;
    const currentMark = node.marks.find((mark) => mark.type === markType);
    const currentSize = typeof currentMark?.attrs.fontSizePt === "number"
      ? currentMark.attrs.fontSizePt
      : NOTEPAD_DEFAULT_FONT_SIZE_PT;
    const nextSize = nextFontSize(currentSize, direction);
    if (nextSize === null) return false;
    const attributes = textStyleAttributes({
      ...(currentMark?.attrs ?? {}),
      fontSizePt: nextSize
    });
    if (!attributes) return false;
    transaction.removeMark(from, to, markType);
    transaction.addMark(from, to, markType.create(attributes));
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

function nextNotepadWordFontSize(current: number, direction: -1 | 1): number | null {
  if (direction > 0) {
    return NOTEPAD_WORD_FONT_SIZE_STEPS_PT.find((size) => size > current) ?? null;
  }
  return [...NOTEPAD_WORD_FONT_SIZE_STEPS_PT].reverse().find((size) => size < current) ?? null;
}

const NOTEPAD_FORMAT_PAINTER_MARK_TYPES = [
  "bold", "italic", "underline", "strike", "textStyle", "highlight"
] as const;

export const NOTEPAD_DIRECT_TEXT_FORMAT_MARK_TYPES = [
  ...NOTEPAD_FORMAT_PAINTER_MARK_TYPES, "code"
] as const;

export const NOTEPAD_FORMAT_PAINTER_BLOCK_ATTRIBUTES = [
  "textAlign",
  "lineSpacing", "lineSpacingMode", "exactLineSpacingPt", "paragraphDirection",
  "justificationMode", "lastLineAlignment", "compactSpacing", "spaceBeforePt",
  "spaceAfterPt", "leftIndentMm", "rightIndentMm", "firstLineIndentMm",
  "tabIntervalMm", "tabStops",
  "dropCapMode", "dropCapLines",
  "lineBreakMode", "hyphenation", "textWrapStyle", "cjkPunctuationSpacing",
  "cjkTextAutospace", "cjkLineBreakRule",
  "paragraphBackgroundColor", "paragraphBorderStyle", "paragraphBorderColor",
  "paragraphBorderWidthPt", "paragraphPaddingPt",
  "keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore"
] as const;

export interface NotepadFormatPainterSnapshot {
  marks: ReadonlyArray<{ type: string; attrs: Readonly<Record<string, unknown>> }>;
  blockAttributes: Readonly<Record<string, unknown>>;
}

export function notepadSelectionHasDirectTextFormatting(state: EditorState): boolean {
  const directMarks = new Set<string>(NOTEPAD_DIRECT_TEXT_FORMAT_MARK_TYPES);
  if (state.selection.empty) {
    return (state.storedMarks ?? state.selection.$from.marks())
      .some((mark) => directMarks.has(mark.type.name));
  }
  let found = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
    if (node.marks.some((mark) => directMarks.has(mark.type.name))) {
      found = true;
      return false;
    }
    return !found;
  });
  return found;
}

export function notepadSelectionUniformMarkAttribute(
  state: EditorState,
  markTypeName: string,
  attributeName: string
): unknown | null | undefined {
  if (state.selection.empty) {
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const mark = marks.find((candidate) => candidate.type.name === markTypeName);
    return mark?.attrs[attributeName] ?? null;
  }

  let initialized = false;
  let mixed = false;
  let uniformValue: unknown = null;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
    if (!node.isText || mixed) return !mixed;
    const mark = node.marks.find((candidate) => candidate.type.name === markTypeName);
    const value = mark?.attrs[attributeName] ?? null;
    if (!initialized) {
      initialized = true;
      uniformValue = value;
    } else if (!Object.is(uniformValue, value)) {
      mixed = true;
    }
    return !mixed;
  });
  return initialized && !mixed ? uniformValue : undefined;
}

export function notepadSelectionUniformMarkPresence(
  state: EditorState,
  markTypeName: string
): boolean | null {
  if (state.selection.empty) {
    const marks = state.storedMarks ?? state.selection.$from.marks();
    return marks.some((candidate) => candidate.type.name === markTypeName);
  }

  let initialized = false;
  let mixed = false;
  let uniformPresence = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
    if (!node.isText || mixed) return !mixed;
    const present = node.marks.some((candidate) => candidate.type.name === markTypeName);
    if (!initialized) {
      initialized = true;
      uniformPresence = present;
    } else if (uniformPresence !== present) {
      mixed = true;
    }
    return !mixed;
  });
  return initialized && !mixed ? uniformPresence : null;
}

export function notepadUniformMarkToggleTransaction(
  state: EditorState,
  markTypeName: "bold" | "italic"
): Transaction | null {
  const markType = state.schema.marks[markTypeName];
  if (!markType) return null;
  const remove = notepadSelectionUniformMarkPresence(state, markTypeName) === true;
  const transaction = state.tr.setMeta("notepadUniformMarkToggle", markTypeName);
  if (state.selection.empty) {
    return remove
      ? transaction.removeStoredMark(markType)
      : transaction.addStoredMark(markType.create());
  }
  return remove
    ? transaction.removeMark(state.selection.from, state.selection.to, markType)
    : transaction.addMark(state.selection.from, state.selection.to, markType.create());
}

export function notepadSelectionUniformParagraphAttribute(
  state: EditorState,
  attributeName: string
): unknown | null | undefined {
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  let initialized = false;
  let mixed = false;
  let uniformValue: unknown = null;
  state.doc.forEach((node, _offset, index) => {
    if (mixed || index < fromIndex || index > toIndex
      || !NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES.includes(node.type.name)) return;
    const rawValue = node.attrs[attributeName];
    const value = attributeName === "paragraphStyle" && !isNotepadParagraphStyle(rawValue)
      ? node.type.name === "heading"
        ? `heading${String(node.attrs.level)}`
        : "normal"
      : rawValue ?? null;
    if (!initialized) {
      initialized = true;
      uniformValue = value;
    } else if (!notepadAttributeValuesEqual(uniformValue, value)) {
      mixed = true;
    }
  });
  return initialized && !mixed ? uniformValue : undefined;
}

export function notepadSelectionUniformListKind(
  state: EditorState
): "bulletList" | "orderedList" | null {
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  let kind: "bulletList" | "orderedList" | null = null;
  let initialized = false;
  let mixed = false;
  state.doc.forEach((node, _offset, index) => {
    if (mixed || index < fromIndex || index > toIndex || notepadEmptyListBoundaryParagraph(node)) return;
    const nextKind = node.type.name === "bulletList" || node.type.name === "orderedList"
      ? node.type.name
      : null;
    if (!initialized) {
      initialized = true;
      kind = nextKind;
    } else if (kind !== nextKind) {
      mixed = true;
    }
  });
  return initialized && !mixed ? kind : null;
}

export function notepadSelectionListContext(state: EditorState): {
  onlyLists: boolean;
  listCount: number;
  hasContainerIndent: boolean;
} {
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  let initialized = false;
  let onlyLists = true;
  let listCount = 0;
  let hasContainerIndent = false;
  state.doc.forEach((node, _offset, index) => {
    if (index < fromIndex || index > toIndex || notepadEmptyListBoundaryParagraph(node)) return;
    initialized = true;
    if (node.type.name !== "bulletList" && node.type.name !== "orderedList") {
      onlyLists = false;
      return;
    }
    listCount += 1;
    hasContainerIndent ||= typeof node.attrs.leftIndentMm === "number" && node.attrs.leftIndentMm > 0;
  });
  return { onlyLists: initialized && onlyLists, listCount, hasContainerIndent };
}

function notepadEmptyListBoundaryParagraph(node: ProseMirrorNode): boolean {
  return node.type.name === "paragraph" && node.content.size === 0;
}

export function notepadSelectionUniformListAttribute(
  state: EditorState,
  listTypeName: "bulletList" | "orderedList",
  attributeName: string
): unknown | null | undefined {
  if (notepadSelectionUniformListKind(state) !== listTypeName) return undefined;
  const fromIndex = state.selection.$from.index(0);
  const rawToIndex = state.selection.$to.index(0);
  const toIndex = !state.selection.empty && state.selection.$to.parentOffset === 0
    ? Math.max(fromIndex, rawToIndex - 1)
    : rawToIndex;
  let initialized = false;
  let mixed = false;
  let uniformValue: unknown = null;
  state.doc.forEach((node, _offset, index) => {
    if (mixed || index < fromIndex || index > toIndex || node.type.name !== listTypeName) return;
    const value = node.attrs[attributeName] ?? null;
    if (!initialized) {
      initialized = true;
      uniformValue = value;
    } else if (!notepadAttributeValuesEqual(uniformValue, value)) {
      mixed = true;
    }
  });
  return initialized && !mixed ? uniformValue : undefined;
}

export function notepadAllSelectionListToggleTransaction(
  state: EditorState,
  listTypeName: "bulletList" | "orderedList"
): Transaction | null {
  if (!(state.selection instanceof AllSelection)
    || notepadSelectionUniformListKind(state) !== listTypeName) return null;
  const lists: Array<{ node: ProseMirrorNode; position: number }> = [];
  state.doc.forEach((node, position) => {
    if (node.type.name === listTypeName) lists.push({ node, position });
  });
  if (!lists.length) return null;
  const transaction = closeHistory(state.tr).setMeta("notepadListToggle", listTypeName);
  for (const { node, position } of lists.reverse()) {
    const blocks: ProseMirrorNode[] = [];
    node.forEach((listItem) => listItem.forEach((block) => blocks.push(block)));
    if (blocks.length) transaction.replaceWith(
      position,
      position + node.nodeSize,
      Fragment.fromArray(blocks)
    );
  }
  transaction.setSelection(new AllSelection(transaction.doc));
  return transaction.scrollIntoView();
}

function notepadAttributeValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if ((Array.isArray(left) || (left !== null && typeof left === "object"))
    && (Array.isArray(right) || (right !== null && typeof right === "object"))) {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return false;
}

export function notepadClearDirectTextFormattingTransaction(
  state: EditorState
): Transaction | null {
  if (!notepadSelectionHasDirectTextFormatting(state)) return null;
  const transaction = state.tr.setMeta("notepadClearDirectTextFormatting", true);
  for (const name of NOTEPAD_DIRECT_TEXT_FORMAT_MARK_TYPES) {
    const markType = state.schema.marks[name];
    if (!markType) continue;
    if (state.selection.empty) transaction.removeStoredMark(markType);
    else transaction.removeMark(state.selection.from, state.selection.to, markType);
  }
  return state.selection.empty || transaction.docChanged ? transaction.scrollIntoView() : null;
}

/**
 * Captures direct visual formatting only. Semantic marks (links, citations,
 * comments, tracked changes and ruby) and named paragraph styles deliberately
 * remain outside the format painter contract.
 */
export function captureNotepadFormatPainterSnapshot(
  state: EditorState
): NotepadFormatPainterSnapshot | null {
  let sourceBlock: ProseMirrorNode | null = null;
  for (let depth = state.selection.$from.depth; depth > 0; depth -= 1) {
    const node = state.selection.$from.node(depth);
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      sourceBlock = node;
      break;
    }
  }
  if (!sourceBlock) return null;

  let sourceMarks = state.storedMarks ?? state.selection.$from.marks();
  if (!state.selection.empty) {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
      if (!node.isText) return true;
      sourceMarks = node.marks;
      return false;
    });
  }
  const markTypes = new Set<string>(NOTEPAD_FORMAT_PAINTER_MARK_TYPES);
  const marks = sourceMarks
    .filter((mark) => markTypes.has(mark.type.name))
    .map((mark) => ({ type: mark.type.name, attrs: { ...mark.attrs } }));
  const blockAttributes = Object.fromEntries(
    NOTEPAD_FORMAT_PAINTER_BLOCK_ATTRIBUTES.map((name) => [name, sourceBlock!.attrs[name] ?? null])
  );
  return { marks, blockAttributes };
}

export function applyNotepadFormatPainterTransaction(
  state: EditorState,
  snapshot: NotepadFormatPainterSnapshot
): Transaction | null {
  if (state.selection.empty) return null;
  const blockAttributes = Object.fromEntries(
    NOTEPAD_FORMAT_PAINTER_BLOCK_ATTRIBUTES.map((name) => [name, snapshot.blockAttributes[name] ?? null])
  );
  const paragraphFormat = Object.fromEntries(
    ["lineSpacing", "lineSpacingMode", "exactLineSpacingPt", "paragraphDirection", "justificationMode",
      "lastLineAlignment", "compactSpacing", "spaceBeforePt", "spaceAfterPt", "leftIndentMm", "rightIndentMm",
      "firstLineIndentMm", "tabIntervalMm", "tabStops"].map((name) => [name, blockAttributes[name]])
  );
  const textFlow = Object.fromEntries(
    ["lineBreakMode", "hyphenation", "textWrapStyle", "cjkPunctuationSpacing", "cjkTextAutospace", "cjkLineBreakRule"]
      .map((name) => [name, blockAttributes[name]])
  );
  const decoration = Object.fromEntries(
    ["paragraphBackgroundColor", "paragraphBorderStyle", "paragraphBorderColor", "paragraphBorderWidthPt", "paragraphPaddingPt"]
      .map((name) => [name, blockAttributes[name]])
  );
  if (![null, "left", "center", "right", "justify"].some((value) => value === blockAttributes.textAlign)
    || !isNotepadParagraphFormatAttributes(paragraphFormat)
    || !isNotepadDropCapAttributes({ dropCapMode: blockAttributes.dropCapMode, dropCapLines: blockAttributes.dropCapLines })
    || !isNotepadTextFlowAttributes(textFlow)
    || !isNotepadParagraphDecorationAttributes(decoration)
    || ["keepLinesTogether", "keepWithNext", "widowOrphanControl", "pageBreakBefore"]
      .some((name) => typeof blockAttributes[name] !== "boolean")) return null;
  const markTypes = NOTEPAD_FORMAT_PAINTER_MARK_TYPES
    .map((name) => state.schema.marks[name])
    .filter((markType) => Boolean(markType));
  const marks = snapshot.marks.filter(isNotepadFormatPainterMarkSnapshot).map(({ type, attrs }) => {
    const markType = state.schema.marks[type];
    return markType
      ? markType.create({ ...attrs })
      : null;
  }).filter((mark) => mark !== null);
  if (marks.length !== snapshot.marks.length) return null;
  const transaction = state.tr.setMeta("notepadFormatPainter", true);
  for (const markType of markTypes) transaction.removeMark(state.selection.from, state.selection.to, markType);
  for (const mark of marks) transaction.addMark(state.selection.from, state.selection.to, mark);

  const selectedBlocks = new Set<number>();
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    if (selectedBlocks.has(position)) return false;
    selectedBlocks.add(position);
    transaction.setNodeMarkup(position, undefined, {
      ...node.attrs,
      ...blockAttributes,
      nodeId: node.attrs.nodeId
    });
    return false;
  });
  return transaction.docChanged ? transaction.scrollIntoView() : null;
}

function isNotepadFormatPainterMarkSnapshot(
  mark: NotepadFormatPainterSnapshot["marks"][number]
): boolean {
  const attributes = mark.attrs;
  if (mark.type === "bold" || mark.type === "italic") return Object.keys(attributes).length === 0;
  if (mark.type === "underline") return isNotepadUnderlineAttributes(attributes);
  if (mark.type === "strike") return isNotepadStrikeAttributes(attributes);
  if (mark.type === "textStyle") return isNotepadTextStyleAttributes(attributes)
    && Object.values(attributes).some((value) => value !== null && value !== undefined);
  if (mark.type !== "highlight") return false;
  const color = attributes.color;
  return color === undefined || color === null || (typeof color === "string" && color.trim().length <= 64 && (
    /^#[0-9a-f]{3,8}$/iu.test(color.trim())
    || /^(?:rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)$/iu.test(color.trim())
    || /^[a-z]+$/iu.test(color.trim())
  ));
}

function textStyleAttributes(value: {
  fontFamily?: unknown;
  fontSizePt?: unknown;
  color?: unknown;
  letterSpacingPt?: unknown;
  horizontalScalePercent?: unknown;
  baselinePosition?: unknown;
  characterCase?: unknown;
  language?: unknown;
  emphasisStyle?: unknown;
  emphasisPosition?: unknown;
  fontKerning?: unknown;
  fontLigatures?: unknown;
  numericSpacing?: unknown;
  numericFigure?: unknown;
  numericFraction?: unknown;
  slashedZero?: unknown;
}): NotepadTextStyleAttributes | null {
  const emphasisStyle = value.emphasisStyle ?? null;
  const candidate = {
    fontFamily: value.fontFamily ?? null,
    fontSizePt: value.fontSizePt ?? null,
    color: value.color ?? null,
    letterSpacingPt: value.letterSpacingPt ?? null,
    horizontalScalePercent: value.horizontalScalePercent ?? null,
    baselinePosition: value.baselinePosition ?? null,
    characterCase: value.characterCase ?? null,
    language: value.language ?? null,
    emphasisStyle,
    emphasisPosition: emphasisStyle === null ? null : value.emphasisPosition ?? "over",
    fontKerning: value.fontKerning ?? null,
    fontLigatures: value.fontLigatures ?? null,
    numericSpacing: value.numericSpacing ?? null,
    numericFigure: value.numericFigure ?? null,
    numericFraction: value.numericFraction ?? null,
    slashedZero: value.slashedZero ?? null
  };
  return isNotepadTextStyleAttributes(candidate) ? candidate : null;
}

export const NotepadUnderlineFormatting = Extension.create({
  name: "notepadUnderlineFormatting",

  addGlobalAttributes() {
    return [{
      types: ["underline"],
      attributes: {
        underlineStyle: {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-underline-style"),
          renderHTML: (attributes: Record<string, unknown>) => {
            const style = attributes.underlineStyle;
            if (typeof style !== "string" || !isNotepadUnderlineAttributes({ underlineStyle: style })) return {};
            return {
              "data-notepad-underline-style": style,
              style: `text-decoration-line: underline; text-decoration-style: ${style === "single" ? "solid" : style}`
            };
          }
        },
        underlineColor: {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-underline-color"),
          renderHTML: (attributes: Record<string, unknown>) => {
            const color = attributes.underlineColor;
            return typeof color === "string" && isNotepadUnderlineAttributes({ underlineColor: color })
              ? { "data-notepad-underline-color": color, style: `text-decoration-color: ${color}` }
              : {};
          }
        }
      }
    }];
  },

  addCommands() {
    return {
      setNotepadUnderline: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadUnderlineTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  },

  addKeyboardShortcuts() {
    const toggleUnderline = (style: "single" | "double") => {
      const presence = notepadSelectionUniformMarkPresence(this.editor.state, "underline");
      const currentStyle = notepadSelectionUniformMarkAttribute(
        this.editor.state,
        "underline",
        "underlineStyle"
      );
      const remove = presence === true && (style === "single" || currentStyle === style);
      return this.editor.commands.setNotepadUnderline({ underlineStyle: remove ? null : style });
    };
    return {
      "Mod-u": () => toggleUnderline("single"),
      "Mod-Shift-d": () => toggleUnderline("double")
    };
  }
});

export const NotepadUniformCharacterToggles = Extension.create({
  name: "notepadUniformCharacterToggles",
  priority: 200,

  addKeyboardShortcuts() {
    const toggle = (markTypeName: "bold" | "italic") => this.editor.commands.command(({ state, dispatch }) => {
      const transaction = notepadUniformMarkToggleTransaction(state, markTypeName);
      if (!transaction) return false;
      dispatch?.(transaction);
      return true;
    });
    return {
      "Mod-b": () => toggle("bold"),
      "Mod-i": () => toggle("italic")
    };
  }
});

export function notepadUnderlineTransaction(
  state: EditorState,
  patch: NotepadUnderlineAttributes
): Transaction | null {
  if (!isNotepadUnderlineAttributes(patch)) return null;
  const markType = state.schema.marks.underline;
  if (!markType) return null;
  const transaction = state.tr
    .setMeta("notepadUnderline", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "underline", patch: { ...patch } });
  if (state.selection.empty) {
    const currentMark = (state.storedMarks ?? state.selection.$from.marks())
      .find((mark) => mark.type === markType);
    const style = patch.underlineStyle === undefined
      ? currentMark?.attrs.underlineStyle ?? (currentMark ? "single" : null)
      : patch.underlineStyle;
    if (style === null) return transaction.removeStoredMark(markType);
    const underlineColor = patch.underlineColor === undefined
      ? currentMark?.attrs.underlineColor ?? null
      : patch.underlineColor;
    const attributes = { underlineStyle: style, underlineColor };
    return isNotepadUnderlineAttributes(attributes)
      ? transaction.addStoredMark(markType.create(attributes))
      : null;
  }

  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
    if (!node.isText) return true;
    const from = Math.max(state.selection.from, position);
    const to = Math.min(state.selection.to, position + node.nodeSize);
    if (from >= to) return false;
    const currentMark = node.marks.find((mark) => mark.type === markType);
    const currentStyle = currentMark?.attrs.underlineStyle ?? (currentMark ? "single" : null);
    const style = patch.underlineStyle === undefined ? currentStyle : patch.underlineStyle;
    if (style === null) {
      if (currentMark) {
        transaction.removeMark(from, to, markType);
        changed = true;
      }
      return false;
    }
    const underlineColor = patch.underlineColor === undefined
      ? currentMark?.attrs.underlineColor ?? null
      : patch.underlineColor;
    const attributes = { underlineStyle: style, underlineColor };
    if (!isNotepadUnderlineAttributes(attributes)) return false;
    if (currentMark && currentStyle === style && (currentMark.attrs.underlineColor ?? null) === underlineColor) return false;
    if (currentMark) transaction.removeMark(from, to, markType);
    transaction.addMark(from, to, markType.create(attributes));
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export const NotepadStrikeFormatting = Extension.create({
  name: "notepadStrikeFormatting",

  addGlobalAttributes() {
    return [{
      types: ["strike"],
      attributes: {
        strikeStyle: {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-strike-style"),
          renderHTML: (attributes: Record<string, unknown>) => {
            const style = attributes.strikeStyle;
            if (typeof style !== "string" || !isNotepadStrikeAttributes({ strikeStyle: style })) return {};
            return {
              "data-notepad-strike-style": style,
              style: `text-decoration-line: line-through; text-decoration-style: ${style === "single" ? "solid" : "double"}`
            };
          }
        },
        strikeColor: {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-strike-color"),
          renderHTML: (attributes: Record<string, unknown>) => {
            const color = attributes.strikeColor;
            return typeof color === "string" && isNotepadStrikeAttributes({ strikeColor: color })
              ? { "data-notepad-strike-color": color, style: `text-decoration-color: ${color}` }
              : {};
          }
        }
      }
    }];
  },

  addCommands() {
    return {
      setNotepadStrike: (attributes) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadStrikeTransaction(state, attributes);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

export function notepadStrikeTransaction(
  state: EditorState,
  patch: NotepadStrikeAttributes
): Transaction | null {
  if (!isNotepadStrikeAttributes(patch)) return null;
  const markType = state.schema.marks.strike;
  if (!markType) return null;
  const transaction = state.tr
    .setMeta("notepadStrike", true)
    .setMeta("notepadRepeatFormattingCommand", { kind: "strike", patch: { ...patch } });
  if (state.selection.empty) {
    const currentMark = (state.storedMarks ?? state.selection.$from.marks())
      .find((mark) => mark.type === markType);
    const style = patch.strikeStyle === undefined
      ? currentMark?.attrs.strikeStyle ?? (currentMark ? "single" : null)
      : patch.strikeStyle;
    if (style === null) return transaction.removeStoredMark(markType);
    const strikeColor = patch.strikeColor === undefined
      ? currentMark?.attrs.strikeColor ?? null
      : patch.strikeColor;
    const attributes = { strikeStyle: style, strikeColor };
    return isNotepadStrikeAttributes(attributes)
      ? transaction.addStoredMark(markType.create(attributes))
      : null;
  }

  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
    if (!node.isText) return true;
    const from = Math.max(state.selection.from, position);
    const to = Math.min(state.selection.to, position + node.nodeSize);
    if (from >= to) return false;
    const currentMark = node.marks.find((mark) => mark.type === markType);
    const currentStyle = currentMark?.attrs.strikeStyle ?? (currentMark ? "single" : null);
    const style = patch.strikeStyle === undefined ? currentStyle : patch.strikeStyle;
    if (style === null) {
      if (currentMark) {
        transaction.removeMark(from, to, markType);
        changed = true;
      }
      return false;
    }
    const strikeColor = patch.strikeColor === undefined
      ? currentMark?.attrs.strikeColor ?? null
      : patch.strikeColor;
    const attributes = { strikeStyle: style, strikeColor };
    if (!isNotepadStrikeAttributes(attributes)) return false;
    if (currentMark && currentStyle === style && (currentMark.attrs.strikeColor ?? null) === strikeColor) return false;
    if (currentMark) transaction.removeMark(from, to, markType);
    transaction.addMark(from, to, markType.create(attributes));
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

export const NotepadImage = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      src: { default: "" },
      assetResourceId: { default: "" },
      assetFileId: { default: "" },
      fileName: { default: "" },
      mimeType: { default: "image/png" },
      alt: { default: "" },
      title: { default: null },
      widthMm: { default: 80 },
      wrapStyle: { default: "inline" },
      alignment: { default: "center" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-image]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const attributes: NotepadImageAttributes = {
      src: String(HTMLAttributes.src ?? ""),
      assetResourceId: String(HTMLAttributes.assetResourceId ?? ""),
      assetFileId: String(HTMLAttributes.assetFileId ?? ""),
      fileName: String(HTMLAttributes.fileName ?? ""),
      mimeType: String(HTMLAttributes.mimeType ?? "image/png") as NotepadImageMimeType,
      alt: String(HTMLAttributes.alt ?? ""),
      title: typeof HTMLAttributes.title === "string" ? HTMLAttributes.title : null,
      widthMm: Number(HTMLAttributes.widthMm),
      wrapStyle: String(HTMLAttributes.wrapStyle ?? "inline") as NotepadImageWrapStyle,
      alignment: String(HTMLAttributes.alignment ?? "center") as NotepadImageAlignment
    };
    const fallbackAttributes: NotepadImageAttributes = attributes;
    const valid = isNotepadImageAttributes(attributes);
    const image = valid ? attributes : {
      ...fallbackAttributes,
      src: "",
      assetResourceId: "invalid",
      assetFileId: "invalid",
      fileName: "invalid-image",
      mimeType: "image/png" as const,
      widthMm: 80,
      wrapStyle: "inline" as const,
      alignment: "center" as const
    };
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-notepad-image": "true",
      "data-notepad-image-wrap": image.wrapStyle,
      "data-notepad-image-alignment": image.alignment,
      "data-notepad-image-width-mm": String(image.widthMm),
      class: "notepad-image",
      style: notepadImageStyle(image)
    }), ["img", {
      alt: image.alt,
      draggable: "false",
      src: image.src,
      title: image.title ?? undefined
    }]];
  }
});

function notepadImageStyle(attributes: Pick<NotepadImageAttributes, "alignment" | "widthMm" | "wrapStyle">): string {
  const width = `width: ${String(attributes.widthMm)}mm; max-width: 100%`;
  if (attributes.wrapStyle === "square") {
    return `${width}; display: block; float: ${attributes.alignment === "right" ? "right" : "left"}; margin: 1.5mm ${attributes.alignment === "right" ? "0 3mm 2mm" : "3mm 2mm 0"}`;
  }
  const margin = attributes.alignment === "left" ? "1.5mm auto 1.5mm 0"
    : attributes.alignment === "right" ? "1.5mm 0 1.5mm auto" : "1.5mm auto";
  return `${width}; ${attributes.wrapStyle === "topBottom" ? "clear: both; display: block" : "display: inline-block; vertical-align: bottom"}; margin: ${margin}`;
}

export const NotepadFoundryWidget = Node.create({
  name: "foundryWidget",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      widgetType: { default: "objectReference" },
      title: { default: "Foundry component" },
      resourceRid: { default: null }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-notepad-foundry-widget]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, {
      "data-notepad-foundry-widget": "true",
      class: "notepad-foundry-widget"
    }), String(HTMLAttributes.title ?? "Foundry component")];
  }
});

export const NotepadTableOfContents = Node.create({
  name: "tableOfContents",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      title: { default: "目录 Contents" },
      maxLevel: { default: 3 },
      includePageNumbers: { default: true },
      entries: {
        default: [],
        parseHTML: (element: HTMLElement) => parseNotepadTableOfContentsEntries(
          element.getAttribute("data-notepad-toc-entries")
        ),
        renderHTML: () => ({})
      }
    };
  },

  parseHTML() {
    return [{ tag: "nav[data-notepad-table-of-contents]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const candidate = {
      title: node.attrs.title,
      maxLevel: node.attrs.maxLevel,
      includePageNumbers: node.attrs.includePageNumbers,
      entries: node.attrs.entries
    };
    const attributes: NotepadTableOfContentsAttributes = isNotepadTableOfContentsAttributes(candidate)
      ? candidate
      : { title: "目录 Contents", maxLevel: 3, includePageNumbers: true, entries: [] };
    const { entries: _entries, ...domAttributes } = HTMLAttributes;
    return [
      "nav",
      mergeAttributes(domAttributes, {
        "data-notepad-table-of-contents": "true",
        "data-notepad-toc-entries": JSON.stringify(attributes.entries),
        class: "notepad-table-of-contents"
      }),
      ["strong", { class: "notepad-toc-title" }, attributes.title],
      ["ol", {}, ...attributes.entries.map((entry) => [
        "li",
        {
          "data-notepad-toc-level": String(entry.level),
          "data-notepad-toc-target": entry.targetNodeId
        },
        ["span", { class: "notepad-toc-entry-title" }, entry.title],
        ...(attributes.includePageNumbers && entry.pageNumber
          ? [["span", { class: "notepad-toc-page-number" }, String(entry.pageNumber)]]
          : [])
      ])]
    ];
  }
});

export const NotepadBookmark = Node.create({
  name: "bookmark",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      name: { default: "bookmark" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-bookmark]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, {
      "aria-label": `Bookmark ${String(HTMLAttributes.name ?? "")}`,
      "data-notepad-bookmark": String(HTMLAttributes.name ?? ""),
      class: "notepad-bookmark"
    }), "\u2060"];
  }
});

export const NotepadCrossReference = Node.create({
  name: "crossReference",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      targetNodeId: { default: null },
      displayMode: { default: "title" },
      resolvedText: { default: "" },
      fallbackText: { default: "[Missing reference]" },
      targetStatus: { default: "missing" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-cross-reference]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = {
      targetNodeId: HTMLAttributes.targetNodeId,
      displayMode: HTMLAttributes.displayMode,
      resolvedText: HTMLAttributes.resolvedText,
      fallbackText: HTMLAttributes.fallbackText,
      targetStatus: HTMLAttributes.targetStatus
    };
    const valid = isNotepadCrossReferenceAttributes(candidate);
    const text = valid && candidate.targetStatus === "resolved"
      ? candidate.resolvedText
      : valid ? candidate.fallbackText : "[Missing reference]";
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-notepad-cross-reference": String(HTMLAttributes.targetNodeId ?? ""),
      "data-notepad-reference-status": valid ? candidate.targetStatus : "missing",
      class: `notepad-cross-reference${valid && candidate.targetStatus === "missing" ? " is-missing" : ""}`
    }), text];
  }
});

export const NotepadNoteReference = Node.create({
  name: "noteReference",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      noteId: { default: null },
      noteKind: { default: "footnote" },
      number: { default: 1 },
      noteText: { default: "" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-note-reference]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = {
      noteId: HTMLAttributes.noteId,
      noteKind: HTMLAttributes.noteKind,
      number: HTMLAttributes.number,
      noteText: HTMLAttributes.noteText
    };
    const valid = isNotepadNoteReferenceAttributes(candidate);
    const number = valid ? candidate.number : 1;
    return ["span", mergeAttributes(HTMLAttributes, {
      "aria-label": valid ? `${candidate.noteKind} ${String(number)}: ${candidate.noteText}` : "Note reference",
      "data-notepad-note-reference": valid ? candidate.noteId : "invalid-note",
      "data-notepad-note-kind": valid ? candidate.noteKind : "footnote",
      class: "notepad-note-reference",
      title: valid ? candidate.noteText : ""
    }), ["sup", {}, String(number)]];
  }
});

export const NotepadPageField = Node.create({
  name: "pageField",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      fieldKind: { default: "pageNumber" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-page-field]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = { fieldKind: HTMLAttributes.fieldKind };
    const fieldKind = isNotepadPageFieldAttributes(candidate) ? candidate.fieldKind : "pageNumber";
    return ["span", mergeAttributes(HTMLAttributes, {
      "aria-label": fieldKind === "pageCount" ? "Total pages" : "Page number",
      "data-notepad-page-field": fieldKind,
      class: "notepad-page-field",
      contenteditable: "false"
    })];
  }
});

export const NotepadRuby = Node.create({
  name: "ruby",
  group: "inline",
  inline: true,
  content: "text*",
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      annotation: {
        default: "",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-ruby") ?? ""
      }
    };
  },

  parseHTML() {
    return [{ tag: "ruby[data-notepad-ruby]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = { annotation: HTMLAttributes.annotation };
    const annotation = isNotepadRubyAttributes(candidate) ? candidate.annotation : "?";
    return ["ruby", mergeAttributes(HTMLAttributes, {
      "data-notepad-ruby": annotation,
      class: "notepad-ruby"
    }), ["span", { class: "notepad-ruby-base" }, 0], ["rt", { contenteditable: "false" }, annotation]];
  },

  addCommands() {
    return {
      setNotepadRuby: (annotation) => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadRubyTransaction(state, annotation);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      removeNotepadRuby: () => ({ commands }) => commands.command(({ state, dispatch }) => {
        const transaction = notepadRemoveRubyTransaction(state);
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  }
});

export function notepadRubyTransaction(state: EditorState, annotation: string): Transaction | null {
  if (!isNotepadRubyAttributes({ annotation }) || state.selection.empty || !state.selection.$from.sameParent(state.selection.$to)) {
    return null;
  }
  const rubyType = state.schema.nodes.ruby;
  if (!rubyType || !state.selection.$from.parent.inlineContent) return null;
  const content = state.selection.$from.parent.content.cut(
    state.selection.$from.parentOffset,
    state.selection.$to.parentOffset
  );
  if (!content.childCount || Array.from({ length: content.childCount }, (_, index) => content.child(index))
    .some((node) => !node.isText)) return null;
  const ruby = rubyType.create({ annotation }, content);
  return state.tr.replaceSelectionWith(ruby).setMeta("notepadRuby", true).scrollIntoView();
}

export function notepadRemoveRubyTransaction(state: EditorState): Transaction | null {
  if (!(state.selection instanceof NodeSelection) || state.selection.node.type.name !== "ruby") return null;
  return state.tr
    .replaceWith(state.selection.from, state.selection.to, state.selection.node.content)
    .setMeta("notepadRuby", true)
    .scrollIntoView();
}

export const NotepadCaption = Node.create({
  name: "caption",
  group: "block",
  content: "inline*",

  addAttributes() {
    return {
      nodeId: { default: null },
      captionKind: { default: "figure" },
      number: { default: 1 }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-notepad-caption]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = { captionKind: HTMLAttributes.captionKind, number: HTMLAttributes.number };
    const valid = isNotepadCaptionAttributes(candidate);
    const captionKind: NotepadCaptionKind = valid ? candidate.captionKind : "figure";
    const number = valid ? candidate.number : 1;
    return ["div", mergeAttributes(HTMLAttributes, {
      "data-notepad-caption": captionKind,
      "data-notepad-caption-number": String(number),
      class: "notepad-caption"
    }), ["span", { class: "notepad-caption-label", contenteditable: "false" }, `${notepadCaptionLabel(captionKind, number)}：`], ["span", { class: "notepad-caption-content" }, 0]];
  }
});

export const NotepadCaptionIndex = Node.create({
  name: "captionIndex",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      captionKind: { default: "figure" },
      title: { default: "插图目录 List of Figures" },
      entries: {
        default: [],
        parseHTML: (element: HTMLElement) => parseNotepadCaptionIndexEntries(
          element.getAttribute("data-notepad-caption-index-entries")
        ),
        renderHTML: () => ({})
      }
    };
  },

  parseHTML() {
    return [{ tag: "nav[data-notepad-caption-index]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const candidate = {
      captionKind: node.attrs.captionKind,
      title: node.attrs.title,
      entries: node.attrs.entries
    };
    const attributes: NotepadCaptionIndexAttributes = isNotepadCaptionIndexAttributes(candidate)
      ? candidate
      : { captionKind: "figure", title: "插图目录 List of Figures", entries: [] };
    return [
      "nav",
      mergeAttributes(HTMLAttributes, {
        "data-notepad-caption-index": attributes.captionKind,
        "data-notepad-caption-index-entries": JSON.stringify(attributes.entries),
        class: "notepad-caption-index"
      }),
      ["strong", { class: "notepad-caption-index-title" }, attributes.title],
      ["ol", {}, ...attributes.entries.map((entry) => [
        "li",
        { "data-notepad-caption-target": entry.targetNodeId },
        ["span", { class: "notepad-caption-index-entry" }, `${notepadCaptionLabel(attributes.captionKind, entry.number)}：${entry.title}`],
        ...(entry.pageNumber
          ? [["span", { class: "notepad-caption-index-page" }, String(entry.pageNumber)]]
          : [])
      ])]
    ];
  }
});

export const NotepadCitationSources = Extension.create({
  name: "notepadCitationSources",

  addGlobalAttributes() {
    return [{
      types: ["doc"],
      attributes: {
        citationSources: {
          default: [],
          parseHTML: (element: HTMLElement) => parseNotepadCitationSources(
            element.getAttribute("data-notepad-citation-sources")
          ),
          renderHTML: (attributes: Record<string, unknown>) => ({
            "data-notepad-citation-sources": JSON.stringify(
              isNotepadCitationSources(attributes.citationSources) ? attributes.citationSources : []
            )
          })
        }
      }
    }];
  }
});

export const NotepadCommentThreads = Extension.create({
  name: "notepadCommentThreads",

  addGlobalAttributes() {
    return [{
      types: ["doc"],
      attributes: {
        commentThreads: {
          default: [],
          parseHTML: (element: HTMLElement) => parseNotepadCommentThreads(
            element.getAttribute("data-notepad-comment-threads")
          ),
          renderHTML: (attributes: Record<string, unknown>) => ({
            "data-notepad-comment-threads": JSON.stringify(
              isNotepadCommentThreads(attributes.commentThreads) ? attributes.commentThreads : []
            )
          })
        }
      }
    }];
  }
});

export const NotepadCommentAnchor = Mark.create({
  name: "commentAnchor",
  inclusive: false,
  excludes: "",

  addAttributes() {
    return { threadId: { default: null } };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-comment-anchor]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const valid = isNotepadCommentAnchorAttributes({ threadId: HTMLAttributes.threadId });
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-notepad-comment-anchor": valid ? HTMLAttributes.threadId : "invalid",
      class: "notepad-comment-anchor"
    }), 0];
  }
});

export const NotepadTrackedChanges = Extension.create({
  name: "notepadTrackedChanges",

  addGlobalAttributes() {
    return [{
      types: ["doc"],
      attributes: {
        trackedChanges: {
          default: [],
          parseHTML: (element: HTMLElement) => parseNotepadTrackedChanges(
            element.getAttribute("data-notepad-tracked-changes")
          ),
          renderHTML: (attributes: Record<string, unknown>) => ({
            "data-notepad-tracked-changes": JSON.stringify(
              isNotepadTrackedChanges(attributes.trackedChanges) ? attributes.trackedChanges : []
            )
          })
        }
      }
    }];
  }
});

function trackedChangeMark(name: "trackedInsertion" | "trackedDeletion", className: string) {
  return Mark.create({
    name,
    inclusive: false,
    excludes: "",
    addAttributes: () => ({ changeId: { default: null } }),
    parseHTML: () => [{ tag: `span[data-notepad-${name === "trackedInsertion" ? "insertion" : "deletion"}]` }],
    renderHTML: ({ HTMLAttributes }) => {
      const valid = isNotepadTrackedChangeMarkAttributes({ changeId: HTMLAttributes.changeId });
      const attribute = name === "trackedInsertion" ? "data-notepad-insertion" : "data-notepad-deletion";
      return ["span", mergeAttributes(HTMLAttributes, {
        [attribute]: valid ? HTMLAttributes.changeId : "invalid",
        class: className
      }), 0];
    }
  });
}

export const NotepadTrackedInsertion = trackedChangeMark("trackedInsertion", "notepad-tracked-insertion");
export const NotepadTrackedDeletion = trackedChangeMark("trackedDeletion", "notepad-tracked-deletion");

export const NotepadHeadingNumbering = Extension.create({
  name: "notepadHeadingNumbering",

  addGlobalAttributes() {
    return [
      {
        types: ["doc"],
        attributes: {
          headingNumbering: {
            default: { enabled: false, style: "decimal", maxLevel: 3 },
            parseHTML: (element: HTMLElement) => parseNotepadHeadingNumbering(
              element.getAttribute("data-notepad-heading-numbering")
            ),
            renderHTML: (attributes: Record<string, unknown>) => ({
              "data-notepad-heading-numbering": JSON.stringify(
                isNotepadHeadingNumberingConfig(attributes.headingNumbering)
                  ? attributes.headingNumbering
                  : { enabled: false, style: "decimal", maxLevel: 3 }
              )
            })
          }
        }
      },
      {
        types: ["heading"],
        attributes: {
          outlineNumber: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute("data-notepad-outline-number"),
            renderHTML: (attributes: Record<string, unknown>) => (
              typeof attributes.outlineNumber === "string" && attributes.outlineNumber
                ? { "data-notepad-outline-number": attributes.outlineNumber }
                : {}
            )
          }
        }
      }
    ];
  }
});

export const NotepadCitation = Node.create({
  name: "citation",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      sourceId: { default: null },
      citationStyle: { default: "authorYear" },
      locator: { default: null },
      resolvedText: { default: "" },
      sourceStatus: { default: "missing" }
    };
  },

  parseHTML() {
    return [{ tag: "span[data-notepad-citation]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const candidate = {
      sourceId: HTMLAttributes.sourceId,
      citationStyle: HTMLAttributes.citationStyle,
      locator: HTMLAttributes.locator,
      resolvedText: HTMLAttributes.resolvedText,
      sourceStatus: HTMLAttributes.sourceStatus
    };
    const valid = isNotepadCitationAttributes(candidate);
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-notepad-citation": String(HTMLAttributes.sourceId ?? ""),
      "data-notepad-citation-status": valid ? candidate.sourceStatus : "missing",
      class: `notepad-citation${valid && candidate.sourceStatus === "missing" ? " is-missing" : ""}`
    }), valid && candidate.sourceStatus === "resolved" ? candidate.resolvedText : "[Missing citation]"];
  }
});

export const NotepadBibliography = Node.create({
  name: "bibliography",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      nodeId: { default: null },
      title: { default: "参考文献 References" },
      citationStyle: { default: "authorYear" },
      entries: { default: [], renderHTML: () => ({}) }
    };
  },

  parseHTML() {
    return [{ tag: "section[data-notepad-bibliography]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const candidate = { title: node.attrs.title, citationStyle: node.attrs.citationStyle, entries: node.attrs.entries };
    const attributes: NotepadBibliographyAttributes = isNotepadBibliographyAttributes(candidate)
      ? candidate
      : { title: "参考文献 References", citationStyle: "authorYear", entries: [] };
    return ["section", mergeAttributes(HTMLAttributes, {
      "data-notepad-bibliography": attributes.citationStyle,
      class: "notepad-bibliography"
    }), ["strong", { class: "notepad-bibliography-title" }, attributes.title], [
      "ol", {}, ...attributes.entries.map((entry) => ["li", { "data-notepad-source-id": entry.sourceId }, entry.formattedText])
    ]];
  }
});

function parseNotepadCitationSources(value: string | null): NotepadCitationSource[] {
  if (!value || value.length > 500_000) return [];
  try {
    const sources: unknown = JSON.parse(value);
    return isNotepadCitationSources(sources) ? sources : [];
  } catch {
    return [];
  }
}

function parseNotepadCommentThreads(value: string | null): NotepadCommentThread[] {
  if (!value || value.length > 2_000_000) return [];
  try {
    const threads: unknown = JSON.parse(value);
    return isNotepadCommentThreads(threads) ? threads : [];
  } catch {
    return [];
  }
}

function parseNotepadTrackedChanges(value: string | null): NotepadTrackedChangeRecord[] {
  if (!value || value.length > 4_000_000) return [];
  try {
    const changes: unknown = JSON.parse(value);
    return isNotepadTrackedChanges(changes) ? changes : [];
  } catch {
    return [];
  }
}

function parseNotepadHeadingNumbering(value: string | null): NotepadHeadingNumberingConfig {
  if (!value || value.length > 500) return { enabled: false, style: "decimal", maxLevel: 3 };
  try {
    const config: unknown = JSON.parse(value);
    return isNotepadHeadingNumberingConfig(config)
      ? config
      : { enabled: false, style: "decimal", maxLevel: 3 };
  } catch {
    return { enabled: false, style: "decimal", maxLevel: 3 };
  }
}

export function notepadCaptionIndexTransaction(
  state: EditorState,
  entriesByKind: Readonly<Record<NotepadCaptionKind, readonly NotepadCaptionIndexEntry[]>>
): Transaction | null {
  const transaction = state.tr.setMeta("notepadCaptionIndex", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name !== "captionIndex") return true;
    const captionKind: NotepadCaptionKind = node.attrs.captionKind === "table" || node.attrs.captionKind === "equation"
      ? node.attrs.captionKind
      : "figure";
    const entries = [...entriesByKind[captionKind]];
    if (JSON.stringify(node.attrs.entries) === JSON.stringify(entries)) return false;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, entries });
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

function parseNotepadCaptionIndexEntries(value: string | null): NotepadCaptionIndexEntry[] {
  if (!value || value.length > 200_000) return [];
  try {
    const entries: unknown = JSON.parse(value);
    const candidate = { captionKind: "figure", title: "Index", entries };
    return isNotepadCaptionIndexAttributes(candidate) ? candidate.entries : [];
  } catch {
    return [];
  }
}

export const NotepadNoteNumbering = Extension.create({
  name: "notepadNoteNumbering",

  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction: (transactions, _oldState, newState) => {
        if (!transactions.some((transaction) => transaction.docChanged)
          || transactions.some((transaction) => transaction.getMeta("notepadNoteNumbering"))) return null;
        return notepadRenumberNotesTransaction(newState);
      }
    })];
  }
});

export const NotepadCaptionNumbering = Extension.create({
  name: "notepadCaptionNumbering",

  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction: (transactions, _oldState, newState) => {
        if (!transactions.some((transaction) => transaction.docChanged)
          || transactions.some((transaction) => transaction.getMeta("notepadCaptionNumbering"))) return null;
        return notepadRenumberCaptionsTransaction(newState);
      }
    })];
  }
});

export function notepadTableOfContentsTransaction(
  state: EditorState,
  entries: readonly NotepadTableOfContentsEntry[]
): Transaction | null {
  const transaction = state.tr.setMeta("notepadTableOfContents", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name !== "tableOfContents") return true;
    const maxLevel = Number(node.attrs.maxLevel);
    const nextEntries = entries.filter((entry) => entry.level <= maxLevel);
    if (!isNotepadTableOfContentsAttributes({
      title: node.attrs.title,
      maxLevel: node.attrs.maxLevel,
      includePageNumbers: node.attrs.includePageNumbers,
      entries: nextEntries
    }) || JSON.stringify(node.attrs.entries) === JSON.stringify(nextEntries)) return false;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, entries: nextEntries });
    changed = true;
    return false;
  });
  return changed ? transaction.scrollIntoView() : null;
}

function parseNotepadTableOfContentsEntries(value: string | null): NotepadTableOfContentsEntry[] {
  if (!value || value.length > 100_000) return [];
  try {
    const entries: unknown = JSON.parse(value);
    const candidate = {
      title: "目录 Contents",
      maxLevel: 3,
      includePageNumbers: true,
      entries
    };
    return isNotepadTableOfContentsAttributes(candidate) ? candidate.entries : [];
  } catch {
    return [];
  }
}

export type NotepadPageBreakDeleteDirection = "backward" | "forward";

export function notepadBlankPageInsertionAvailable(state: EditorState): boolean {
  const { selection } = state;
  return selection instanceof TextSelection
    && selection.$from.depth === 1
    && selection.$to.depth === 1
    && selection.$from.parent.isTextblock
    && selection.$to.parent.isTextblock;
}

export function notepadBlankPageInsertionTransaction(state: EditorState): Transaction | null {
  if (!notepadBlankPageInsertionAvailable(state)) return null;
  const { from, to } = state.selection;
  const startsAtDocumentBoundary = from === 1;
  const endsAtDocumentBoundary = to === state.doc.content.size - 1;
  const blocks: ProseMirrorNode[] = [];
  if (!startsAtDocumentBoundary) blocks.push(state.schema.nodes.pageBreak!.create());
  blocks.push(state.schema.nodes.paragraph!.create());
  if (!endsAtDocumentBoundary) blocks.push(state.schema.nodes.pageBreak!.create());
  const transaction = state.tr.replaceRange(
    from,
    to,
    new Slice(Fragment.fromArray(blocks), 0, 0)
  );
  let blankParagraphCaret: number | null = null;
  transaction.doc.forEach((node, offset) => {
    if (blankParagraphCaret === null
      && node.type.name === "paragraph"
      && node.content.size === 0
      && node.attrs.nodeId == null) {
      blankParagraphCaret = offset + 1;
    }
  });
  if (blankParagraphCaret !== null) {
    transaction.setSelection(TextSelection.create(transaction.doc, blankParagraphCaret));
  }
  return transaction.scrollIntoView();
}

export function notepadAdjacentPageBreakDeletionTransaction(
  state: EditorState,
  direction: NotepadPageBreakDeleteDirection
): Transaction | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;

  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.depth < 1) return null;

  if (direction === "backward") {
    if ($from.parentOffset !== 0) return null;
    const boundary = $from.before($from.depth);
    const pageBreak = state.doc.resolve(boundary).nodeBefore;
    if (pageBreak?.type.name !== "pageBreak") return null;
    return state.tr.delete(boundary - pageBreak.nodeSize, boundary).scrollIntoView();
  }

  if ($from.parentOffset !== $from.parent.content.size) return null;
  const boundary = $from.after($from.depth);
  const pageBreak = state.doc.resolve(boundary).nodeAfter;
  if (pageBreak?.type.name !== "pageBreak") return null;
  return state.tr.delete(boundary, boundary + pageBreak.nodeSize).scrollIntoView();
}

export const NotepadPageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,

  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => this.editor.commands.insertContent({ type: this.name }),
      Backspace: () => this.editor.commands.command(({ state, dispatch }) => {
        const transaction = notepadAdjacentPageBreakDeletionTransaction(state, "backward");
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      }),
      Delete: () => this.editor.commands.command(({ state, dispatch }) => {
        const transaction = notepadAdjacentPageBreakDeletionTransaction(state, "forward");
        if (!transaction) return false;
        dispatch?.(transaction);
        return true;
      })
    };
  },

  parseHTML() {
    return [{ tag: "div[data-notepad-page-break]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, {
      "aria-label": "Page break",
      "data-notepad-page-break": "true",
      class: "notepad-page-break",
      role: "separator"
    })];
  }
});

export const NotepadColumnBreak = Node.create({
  name: "columnBreak",
  group: "block",
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: "div[data-notepad-column-break]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, {
      "aria-label": "Column break",
      "data-notepad-column-break": "true",
      class: "notepad-column-break",
      role: "separator"
    })];
  }
});

type NotepadSectionBreakType = "nextPage" | "continuous" | "oddPage" | "evenPage";

function notepadSectionBreakType(value: unknown): NotepadSectionBreakType {
  return value === "continuous" || value === "oddPage" || value === "evenPage" ? value : "nextPage";
}

export const NotepadSectionBreak = Node.create({
  name: "sectionBreak",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      sectionId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-notepad-section-id"),
        renderHTML: (attributes) => attributes.sectionId
          ? { "data-notepad-section-id": String(attributes.sectionId) }
          : {}
      },
      breakType: {
        default: "nextPage",
        parseHTML: (element) => notepadSectionBreakType(element.getAttribute("data-notepad-section-break")),
        renderHTML: (attributes) => ({
          "data-notepad-section-break": notepadSectionBreakType(attributes.breakType)
        })
      }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-notepad-section-break]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const breakType = notepadSectionBreakType(node.attrs.breakType);
    return ["div", mergeAttributes(HTMLAttributes, {
      "aria-label": "Section break",
      class: `notepad-section-break is-${breakType === "nextPage" ? "next-page"
        : breakType === "oddPage" ? "odd-page" : breakType === "evenPage" ? "even-page" : "continuous"}`,
      role: "separator"
    })];
  }
});

export const NOTEPAD_PARAGRAPH_FORMAT_NODE_TYPES = ["paragraph", "heading", "bulletList", "orderedList"];

export function notepadClearAllFormattingTransaction(
  state: EditorState
): Transaction | null {
  const clearText = notepadSelectionHasDirectTextFormatting(state);
  const positions = selectedNotepadParagraphPositions(state);
  const paragraphResets = positions.map((position) => {
    const node = state.doc.nodeAt(position);
    return node ? { node, position, reset: notepadDirectParagraphResetAttributes(node) } : null;
  }).filter((entry): entry is { node: ProseMirrorNode; position: number; reset: Record<string, unknown> } => Boolean(entry));
  const clearParagraphs = paragraphResets.some(({ node, reset }) => (
    Object.entries(reset).some(([name, value]) => node.attrs[name] !== value)
  ));
  if (!clearText && !clearParagraphs) return null;

  const transaction = state.tr.setMeta("notepadClearAllFormatting", true);
  if (clearText) {
    for (const name of NOTEPAD_DIRECT_TEXT_FORMAT_MARK_TYPES) {
      const markType = state.schema.marks[name];
      if (!markType) continue;
      if (state.selection.empty) transaction.removeStoredMark(markType);
      else transaction.removeMark(state.selection.from, state.selection.to, markType);
    }
  }
  for (const { node, position, reset } of paragraphResets) {
    if (Object.entries(reset).every(([name, value]) => node.attrs[name] === value)) continue;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, ...reset });
  }
  return state.selection.empty || transaction.docChanged ? transaction.scrollIntoView() : null;
}

export function selectedNotepadParagraphPositions(state: EditorState): number[] {
  const types = new Set(["paragraph", "heading", "bulletList", "orderedList"]);
  const positions = new Set<number>();
  if (state.selection.empty) {
    for (let depth = state.selection.$from.depth; depth > 0; depth -= 1) {
      if (types.has(state.selection.$from.node(depth).type.name)) {
        positions.add(state.selection.$from.before(depth));
      }
    }
  } else {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, position) => {
      if (types.has(node.type.name)) positions.add(position);
      return node.type.name !== "paragraph" && node.type.name !== "heading";
    });
  }
  return [...positions].sort((left, right) => left - right);
}

export function notepadDirectParagraphResetAttributes(node: ProseMirrorNode): Record<string, unknown> {
  const reset: Record<string, unknown> = {};
  for (const name of NOTEPAD_FORMAT_PAINTER_BLOCK_ATTRIBUTES) {
    if (!Object.prototype.hasOwnProperty.call(node.attrs, name)) continue;
    if (name === "keepLinesTogether" || name === "keepWithNext") {
      reset[name] = node.type.name === "heading";
    } else if (name === "widowOrphanControl") {
      reset[name] = true;
    } else if (name === "pageBreakBefore") {
      reset[name] = false;
    } else {
      reset[name] = null;
    }
  }
  return reset;
}
