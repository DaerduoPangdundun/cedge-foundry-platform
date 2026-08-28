import { HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  NOTEPAD_EDITOR_SCHEMA_VERSION,
  NOTEPAD_ROOT_SECTION_ID,
  notepadPageRegionProperty,
  notepadDocumentPlainText,
  notepadSectionIds,
  resolveNotepadSectionRegion,
  resolveNotepadPageDecoration,
  resolveNotepadPageNumbering,
  resolveNotepadEffectiveHorizontalMargins,
  formatNotepadPageNumber,
  selectNotepadPageRegionVariant,
  type NotepadFontFamily,
  type NotepadBaselinePosition,
  type NotepadCharacterCase,
  type NotepadTextLanguage,
  type NotepadTextEmphasisStyle,
  type NotepadTextEmphasisPosition,
  type NotepadFontKerningMode,
  type NotepadFontLigatureMode,
  type NotepadNumericSpacingMode,
  type NotepadNumericFigureMode,
  type NotepadNumericFractionMode,
  type NotepadUnderlineStyle,
  type NotepadStrikeStyle,
  type NotepadBulletListStyle,
  type NotepadCaptionKind,
  type NotepadCitationSource,
  type NotepadDocumentNode,
  type NotepadNumberingStyle,
  type NotepadPageRegion,
  type NotepadLineNumberMode,
  type NotepadWatermark,
  type NotepadPageRegionOptions,
  type NotepadPageRegionVariant,
  type NotepadParagraphBorderStyle,
  type NotepadParagraphStyle,
  type NotepadPageSetup,
  type NotepadPageSize,
  type NotepadSectionOverride,
  type NotepadTabStop,
  type NotepadTabStopAlignment,
  type NotepadTabStopLeader
} from "#shared/notepad";
import * as Y from "yjs";
import {
  Editor,
  notepadDocumentOutline,
  setNotepadInlineAiSuggestion,
  type JSONContent,
  type NotepadInterchangeDiagnostic,
  type NotepadInterchangeFormat,
  type ProseMirrorNode,
  type NotepadTextStatistics
} from "#notepad-runtime/editor";
import { type NotepadYjsSectionOverrideState } from "#notepad-runtime/transformer";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import type { NotepadDocument } from "../model/notepadProjectResources";
import { useNotepadYjsSession } from "../runtime/useNotepadYjsSession";
import { pageIndexForPosition, type NotepadPaginationPage, type NotepadPaginationPlan } from "./notepadPagination";
import { notepadEditorSnapshot } from "./notepadEditorSnapshot";
import type {
  NotepadAiInlineSuggestionPort,
  NotepadEditorContextSnapshot,
  NotepadRibbonTab
} from "./notepadEditorContracts";

export interface NotepadInterchangePreview {
  direction: "import" | "export";
  format: NotepadInterchangeFormat;
  fileName: string;
  content: string;
  document?: JSONContent;
  diagnostics: NotepadInterchangeDiagnostic[];
}

export type NotepadPageSetupDialogTab = "margins" | "paper" | "layout";

export interface NotepadPageSetupDraft {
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

export interface NotepadLineNumberDraft {
  mode: NotepadLineNumberMode;
  startAt: string;
  countBy: string;
  distanceMm: string;
}

export interface NotepadColumnLayoutDraft {
  count: 1 | 2 | 3;
  gapMm: string;
  separator: boolean;
  widthPreset: "equal" | "leftNarrow" | "rightNarrow" | "custom";
  widthsPct: [string, string, string];
}

export const emptyPageSetupDraft: NotepadPageSetupDraft = {
  pageSize: "A4",
  orientation: "portrait",
  customWidth: "210",
  customHeight: "297",
  headerDistance: "12.7",
  footerDistance: "12.7",
  differentFirstPage: false,
  differentOddEven: false,
  top: "20",
  right: "20",
  bottom: "20",
  left: "20",
  gutter: "0",
  mirror: false
};

export const emptyLineNumberDraft: NotepadLineNumberDraft = {
  mode: "none",
  startAt: "1",
  countBy: "1",
  distanceMm: "5"
};

export const emptyColumnLayoutDraft: NotepadColumnLayoutDraft = {
  count: 1,
  gapMm: "10",
  separator: false,
  widthPreset: "equal",
  widthsPct: ["100", "", ""]
};

export const wordFontSizePresets = [6, 7, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72, 96] as const;

export const notepadWordRibbonTabs: ReadonlyArray<{
  id: NotepadRibbonTab | "file" | "design" | "references" | "mailings" | "review" | "help";
  label: MessageKey;
  enabled: boolean;
}> = [
  { id: "file", label: "notepad.ribbon.file", enabled: true },
  { id: "home", label: "notepad.ribbon.home", enabled: true },
  { id: "insert", label: "notepad.ribbon.insert", enabled: true },
  { id: "design", label: "notepad.ribbon.design", enabled: true },
  { id: "layout", label: "notepad.ribbon.layout", enabled: true },
  { id: "references", label: "notepad.ribbon.references", enabled: true },
  { id: "mailings", label: "notepad.ribbon.mailings", enabled: false },
  { id: "review", label: "notepad.ribbon.review", enabled: true },
  { id: "view", label: "notepad.ribbon.view", enabled: true },
  { id: "help", label: "notepad.ribbon.help", enabled: false }
];

export function RibbonGroup({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  return (
    <div className={["notepad-ribbon-group", className].filter(Boolean).join(" ")}>
      <div className="notepad-ribbon-group-controls">{children}</div>
      <span>{label}</span>
    </div>
  );
}

export function StatisticsRow({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function FontDialogSelect({
  label,
  value,
  mixed = false,
  options,
  suffix,
  onChange
}: {
  label: string;
  value: number | null;
  mixed?: boolean;
  options: readonly number[];
  suffix: string;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className="notepad-font-dialog-field">
      <span>{label}</span>
      <HTMLSelect
        aria-label={label}
        fill
        value={value ?? ""}
        onChange={(event) => onChange(event.currentTarget.value ? Number(event.currentTarget.value) : null)}
      >
        <option value="">{mixed ? "" : "—"}</option>
        {options.map((option) => <option key={option} value={option}>{option}{suffix}</option>)}
      </HTMLSelect>
    </label>
  );
}

export function ParagraphDialogMetricField({
  ariaLabel,
  disabled = false,
  label,
  max,
  min,
  step,
  suffix,
  value,
  onChange
}: {
  ariaLabel: string;
  disabled?: boolean;
  label: string;
  max: number;
  min: number;
  step: number;
  suffix: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="notepad-paragraph-dialog-field">
      <span>{label}</span>
      <div className="notepad-paragraph-dialog-metric">
        <InputGroup
          aria-label={ariaLabel}
          disabled={disabled}
          inputMode="decimal"
          max={max}
          min={min}
          step={step}
          type="number"
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <span>{suffix}</span>
      </div>
    </label>
  );
}

export function notepadEditorContextSnapshot(
  editor: Editor,
  ydoc?: Y.Doc,
  isComposing = editor.view.composing
): NotepadEditorContextSnapshot {
  const { from, to } = editor.state.selection;
  const { $from } = editor.state.selection;
  const cursorIsInTextblock = from === to && $from.parent.isTextblock;
  const cursorNodeId = cursorIsInTextblock && typeof $from.parent.attrs.nodeId === "string"
    ? $from.parent.attrs.nodeId
    : null;
  const cursorTextOffset = cursorIsInTextblock
    ? notepadPlainTextOffsetAtContentOffset($from.parent, $from.parentOffset)
    : null;
  const selectedText = editor.state.doc.textBetween(from, to, "\n");
  const selectionReplacements: NonNullable<NotepadEditorContextSnapshot["selectionReplacements"]> = [];
  const selectedSegments: string[] = [];
  let selectionContainsStructuredInlineContent = false;
  if (from !== to) {
    editor.state.doc.nodesBetween(from, to, (node, position) => {
      if (!node.isTextblock) return true;
      const nodeId = typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "";
      const contentStart = position + 1;
      const selectedRange = notepadPlainTextSelectionRange(
        node,
        Math.max(0, from - contentStart),
        Math.min(node.content.size, to - contentStart)
      );
      if (!selectedRange) {
        selectionContainsStructuredInlineContent = true;
      } else if (nodeId && selectedRange.toOffset > selectedRange.fromOffset) {
        selectionReplacements.push({
          nodeId,
          fromOffset: selectedRange.fromOffset,
          toOffset: selectedRange.toOffset,
          ...(selectedRange.fromAffinity ? { fromAffinity: selectedRange.fromAffinity } : {}),
          ...(selectedRange.toAffinity ? { toAffinity: selectedRange.toAffinity } : {})
        });
        selectedSegments.push(selectedRange.text);
      }
      return false;
    });
  }
  const selectionReplacementIsExact = !selectionContainsStructuredInlineContent
    && selectionReplacements.length > 0
    && selectionReplacements.length <= 100
    && selectedSegments.join("\n") === selectedText;
  const nodeIds = new Set<string>();
  if (from === to) {
    for (let depth = 1; depth <= $from.depth; depth += 1) addNodeId($from.node(depth), nodeIds);
    if (!nodeIds.size) {
      editor.state.doc.forEach((node, offset) => {
        if (from >= offset && from <= offset + node.nodeSize) addNodeId(node, nodeIds);
      });
    }
  } else {
    editor.state.doc.nodesBetween(from, to, (node) => {
      addNodeId(node, nodeIds);
      return true;
    });
  }
  const nearbyFrom = Math.max(0, from - 2_000);
  const nearbyTo = Math.min(editor.state.doc.content.size, to + 2_000);
  const snapshot = notepadEditorSnapshot(editor);
  const targetNodes: NotepadEditorContextSnapshot["targetNodes"] = [];
  editor.state.doc.descendants((node) => {
    const nodeId = typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "";
    if (!nodeId || !nodeIds.has(nodeId)) return true;
    targetNodes.push({
      nodeId,
      text: node.textContent.slice(0, 100_000),
      truncated: node.textContent.length > 100_000
    });
    return targetNodes.length < 100;
  });
  return {
    revision: {
      editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
      collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
      yjsStateVector: ydoc ? bytesToBase64Url(Y.encodeStateVector(ydoc)) : "local-document",
      capturedAt: new Date().toISOString()
    },
    selection: {
      yjsField: "default",
      sectionId: snapshot.currentSectionId,
      from,
      to,
      nodeIds: Array.from(nodeIds),
      selectedText: selectedText.slice(0, 40_000),
      truncated: selectedText.length > 40_000
    },
    cursor: {
      atTextblockEnd: cursorIsInTextblock && $from.parentOffset === $from.parent.content.size,
      isComposing,
      nodeId: cursorNodeId,
      nodeType: cursorIsInTextblock ? $from.parent.type.name : null,
      textOffset: cursorTextOffset
    },
    ...(selectionReplacementIsExact ? { selectionReplacements } : {}),
    ...(selectionContainsStructuredInlineContent
      ? { selectionPolishUnavailableReason: "structured-inline-content" as const }
      : {}),
    nearbyText: editor.state.doc.textBetween(nearbyFrom, nearbyTo, "\n").slice(0, 40_000),
    targetNodes,
    outline: notepadDocumentOutline(editor.state.doc)
      .filter((item): item is typeof item & { nodeId: string } => Boolean(item.nodeId))
      .map((item) => ({ nodeId: item.nodeId, level: item.level, title: item.title }))
  };
}

export function notepadPlainTextSelectionRange(
  node: ProseMirrorNode,
  fromContentOffset: number,
  toContentOffset: number
): {
  fromOffset: number;
  toOffset: number;
  fromAffinity?: "after";
  toAffinity?: "after";
  text: string;
} | null {
  const from = Math.max(0, Math.min(node.content.size, fromContentOffset));
  const to = Math.max(from, Math.min(node.content.size, toContentOffset));
  let intersectsStructuredInlineContent = false;
  node.forEach((child, childOffset) => {
    if (!child.isText && from < childOffset + child.nodeSize && to > childOffset) {
      intersectsStructuredInlineContent = true;
    }
  });
  if (intersectsStructuredInlineContent) return null;

  const fromOffset = notepadPlainTextOffsetAtContentOffset(node, from);
  const toOffset = notepadPlainTextOffsetAtContentOffset(node, to);
  if (fromOffset === null || toOffset === null || toOffset < fromOffset) return null;
  return {
    fromOffset,
    toOffset,
    ...(notepadPlainTextBoundaryFollowsStructuredInline(node, from) ? { fromAffinity: "after" as const } : {}),
    ...(notepadPlainTextBoundaryFollowsStructuredInline(node, to) ? { toAffinity: "after" as const } : {}),
    text: node.textContent.slice(fromOffset, toOffset)
  };
}

export function notepadPlainTextBoundaryFollowsStructuredInline(
  node: ProseMirrorNode,
  contentOffset: number
): boolean {
  const boundedOffset = Math.max(0, Math.min(node.content.size, contentOffset));
  let followsStructuredInlineContent = false;
  node.forEach((child, childOffset) => {
    if (!child.isText && childOffset + child.nodeSize === boundedOffset) {
      followsStructuredInlineContent = true;
    }
  });
  return followsStructuredInlineContent;
}

export function notepadPlainTextOffsetAtContentOffset(
  node: ProseMirrorNode,
  contentOffset: number
): number | null {
  const boundedOffset = Math.max(0, Math.min(node.content.size, contentOffset));
  let textOffset = 0;
  let mappedOffset: number | null | undefined;
  node.forEach((child, childOffset) => {
    if (mappedOffset !== undefined) return;
    const childEnd = childOffset + child.nodeSize;
    if (boundedOffset > childEnd) {
      textOffset += child.textContent.length;
      return;
    }
    if (child.isText) {
      mappedOffset = textOffset + Math.max(0, Math.min(child.textContent.length, boundedOffset - childOffset));
      return;
    }
    if (boundedOffset === childOffset) {
      mappedOffset = textOffset;
    } else if (boundedOffset === childEnd) {
      mappedOffset = textOffset + child.textContent.length;
    } else {
      mappedOffset = null;
    }
  });
  if (mappedOffset !== undefined) return mappedOffset;
  return boundedOffset === node.content.size ? node.textContent.length : null;
}

export function createNotepadAiInlineSuggestionPort(editor: Editor): NotepadAiInlineSuggestionPort {
  return {
    show: ({ id, keyboardHint, text, expectedPosition, onAccept, onDismiss }) => {
      const selection = editor.state.selection;
      if (!editor.isEditable || !selection.empty || selection.from !== expectedPosition) return false;
      setNotepadInlineAiSuggestion(editor, {
        id,
        keyboardHint,
        position: expectedPosition,
        text,
        onAccept,
        onDismiss
      });
      return true;
    },
    clear: () => setNotepadInlineAiSuggestion(editor, null)
  };
}

export function addNodeId(node: { attrs: Record<string, unknown> }, ids: Set<string>): void {
  if (typeof node.attrs.nodeId === "string" && node.attrs.nodeId) ids.add(node.attrs.nodeId);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/gu, "");
}

export function ParagraphFormatSelect({
  ariaLabel,
  disabled,
  value,
  mixed = false,
  values,
  defaultLabel,
  suffix = "",
  onRememberSelection,
  onChange
}: {
  ariaLabel: string;
  disabled: boolean;
  value: number | null;
  mixed?: boolean;
  values: readonly number[];
  defaultLabel: string;
  suffix?: string;
  onRememberSelection: () => void;
  onChange: (value: number | null) => void;
}) {
  return (
    <HTMLSelect
      aria-label={ariaLabel}
      disabled={disabled}
      minimal
      value={value ?? ""}
      onFocus={onRememberSelection}
      onMouseDown={onRememberSelection}
      onChange={(event) => {
        const next = event.currentTarget.value;
        onChange(next === "" ? null : Number(next));
      }}
    >
      <option value="">{mixed ? "" : defaultLabel}</option>
      {values.map((option) => (
        <option key={option} value={option}>{option}{suffix}</option>
      ))}
    </HTMLSelect>
  );
}

export function ParagraphFormatNumberInput({
  ariaLabel,
  disabled,
  value,
  mixed = false,
  min,
  max,
  step,
  defaultLabel,
  suffix = "",
  onRememberSelection,
  onChange
}: {
  ariaLabel: string;
  disabled: boolean;
  value: number | null;
  mixed?: boolean;
  min: number;
  max: number;
  step: number;
  defaultLabel: string;
  suffix?: string;
  onRememberSelection: () => void;
  onChange: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  useEffect(() => {
    setDraft(value === null ? "" : String(value));
  }, [value]);
  const formattedValue = value === null ? "" : String(value);
  const commit = (nextDraft: string) => {
    const normalized = nextDraft.trim();
    if (!normalized) {
      onChange(null);
      return;
    }
    const next = Number(normalized);
    const aligned = Math.abs((next - min) / step - Math.round((next - min) / step)) < 1e-8;
    if (!Number.isFinite(next) || next < min || next > max || !aligned) {
      setDraft(formattedValue);
      return;
    }
    onChange(next);
  };
  return (
    <InputGroup
      aria-label={ariaLabel}
      className="notepad-paragraph-number-input"
      disabled={disabled}
      inputMode="decimal"
      max={max}
      min={min}
      placeholder={mixed ? "" : `${defaultLabel}${suffix}`}
      step={step}
      type="number"
      value={draft}
      onFocus={onRememberSelection}
      onMouseDown={onRememberSelection}
      onBlur={(event) => commit(event.currentTarget.value)}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.currentTarget.value = formattedValue;
          setDraft(formattedValue);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export interface NotepadSystemClipboardContent {
  plainText?: string;
  html?: string;
  readSucceeded: boolean;
}

export async function readNotepadSystemClipboard(): Promise<NotepadSystemClipboardContent> {
  const clipboard = navigator.clipboard;
  let plainText: string | undefined;
  let html: string | undefined;
  let readSucceeded = false;
  try {
    if (typeof clipboard?.read === "function") {
      const items = await clipboard.read();
      readSucceeded = true;
      for (const item of items) {
        if (html === undefined && item.types.includes("text/html")) {
          html = await (await item.getType("text/html")).text();
        }
        if (plainText === undefined && item.types.includes("text/plain")) {
          plainText = await (await item.getType("text/plain")).text();
        }
        if (html !== undefined && plainText !== undefined) break;
      }
    }
  } catch {
    // Some browsers expose read() but grant only the narrower text permission.
  }
  if (plainText === undefined) {
    try {
      if (clipboard?.readText) {
        plainText = await clipboard.readText();
        readSucceeded = true;
      }
    } catch {
      // The caller may still use the governed same-session clipboard snapshot.
    }
  }
  return { plainText, html, readSucceeded };
}

export function insertClipboardPlainText(editor: Editor, value: string): void {
  const lines = value.replace(/\r\n?/gu, "\n").split("\n");
  const content: JSONContent | JSONContent[] = lines.length === 1
    ? { type: "text", text: lines[0] ?? "" }
    : lines.map((line) => ({
        type: "paragraph",
        content: line ? [{ type: "text", text: line }] : []
      }));
  editor.chain().focus().insertContent(content).run();
}

export type NotepadParagraphAlignment = "left" | "center" | "right" | "justify";

export type NotepadSpecialIndent = "none" | "firstLine" | "hanging";

export type NotepadParagraphDialogTab = "indentsSpacing" | "linePageBreaks";

export type NotepadFontDialogTab = "font" | "advanced";

export type NotepadParagraphDecorationDialogTab = "borders" | "shading";

export interface NotepadFontDialogDraft {
  fontFamily: NotepadFontFamily | null;
  fontSizePt: string;
  color: string | null;
  language: NotepadTextLanguage | null;
  bold: boolean | null;
  italic: boolean | null;
  underlineStyle: NotepadUnderlineStyle | null;
  underlineColor: string | null;
  strikeStyle: NotepadStrikeStyle | null;
  strikeColor: string | null;
  baselinePosition: NotepadBaselinePosition | null;
  characterCase: NotepadCharacterCase | null;
  emphasisStyle: NotepadTextEmphasisStyle | null;
  emphasisPosition: NotepadTextEmphasisPosition | null;
  letterSpacingPt: number | null;
  horizontalScalePercent: number | null;
  fontKerning: NotepadFontKerningMode | null;
  fontLigatures: NotepadFontLigatureMode | null;
  numericSpacing: NotepadNumericSpacingMode | null;
  numericFigure: NotepadNumericFigureMode | null;
  numericFraction: NotepadNumericFractionMode | null;
  slashedZero: boolean | null;
}

export type NotepadFontDialogField = keyof NotepadFontDialogDraft;

export const emptyFontDialogDraft: NotepadFontDialogDraft = {
  fontFamily: null,
  fontSizePt: "",
  color: null,
  language: null,
  bold: false,
  italic: false,
  underlineStyle: null,
  underlineColor: null,
  strikeStyle: null,
  strikeColor: null,
  baselinePosition: null,
  characterCase: null,
  emphasisStyle: null,
  emphasisPosition: null,
  letterSpacingPt: null,
  horizontalScalePercent: null,
  fontKerning: null,
  fontLigatures: null,
  numericSpacing: null,
  numericFigure: null,
  numericFraction: null,
  slashedZero: false
};

export interface NotepadParagraphDecorationDialogDraft {
  paragraphBackgroundColor: string | null;
  paragraphBorderStyle: NotepadParagraphBorderStyle | null;
  paragraphBorderColor: string | null;
  paragraphBorderWidthPt: number | null;
  paragraphPaddingPt: number | null;
}

export interface NotepadParagraphBorderQuickStyle {
  paragraphBorderStyle: Exclude<NotepadParagraphBorderStyle, "none">;
  paragraphBorderColor: string;
  paragraphBorderWidthPt: number;
  paragraphPaddingPt: number;
}

export type NotepadParagraphDecorationDialogField = keyof NotepadParagraphDecorationDialogDraft;

export const emptyParagraphDecorationDialogDraft: NotepadParagraphDecorationDialogDraft = {
  paragraphBackgroundColor: null,
  paragraphBorderStyle: null,
  paragraphBorderColor: null,
  paragraphBorderWidthPt: null,
  paragraphPaddingPt: null
};

export interface NotepadParagraphDialogDraft {
  alignment: NotepadParagraphAlignment | "";
  leftIndentMm: string;
  rightIndentMm: string;
  specialIndent: NotepadSpecialIndent | "";
  specialIndentMm: string;
  spaceBeforePt: string;
  spaceAfterPt: string;
  lineSpacingMode: "multiple" | "exact" | "";
  lineSpacingValue: string;
  compactSpacing: boolean | null;
  tabIntervalMm: string;
  tabStops: readonly NotepadTabStop[];
  keepLinesTogether: boolean | null;
  keepWithNext: boolean | null;
  widowOrphanControl: boolean | null;
  pageBreakBefore: boolean | null;
}

export type NotepadParagraphDialogField = keyof NotepadParagraphDialogDraft;

export const emptyParagraphDialogDraft: NotepadParagraphDialogDraft = {
  alignment: "left",
  leftIndentMm: "",
  rightIndentMm: "",
  specialIndent: "none",
  specialIndentMm: "",
  spaceBeforePt: "",
  spaceAfterPt: "",
  lineSpacingMode: "multiple",
  lineSpacingValue: "1.15",
  compactSpacing: false,
  tabIntervalMm: "",
  tabStops: [],
  keepLinesTogether: false,
  keepWithNext: false,
  widowOrphanControl: true,
  pageBreakBefore: false
};

export interface NotepadTabStopDialogDraft {
  positionMm: string;
  defaultIntervalMm: string;
  alignment: NotepadTabStopAlignment;
  leader: NotepadTabStopLeader;
  tabStops: readonly NotepadTabStop[];
  selectedPositionMm: number | null;
}

export const emptyTabStopDialogDraft: NotepadTabStopDialogDraft = {
  positionMm: "",
  defaultIntervalMm: "12.5",
  alignment: "left",
  leader: "none",
  tabStops: [],
  selectedPositionMm: null
};

export function metricDraft(value: number | null): string {
  return value === null ? "" : String(value);
}

export function parseGovernedMetric(
  draft: string,
  min: number,
  max: number,
  step: number,
  allowEmpty: boolean
): { valid: boolean; value: number | null } {
  const normalized = draft.trim();
  if (!normalized) return { valid: allowEmpty, value: null };
  const value = Number(normalized);
  const stepPosition = (value - min) / step;
  const aligned = Math.abs(stepPosition - Math.round(stepPosition)) < 1e-8;
  return Number.isFinite(value) && value >= min && value <= max && aligned
    ? { valid: true, value }
    : { valid: false, value: null };
}

export const EMPTY_TEXT_STATISTICS: NotepadTextStatistics = {
  charactersWithSpaces: 0,
  charactersWithoutSpaces: 0,
  cjkCharacters: 0,
  latinWords: 0,
  numericTokens: 0,
  words: 0,
  paragraphs: 0,
  lines: 0,
  readingTimeMinutes: 0
};

export function pageNumberForDocumentPosition(
  document: Parameters<typeof notepadDocumentOutline>[0],
  pagination: NotepadPaginationPlan,
  position: number
): number {
  let offset = 0;
  for (let index = 0; index < document.childCount; index += 1) {
    const node = document.child(index);
    const end = offset + node.nodeSize;
    if (position <= end) {
      return pageIndexForPosition(pagination, index, Math.max(0, position - offset - 1)) + 1;
    }
    offset = end;
  }
  return Math.max(1, pagination.pages.length);
}

export function notepadPageRegionDisplayText(
  document: NotepadDocumentNode,
  pageNumber: string,
  pageCount: number
): string {
  return notepadDocumentPlainText(document)
    .replaceAll("{NUMPAGES}", String(pageCount))
    .replaceAll("{PAGE}", String(pageNumber));
}

export function notepadLogicalPageNumbers(
  pages: readonly NotepadPaginationPage[],
  content: NotepadDocument["content"]
): string[] {
  const directNumbering = new Map(content.sectionOverrides.flatMap((override) =>
    override.pageSetup?.pageNumbering ? [[override.sectionId, override.pageSetup.pageNumbering] as const] : []
  ));
  let value = resolveNotepadPageNumbering(content.pageSetup).startAt;
  let previousSectionId: string | null = null;
  return pages.map((page) => {
    const numbering = resolveNotepadPageNumbering(page.pageSetup);
    if (previousSectionId !== null && page.sectionId !== previousSectionId) {
      const direct = directNumbering.get(page.sectionId);
      if (direct?.restart) value = direct.startAt;
    }
    previousSectionId = page.sectionId;
    const label = formatNotepadPageNumber(value, numbering.format);
    value += 1;
    return label;
  });
}

export const paragraphStyleOptions: ReadonlyArray<{
  style: NotepadParagraphStyle;
  label: MessageKey;
}> = [
  { style: "normal", label: "notepad.ribbon.style.normal" },
  { style: "bodyText", label: "notepad.ribbon.style.bodyText" },
  { style: "bodyFirstLine", label: "notepad.ribbon.style.bodyFirstLine" },
  { style: "title", label: "notepad.ribbon.style.title" },
  { style: "subtitle", label: "notepad.ribbon.style.subtitle" },
  { style: "heading1", label: "notepad.ribbon.style.heading1" },
  { style: "heading2", label: "notepad.ribbon.style.heading2" },
  { style: "heading3", label: "notepad.ribbon.style.heading3" },
  { style: "quote", label: "notepad.ribbon.style.quote" },
  { style: "caption", label: "notepad.ribbon.style.caption" }
];

export const paragraphStyleQuickOptions = paragraphStyleOptions.slice(0, 6);

export const paragraphStyleMoreOptions = paragraphStyleOptions.slice(6);

export const bulletListStyleOptions: ReadonlyArray<{
  style: NotepadBulletListStyle;
  label: MessageKey;
}> = [
  { style: "disc", label: "notepad.ribbon.list.bullet.disc" },
  { style: "circle", label: "notepad.ribbon.list.bullet.circle" },
  { style: "square", label: "notepad.ribbon.list.bullet.square" },
  { style: "dash", label: "notepad.ribbon.list.bullet.dash" }
];

export const numberingStyleOptions: ReadonlyArray<{
  style: NotepadNumberingStyle;
  label: MessageKey;
}> = [
  { style: "decimal", label: "notepad.ribbon.list.numbering.decimal" },
  { style: "lowerAlpha", label: "notepad.ribbon.list.numbering.lowerAlpha" },
  { style: "upperAlpha", label: "notepad.ribbon.list.numbering.upperAlpha" },
  { style: "lowerRoman", label: "notepad.ribbon.list.numbering.lowerRoman" },
  { style: "upperRoman", label: "notepad.ribbon.list.numbering.upperRoman" },
  { style: "cjkIdeographic", label: "notepad.ribbon.list.numbering.cjkIdeographic" }
];

export function sectionOverrideStates(
  overrides: readonly NotepadSectionOverride[]
): NotepadYjsSectionOverrideState[] {
  return overrides.map((override) => ({
    sectionId: override.sectionId,
    ...(override.pageSetup ? { pageSetup: override.pageSetup } : {}),
    ...(override.pageRegionOptions ? { pageRegionOptions: override.pageRegionOptions } : {}),
    header: Boolean(override.header),
    firstPageHeader: Boolean(override.firstPageHeader),
    evenPageHeader: Boolean(override.evenPageHeader),
    footer: Boolean(override.footer),
    firstPageFooter: Boolean(override.firstPageFooter),
    evenPageFooter: Boolean(override.evenPageFooter)
  }));
}

export function resolveSectionPageRegionOptionsFromStates(
  base: NotepadPageRegionOptions,
  document: NotepadDocumentNode,
  overrides: readonly NotepadYjsSectionOverrideState[],
  sectionId: string
): NotepadPageRegionOptions {
  let sectionIds: string[];
  try {
    sectionIds = notepadSectionIds(document);
  } catch {
    return base;
  }
  const targetIndex = sectionIds.indexOf(sectionId);
  if (targetIndex < 0) return base;
  const byId = new Map(overrides.map((override) => [override.sectionId, override]));
  let resolved = base;
  for (let index = 1; index <= targetIndex; index += 1) {
    resolved = byId.get(sectionIds[index]!)?.pageRegionOptions ?? resolved;
  }
  return resolved;
}

export function resolveSectionPageSetupFromStates(
  base: NotepadPageSetup,
  document: NotepadDocumentNode,
  overrides: readonly NotepadYjsSectionOverrideState[],
  sectionId: string
): NotepadPageSetup {
  let sectionIds: string[];
  try {
    sectionIds = notepadSectionIds(document);
  } catch {
    return base;
  }
  const targetIndex = sectionIds.indexOf(sectionId);
  if (targetIndex < 0) return base;
  const byId = new Map(overrides.map((override) => [override.sectionId, override]));
  let resolved = base;
  for (let index = 1; index <= targetIndex; index += 1) {
    resolved = byId.get(sectionIds[index]!)?.pageSetup ?? resolved;
  }
  return resolved;
}

export function resolveSectionRegionSource(
  document: NotepadDocumentNode,
  overrides: readonly NotepadYjsSectionOverrideState[],
  sectionId: string,
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant
): string {
  let sectionIds: string[];
  try {
    sectionIds = notepadSectionIds(document);
  } catch {
    return NOTEPAD_ROOT_SECTION_ID;
  }
  const targetIndex = sectionIds.indexOf(sectionId);
  if (targetIndex < 0) return NOTEPAD_ROOT_SECTION_ID;
  const byId = new Map(overrides.map((override) => [override.sectionId, override]));
  const property = notepadPageRegionProperty(region, variant);
  let source = NOTEPAD_ROOT_SECTION_ID;
  for (let index = 1; index <= targetIndex; index += 1) {
    if (byId.get(sectionIds[index]!)?.[property]) source = sectionIds[index]!;
  }
  return source;
}

export function sectionRegionDocument(
  content: NotepadDocument["content"],
  sectionId: string,
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant
): NotepadDocumentNode {
  try {
    return resolveNotepadSectionRegion(content, sectionId, region, variant).document;
  } catch {
    return content[notepadPageRegionProperty(region, variant)];
  }
}

export function updateSectionOverride(
  overrides: readonly NotepadSectionOverride[],
  sectionId: string,
  patch: Partial<Omit<NotepadSectionOverride, "sectionId">>
): NotepadSectionOverride[] {
  const existing = overrides.find((override) => override.sectionId === sectionId);
  const next: NotepadSectionOverride = { ...(existing ?? { sectionId }), ...patch, sectionId };
  return existing
    ? overrides.map((override) => override.sectionId === sectionId ? next : override)
    : [...overrides, next];
}

export function removeSectionOverrideProperty(
  overrides: readonly NotepadSectionOverride[],
  sectionId: string,
  property: keyof Omit<NotepadSectionOverride, "sectionId">
): NotepadSectionOverride[] {
  return overrides.flatMap((override) => {
    if (override.sectionId !== sectionId) return [override];
    const next = { ...override };
    delete next[property];
    return Object.keys(next).some((key) => key !== "sectionId") ? [next] : [];
  });
}

export function pageRegionVariantForPaginationPage(
  pages: readonly NotepadPaginationPage[],
  page: NotepadPaginationPage,
  options: NotepadPageRegionOptions
): NotepadPageRegionVariant {
  const sectionPageIndex = pages
    .slice(0, page.index)
    .filter((candidate) => candidate.sectionId === page.sectionId).length;
  return selectNotepadPageRegionVariant(options, page.index, sectionPageIndex);
}

export function createSectionId(): string {
  return `section-${globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}

export function createNoteId(): string {
  return `note-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}

export function captionIndexTitleKey(kind: NotepadCaptionKind): MessageKey {
  if (kind === "table") return "notepad.caption.tableIndexTitle";
  if (kind === "equation") return "notepad.caption.equationIndexTitle";
  return "notepad.caption.figureIndexTitle";
}

export function createCitationSourceId(existing: readonly NotepadCitationSource[]): string {
  const used = new Set(existing.map((source) => source.sourceId));
  let id = `source-${Date.now().toString(36)}`;
  let suffix = 2;
  while (used.has(id)) {
    id = `source-${Date.now().toString(36)}-${String(suffix)}`;
    suffix += 1;
  }
  return id;
}

export function createCommentId(prefix: "comment" | "reply" | "change", existing: readonly string[]): string {
  const used = new Set(existing);
  const base = `${prefix}-${Date.now().toString(36)}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${String(suffix)}`;
    suffix += 1;
  }
  return candidate;
}

export function pageSetupStyle(pageSetup: NotepadPageSetup, pageIndex = 0): CSSProperties {
  const decoration = resolveNotepadPageDecoration(pageSetup);
  const horizontalMargins = resolveNotepadEffectiveHorizontalMargins(pageSetup, pageIndex);
  return {
    "--notepad-margin-top": `${pageSetup.marginTopMm}mm`,
    "--notepad-margin-right": `${horizontalMargins.rightMm}mm`,
    "--notepad-margin-bottom": `${pageSetup.marginBottomMm}mm`,
    "--notepad-margin-left": `${horizontalMargins.leftMm}mm`,
    "--notepad-header-distance": `${pageSetup.headerDistanceMm ?? 12.7}mm`,
    "--notepad-footer-distance": `${pageSetup.footerDistanceMm ?? 12.7}mm`,
    backgroundColor: decoration.backgroundColor,
    outline: decoration.borderStyle
      ? `${decoration.borderWidthPt ?? 1}pt ${decoration.borderStyle} ${decoration.borderColor ?? "#5f6b7c"}`
      : "none",
    outlineOffset: decoration.borderStyle ? `-${decoration.borderOffsetMm ?? 10}mm` : undefined
  } as CSSProperties;
}

export function pageFrameStyle(page: NotepadPaginationPage): CSSProperties {
  return {
    ...pageSetupStyle(page.pageSetup, page.index),
    height: `${page.heightPx}px`,
    left: `${page.leftPx}px`,
    minHeight: `${page.heightPx}px`,
    position: "absolute",
    top: `${page.topPx}px`,
    width: `${page.widthPx}px`
  };
}

export function pageRegionLayerStyle(page: NotepadPaginationPage): CSSProperties {
  return {
    ...pageFrameStyle(page),
    backgroundColor: "transparent",
    outline: "none",
    outlineOffset: undefined
  };
}

export function watermarkStyle(watermark: NotepadWatermark): CSSProperties {
  return {
    color: watermark.color,
    fontSize: `${watermark.fontSizePt}pt`,
    opacity: watermark.opacity
  };
}

export function pageMarginPreset(pageSetup: NotepadPageSetup): "normal" | "narrow" | "wide" | "custom" {
  if (pageSetup.mirrorMargins || (pageSetup.gutterMm ?? 0) > 0) return "custom";
  const margins = [
    pageSetup.marginTopMm,
    pageSetup.marginRightMm,
    pageSetup.marginBottomMm,
    pageSetup.marginLeftMm
  ];
  if (margins.every((value) => Math.abs(value - 20) < 0.1)) return "normal";
  if (margins.every((value) => Math.abs(value - 12.7) < 0.1)) return "narrow";
  if (margins.every((value) => Math.abs(value - 25.4) < 0.1)) return "wide";
  return "custom";
}

export function collaborationIntent(collaboration: ReturnType<typeof useNotepadYjsSession>) {
  if (collaboration.mode === "error"
    || (collaboration.mode === "collaborative" && collaboration.snapshot.status === "error")) {
    return "danger" as const;
  }
  if (collaboration.mode === "loading"
    || (collaboration.mode === "collaborative"
      && (collaboration.snapshot.status === "connecting" || collaboration.snapshot.status === "disconnected"))) {
    return "warning" as const;
  }
  return "success" as const;
}

export function collaborationLabel(
  collaboration: ReturnType<typeof useNotepadYjsSession>,
  i18n: ReturnType<typeof useI18n>
): string {
  if (collaboration.mode === "local") return i18n.t("notepad.saved");
  if (collaboration.mode === "loading") return i18n.t("notepad.collaboration.health.syncing");
  if (collaboration.mode === "error") return i18n.t("notepad.collaboration.connection.attention");
  if (collaboration.descriptor.access === "read") return i18n.t("notepad.collaboration.readOnly");
  if (collaboration.snapshot.status === "error" || collaboration.snapshot.status === "disconnected") {
    return i18n.t("notepad.collaboration.connection.attention");
  }
  if (collaboration.snapshot.status === "connecting") {
    return i18n.t("notepad.collaboration.health.syncing");
  }
  if (collaboration.snapshot.unsyncedChanges > 0) return i18n.t("notepad.collaboration.sync.action.waitForAck");
  return collaboration.snapshot.synced
    ? i18n.t("notepad.collaboration.sync.action.idle")
    : i18n.t("notepad.collaboration.health.syncing");
}
