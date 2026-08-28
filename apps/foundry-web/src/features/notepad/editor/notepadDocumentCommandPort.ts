import type { NotepadDocumentNode } from "#shared/notepad";
import type { Editor } from "#notepad-runtime/editor";
import * as Y from "yjs";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  NOTEPAD_EDITOR_SCHEMA_VERSION
} from "#shared/notepad";

export interface NotepadDocumentRevision {
  editorSchemaVersion: number;
  collaborationProtocolVersion: number;
  yjsStateVector: string;
  capturedAt: string;
}

export type NotepadDocumentMutation =
  | {
      mutationId: string;
      type: "replaceText";
      targetNodeId: string;
      fromOffset: number;
      toOffset: number;
      fromAffinity?: "before" | "after";
      toAffinity?: "before" | "after";
      text: string;
      expectedTextSha256: string;
    }
  | {
      mutationId: string;
      type: "insertBlocks";
      anchorNodeId: string;
      placement: "before" | "after";
      blocks: NotepadDocumentNode[];
    };

export interface NotepadDocumentMutationResult {
  appliedMutationIds: string[];
  rejectedMutationIds: string[];
  reasons: string[];
}

export interface NotepadDocumentCommandPort {
  currentRevision(): NotepadDocumentRevision;
  apply(
    baseRevision: NotepadDocumentRevision,
    mutations: readonly NotepadDocumentMutation[],
    options?: { signal?: AbortSignal }
  ): Promise<NotepadDocumentMutationResult>;
}

const AI_REPLACEMENT_INHERITED_MARKS = new Set([
  "bold",
  "italic",
  "underline",
  "strike",
  "textStyle",
  "highlight",
  "link"
]);

const AI_INSERTION_INHERITED_MARKS = new Set([
  "bold",
  "italic",
  "underline",
  "strike",
  "textStyle",
  "highlight"
]);

export function createNotepadDocumentCommandPort(editor: Editor, ydoc?: Y.Doc): NotepadDocumentCommandPort {
  let localDocumentFingerprint = fingerprintLocalDocument(editor.state.doc);
  let localDocumentRevision = 0;
  const readCurrentRevision = (): NotepadDocumentRevision => {
    if (!ydoc) {
      const nextFingerprint = fingerprintLocalDocument(editor.state.doc);
      if (nextFingerprint !== localDocumentFingerprint) {
        localDocumentFingerprint = nextFingerprint;
        localDocumentRevision += 1;
      }
    }
    return currentRevision(ydoc, localDocumentRevision);
  };
  return {
    currentRevision: readCurrentRevision,
    apply: async (baseRevision, mutations, options) => {
      if (options?.signal?.aborted) return rejected(mutations, "The operation was canceled before document commit.");
      const revision = readCurrentRevision();
      if (!sameRevisionContract(baseRevision, revision) || baseRevision.yjsStateVector !== revision.yjsStateVector) {
        return rejected(mutations, "The collaborative document changed after this proposal was generated.");
      }
      if (!editor.isEditable) return rejected(mutations, "The current document is read-only.");

      let transaction = editor.state.tr;
      const appliedMutationIds: string[] = [];
      const rejectedMutationIds: string[] = [];
      const reasons: string[] = [];
      for (const mutation of mutations) {
        const outcome = mutation.type === "replaceText"
          ? await applyReplaceText(transaction, mutation)
          : applyInsertBlocks(transaction, editor, mutation);
        transaction = outcome.transaction;
        if (outcome.applied) appliedMutationIds.push(mutation.mutationId);
        else {
          rejectedMutationIds.push(mutation.mutationId);
          reasons.push(`${mutation.mutationId}: ${outcome.reason}`);
        }
      }
      if (options?.signal?.aborted) return rejected(mutations, "The operation was canceled before document commit.");
      if (appliedMutationIds.length) editor.view.dispatch(transaction);
      return { appliedMutationIds, rejectedMutationIds, reasons };
    }
  };
}

function fingerprintLocalDocument(doc: Editor["state"]["doc"]): string {
  const json = doc.toJSON();
  const content = [...(json.content ?? [])];
  while (content.length && isSchemaGeneratedTrailingEmptyParagraph(content.at(-1))) content.pop();
  const value = JSON.stringify({ ...json, content });
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

function isSchemaGeneratedTrailingEmptyParagraph(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const candidate = node as { type?: unknown; content?: unknown };
  return candidate.type === "paragraph"
    && (!Array.isArray(candidate.content) || candidate.content.length === 0);
}

async function applyReplaceText(
  transaction: Editor["state"]["tr"],
  mutation: Extract<NotepadDocumentMutation, { type: "replaceText" }>
) {
  const target = findNodeById(transaction.doc, mutation.targetNodeId);
  if (!target) return failed(transaction, "The target node no longer exists.");
  if (mutation.fromOffset > mutation.toOffset || mutation.toOffset > target.node.textContent.length) {
    return failed(transaction, "The proposed text range is outside the target node.");
  }
  const expectedText = target.node.textContent.slice(mutation.fromOffset, mutation.toOffset);
  if (await sha256(expectedText) !== mutation.expectedTextSha256) {
    return failed(transaction, "The target text fingerprint no longer matches.");
  }
  const endInsertionPosition = mutation.fromOffset === mutation.toOffset
    && mutation.fromOffset === target.node.textContent.length
    && target.node.isTextblock
    ? target.position + target.node.nodeSize - 1
    : null;
  const from = endInsertionPosition ?? textOffsetPosition(
    target.node,
    target.position,
    mutation.fromOffset,
    mutation.fromAffinity
  );
  const to = endInsertionPosition ?? textOffsetPosition(
    target.node,
    target.position,
    mutation.toOffset,
    mutation.toAffinity
  );
  if (from === null || to === null) return failed(transaction, "The target text range cannot be mapped safely.");
  if (from === to) {
    const marks = transaction.doc.resolve(from).marks()
      .filter((mark) => AI_INSERTION_INHERITED_MARKS.has(mark.type.name));
    const insertion = transaction.doc.type.schema.text(mutation.text, marks);
    return { applied: true as const, transaction: transaction.replaceWith(from, to, insertion) };
  }
  if (!mutation.text) {
    return { applied: true as const, transaction: transaction.deleteRange(from, to) };
  }
  const marks = commonAiReplacementMarks(target.node, mutation.fromOffset, mutation.toOffset);
  const replacement = transaction.doc.type.schema.text(mutation.text, marks);
  return { applied: true as const, transaction: transaction.replaceWith(from, to, replacement) };
}

function commonAiReplacementMarks(
  node: Editor["state"]["doc"],
  fromOffset: number,
  toOffset: number
): readonly Editor["state"]["doc"]["marks"][number][] {
  let common: Editor["state"]["doc"]["marks"][number][] | null = null;
  let consumed = 0;
  node.forEach((child) => {
    if (!child.isText) return;
    const length = child.text?.length ?? 0;
    const childFrom = consumed;
    const childTo = consumed + length;
    consumed = childTo;
    if (toOffset <= childFrom || fromOffset >= childTo) return;
    const eligible = child.marks.filter((mark) => AI_REPLACEMENT_INHERITED_MARKS.has(mark.type.name));
    common = common === null
      ? [...eligible]
      : common.filter((mark) => eligible.some((candidate) => candidate.eq(mark)));
  });
  return common ?? [];
}

function applyInsertBlocks(
  transaction: Editor["state"]["tr"],
  editor: Editor,
  mutation: Extract<NotepadDocumentMutation, { type: "insertBlocks" }>
) {
  const anchor = findNodeById(transaction.doc, mutation.anchorNodeId);
  if (!anchor) return failed(transaction, "The insertion anchor no longer exists.");
  const existingIds = documentNodeIds(transaction.doc);
  const proposedIds = jsonNodeIds(mutation.blocks);
  if (proposedIds.some((id) => existingIds.has(id))) {
    return failed(transaction, "An inserted block reuses an existing stable node id.");
  }
  try {
    const content = mutation.blocks.map((block) => editor.schema.nodeFromJSON(block));
    const position = mutation.placement === "before"
      ? anchor.position
      : anchor.position + anchor.node.nodeSize;
    return { applied: true as const, transaction: transaction.insert(position, content) };
  } catch {
    return failed(transaction, "The proposed blocks do not satisfy the current editor schema.");
  }
}

function currentRevision(ydoc?: Y.Doc, localDocumentRevision = 0): NotepadDocumentRevision {
  return {
    editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
    collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    yjsStateVector: ydoc
      ? bytesToBase64Url(Y.encodeStateVector(ydoc))
      : localDocumentRevision ? `local-document:${localDocumentRevision}` : "local-document",
    capturedAt: new Date().toISOString()
  };
}

function sameRevisionContract(left: NotepadDocumentRevision, right: NotepadDocumentRevision): boolean {
  return left.editorSchemaVersion === right.editorSchemaVersion
    && left.collaborationProtocolVersion === right.collaborationProtocolVersion;
}

function findNodeById(
  doc: Editor["state"]["doc"],
  nodeId: string
): { node: Editor["state"]["doc"]; position: number } | null {
  let match: { node: Editor["state"]["doc"]; position: number } | null = null;
  doc.descendants((node, position) => {
    if (node.attrs.nodeId === nodeId) {
      match = { node: node as typeof doc, position };
      return false;
    }
    return !match;
  });
  // ProseMirror performs the assignment inside its synchronous traversal
  // callback; keep the public return type explicit so TypeScript does not
  // narrow this closure-owned accumulator to its initial null value.
  return match as { node: Editor["state"]["doc"]; position: number } | null;
}

function textOffsetPosition(
  node: Editor["state"]["doc"],
  nodePosition: number,
  offset: number,
  affinity: "before" | "after" = "before"
): number | null {
  if (offset < 0 || offset > node.textContent.length) return null;
  const candidates: number[] = [];
  let consumed = 0;
  node.forEach((child, childOffset) => {
    const childStart = nodePosition + 1 + childOffset;
    const childTextLength = child.textContent.length;
    if (offset === consumed) candidates.push(childStart);
    if (child.isText && offset >= consumed && offset <= consumed + childTextLength) {
      candidates.push(childStart + offset - consumed);
    } else if (child.content.size > 0 && offset >= consumed && offset <= consumed + childTextLength) {
      const nested = textOffsetPosition(child as typeof node, childStart, offset - consumed, affinity);
      if (nested !== null) candidates.push(nested);
    }
    consumed += childTextLength;
    if (offset === consumed) candidates.push(childStart + child.nodeSize);
  });
  if (!candidates.length && offset === 0) candidates.push(nodePosition + 1);
  if (!candidates.length && offset === consumed) candidates.push(nodePosition + node.nodeSize - 1);
  if (!candidates.length) return null;
  return affinity === "after" ? Math.max(...candidates) : Math.min(...candidates);
}

function documentNodeIds(doc: Editor["state"]["doc"]): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (typeof node.attrs.nodeId === "string" && node.attrs.nodeId) ids.add(node.attrs.nodeId);
  });
  return ids;
}

function jsonNodeIds(nodes: readonly NotepadDocumentNode[]): string[] {
  const ids: string[] = [];
  const visit = (node: NotepadDocumentNode) => {
    if (typeof node.attrs?.nodeId === "string") ids.push(node.attrs.nodeId);
    node.content?.forEach(visit);
  };
  nodes.forEach(visit);
  return ids;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function failed<T>(transaction: T, reason: string) {
  return { applied: false as const, transaction, reason };
}

function rejected(mutations: readonly NotepadDocumentMutation[], reason: string): NotepadDocumentMutationResult {
  return {
    appliedMutationIds: [],
    rejectedMutationIds: mutations.map((mutation) => mutation.mutationId),
    reasons: [reason]
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/gu, "");
}
