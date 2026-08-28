import { Slice, type Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { isNotepadDocumentTree } from "#shared/notepad";

const NOTEPAD_CLIPBOARD_SEMANTIC_MARKS = new Set([
  "commentAnchor", "trackedInsertion", "trackedDeletion"
]);

const NOTEPAD_CLIPBOARD_PRIVILEGED_NODES = new Set([
  "tableOfContents", "captionIndex", "bibliography", "bookmark", "crossReference",
  "noteReference", "citation", "sectionBreak"
]);

const NOTEPAD_EXTERNAL_CLIPBOARD_NODES = new Set([
  "text", "paragraph", "heading", "blockquote", "codeBlock", "hardBreak",
  "bulletList", "orderedList", "listItem",
  "table", "tableRow", "tableHeader", "tableCell"
]);

const NOTEPAD_EXTERNAL_CLIPBOARD_MARKS = new Set([
  "bold", "italic", "underline", "strike", "textStyle", "highlight", "code", "link"
]);

const NOTEPAD_EXTERNAL_CLIPBOARD_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  paragraph: ["textAlign", "paragraphDirection"],
  heading: ["level", "textAlign", "paragraphDirection"],
  orderedList: ["start"],
  tableCell: ["colspan", "rowspan"],
  tableHeader: ["colspan", "rowspan"],
  link: ["href", "target", "rel", "title"],
  highlight: ["color"],
  underline: ["underlineStyle", "underlineColor"],
  strike: ["strikeStyle", "strikeColor"],
  textStyle: [
    "fontFamily", "fontSizePt", "color", "letterSpacingPt", "horizontalScalePercent",
    "baselinePosition", "characterCase", "language", "emphasisStyle", "emphasisPosition",
    "fontKerning", "fontLigatures", "numericSpacing", "numericFigure", "numericFraction", "slashedZero"
  ]
};

const issuedClipboardSnapshots = new WeakSet<object>();

export interface NotepadClipboardSnapshot {
  readonly slice: unknown;
  readonly plainText: string;
  readonly richPasteAllowed: boolean;
}

export function captureNotepadClipboardSnapshot(
  state: EditorState
): NotepadClipboardSnapshot | null {
  if (state.selection.empty) return null;
  const slice = state.selection.content();
  let richPasteAllowed = true;
  slice.content.descendants((node) => {
    if (NOTEPAD_CLIPBOARD_PRIVILEGED_NODES.has(node.type.name)
      || node.marks.some((mark) => mark.type.name === "trackedInsertion" || mark.type.name === "trackedDeletion")) {
      richPasteAllowed = false;
    }
  });
  const snapshot: NotepadClipboardSnapshot = Object.freeze({
    slice: sanitizeSliceJson(slice.toJSON()),
    plainText: clipboardPlainText(slice.content),
    richPasteAllowed
  });
  issuedClipboardSnapshots.add(snapshot);
  return snapshot;
}

/**
 * Admits a browser-parsed external rich-text slice only after the runtime has
 * proved that it contains the bounded authoring vocabulary, agrees with the
 * system clipboard's plain-text projection and still produces a current
 * Notepad document. Browser HTML is never accepted as a document contract.
 */
export function captureNotepadExternalClipboardSnapshot(
  state: EditorState,
  slice: Slice,
  plainText: string
): NotepadClipboardSnapshot | null {
  if (!slice.content.size || !externalClipboardSliceIsGoverned(slice)) return null;
  const projectedText = clipboardPlainText(slice.content);
  if (normalizeClipboardText(projectedText) !== normalizeClipboardText(plainText)) return null;
  try {
    const sanitizedSliceJson = sanitizeExternalSliceJson(slice.toJSON());
    const sanitizedSlice = Slice.fromJSON(state.schema, sanitizedSliceJson);
    const candidate = state.tr.replaceSelection(sanitizedSlice);
    if (!isNotepadDocumentTree(withExternalClipboardValidationIds(candidate.doc.toJSON()))) return null;
    const snapshot: NotepadClipboardSnapshot = Object.freeze({
      slice: sanitizedSliceJson,
      plainText,
      richPasteAllowed: true
    });
    issuedClipboardSnapshots.add(snapshot);
    return snapshot;
  } catch {
    return null;
  }
}

export function applyNotepadClipboardSnapshotTransaction(
  state: EditorState,
  snapshot: NotepadClipboardSnapshot
): Transaction | null {
  if (!issuedClipboardSnapshots.has(snapshot) || !snapshot.richPasteAllowed) return null;
  try {
    const slice = Slice.fromJSON(state.schema, snapshot.slice);
    return state.tr
      .replaceSelection(slice)
      .setMeta("notepadClipboardPaste", true)
      .scrollIntoView();
  } catch {
    return null;
  }
}

function sanitizeSliceJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeSliceJson);
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (key === "marks" && Array.isArray(entry)) {
      sanitized[key] = entry
        .filter((mark) => !isSemanticClipboardMark(mark))
        .map(sanitizeSliceJson);
      continue;
    }
    if (key === "attrs" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      const attributes = { ...(entry as Record<string, unknown>) };
      if ("nodeId" in attributes) attributes.nodeId = null;
      if ("sectionId" in attributes) attributes.sectionId = null;
      sanitized[key] = sanitizeSliceJson(attributes);
      continue;
    }
    sanitized[key] = sanitizeSliceJson(entry);
  }
  return sanitized;
}

function sanitizeExternalSliceJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeExternalSliceJson);
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const type = typeof source.type === "string" ? source.type : null;
  const sanitized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (key === "marks" && Array.isArray(entry)) {
      sanitized[key] = entry
        .filter((mark) => Boolean(mark && typeof mark === "object" && !Array.isArray(mark)
          && NOTEPAD_EXTERNAL_CLIPBOARD_MARKS.has(String((mark as Record<string, unknown>).type))))
        .map(sanitizeExternalSliceJson);
      continue;
    }
    if (key === "attrs" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      const allowed = type ? NOTEPAD_EXTERNAL_CLIPBOARD_ATTRIBUTES[type] ?? [] : [];
      const attributes = entry as Record<string, unknown>;
      const projected = Object.fromEntries(allowed
        .filter((name) => attributes[name] !== undefined)
        .map((name) => [name, sanitizeExternalSliceJson(attributes[name])]));
      if (Object.keys(projected).length) sanitized[key] = projected;
      continue;
    }
    sanitized[key] = sanitizeExternalSliceJson(entry);
  }
  return sanitized;
}

function isSemanticClipboardMark(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && NOTEPAD_CLIPBOARD_SEMANTIC_MARKS.has(String((value as Record<string, unknown>).type)));
}

function externalClipboardSliceIsGoverned(slice: Slice): boolean {
  let governed = true;
  slice.content.descendants((node) => {
    if (!NOTEPAD_EXTERNAL_CLIPBOARD_NODES.has(node.type.name)
      || node.marks.some((mark) => !NOTEPAD_EXTERNAL_CLIPBOARD_MARKS.has(mark.type.name))) {
      governed = false;
      return false;
    }
    return governed;
  });
  return governed;
}

function normalizeClipboardText(value: string): string {
  return value
    .replace(/\r\n?/gu, "\n")
    .replace(/\u00a0/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function withExternalClipboardValidationIds(value: unknown, sequence = { value: 0 }): unknown {
  if (Array.isArray(value)) return value.map((entry) => withExternalClipboardValidationIds(entry, sequence));
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const projected: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (key === "attrs" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      const attributes = { ...(entry as Record<string, unknown>) };
      if ("nodeId" in attributes && attributes.nodeId == null) {
        sequence.value += 1;
        attributes.nodeId = `external-clipboard-validation-${sequence.value}`;
      }
      projected[key] = withExternalClipboardValidationIds(attributes, sequence);
      continue;
    }
    projected[key] = withExternalClipboardValidationIds(entry, sequence);
  }
  return projected;
}

function clipboardPlainText(fragment: Fragment): string {
  let output = "";
  fragment.forEach((node, _offset, index) => {
    const text = clipboardNodePlainText(node);
    if (!text) return;
    if (node.isBlock && index > 0 && output && !output.endsWith("\n")) output += "\n";
    output += text;
    if (node.isBlock && index < fragment.childCount - 1 && !output.endsWith("\n")) output += "\n";
  });
  return output.replace(/\n{3,}/gu, "\n\n");
}

function clipboardNodePlainText(node: ProseMirrorNode): string {
  if (node.isText) {
    return node.marks.some((mark) => mark.type.name === "trackedDeletion") ? "" : node.text ?? "";
  }
  if (node.type.name === "hardBreak") return "\n";
  if (node.childCount) return clipboardPlainText(node.content);
  if (node.type.name === "crossReference" || node.type.name === "citation") {
    return String(node.attrs.resolvedText ?? node.attrs.fallbackText ?? "");
  }
  if (node.type.name === "noteReference") return String(node.attrs.number ?? "");
  if (node.type.name === "foundryWidget") return String(node.attrs.title ?? "");
  return "";
}
