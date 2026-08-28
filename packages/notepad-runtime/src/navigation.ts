import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type {
  NotepadCaptionKind,
  NotepadCitationSource,
  NotepadCitationStyle,
  NotepadCommentReply,
  NotepadCommentThread,
  NotepadTrackedChangeRecord,
  NotepadHeadingNumberingConfig,
  NotepadCrossReferenceDisplayMode,
  NotepadCrossReferenceTargetStatus,
  NotepadNoteKind
} from "#shared/notepad";
import { notepadCaptionLabel } from "#shared/notepad";

export interface NotepadTextSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  limit?: number;
}

export interface NotepadTextMatch {
  from: number;
  to: number;
  text: string;
  preview: string;
}

export interface NotepadOutlineItem {
  position: number;
  level: 1 | 2 | 3;
  nodeId: string | null;
  title: string;
}

interface TextRun {
  from: number;
  text: string;
}

export interface NotepadReferenceTarget {
  nodeId: string;
  kind: "heading" | "caption" | "bookmark";
  title: string;
  position: number;
  pageNumber: number | null;
}

export interface NotepadCrossReferenceDiagnostic {
  nodeId: string;
  targetNodeId: string;
  status: NotepadCrossReferenceTargetStatus;
  position: number;
}

export interface NotepadNoteEntry {
  nodeId: string;
  noteId: string;
  noteKind: NotepadNoteKind;
  number: number;
  noteText: string;
  position: number;
}

export interface NotepadCaptionEntry {
  nodeId: string;
  captionKind: NotepadCaptionKind;
  number: number;
  title: string;
  position: number;
}

export interface NotepadCitationDiagnostic {
  nodeId: string;
  sourceId: string;
  status: "resolved" | "missing";
  position: number;
}

export interface NotepadCommentDiagnostic {
  threadId: string;
  status: "anchored" | "orphanedAnchor" | "detachedThread";
  from: number | null;
  to: number | null;
}

export interface NotepadTrackedChangeDiagnostic {
  changeId: string;
  status: "tracked" | "detachedRecord" | "orphanedMark";
  from: number | null;
  to: number | null;
}

export function notepadCommentThreads(document: ProseMirrorNode): NotepadCommentThread[] {
  return Array.isArray(document.attrs.commentThreads)
    ? document.attrs.commentThreads as NotepadCommentThread[]
    : [];
}

export function notepadSetCommentThreadsTransaction(
  state: EditorState,
  threads: readonly NotepadCommentThread[]
): Transaction | null {
  if (JSON.stringify(state.doc.attrs.commentThreads ?? []) === JSON.stringify(threads)) return null;
  return state.tr.setDocAttribute("commentThreads", [...threads]).setMeta("notepadCommentThreads", true);
}

export function notepadAddCommentTransaction(
  state: EditorState,
  thread: NotepadCommentThread
): Transaction | null {
  if (state.selection.empty || !state.schema.marks.commentAnchor) return null;
  const threads = notepadCommentThreads(state.doc);
  if (threads.some((candidate) => candidate.threadId === thread.threadId)) return null;
  return state.tr
    .addMark(state.selection.from, state.selection.to, state.schema.marks.commentAnchor.create({ threadId: thread.threadId }))
    .setDocAttribute("commentThreads", [...threads, thread])
    .setMeta("notepadCommentAdd", thread.threadId)
    .scrollIntoView();
}

export function notepadReplyCommentTransaction(
  state: EditorState,
  threadId: string,
  reply: NotepadCommentReply
): Transaction | null {
  const threads = notepadCommentThreads(state.doc);
  const index = threads.findIndex((thread) => thread.threadId === threadId);
  if (index < 0 || threads.some((thread) => thread.replies.some((item) => item.replyId === reply.replyId))) return null;
  const next = [...threads];
  next[index] = { ...next[index]!, replies: [...next[index]!.replies, reply] };
  return notepadSetCommentThreadsTransaction(state, next)?.setMeta("notepadCommentReply", threadId) ?? null;
}

export function notepadResolveCommentTransaction(
  state: EditorState,
  threadId: string,
  resolved: boolean,
  timestamp: string
): Transaction | null {
  const threads = notepadCommentThreads(state.doc);
  const index = threads.findIndex((thread) => thread.threadId === threadId);
  if (index < 0 || (threads[index]!.status === "resolved") === resolved) return null;
  const next = [...threads];
  next[index] = {
    ...next[index]!,
    status: resolved ? "resolved" : "open",
    resolvedAt: resolved ? timestamp : null
  };
  return notepadSetCommentThreadsTransaction(state, next)?.setMeta("notepadCommentResolve", threadId) ?? null;
}

export function notepadCommentDiagnostics(document: ProseMirrorNode): NotepadCommentDiagnostic[] {
  const threads = notepadCommentThreads(document);
  const ranges = new Map<string, { from: number; to: number }>();
  document.descendants((node, position) => {
    if (!node.isText) return true;
    for (const mark of node.marks) {
      if (mark.type.name !== "commentAnchor" || typeof mark.attrs.threadId !== "string") continue;
      const current = ranges.get(mark.attrs.threadId);
      const from = position;
      const to = position + node.nodeSize;
      ranges.set(mark.attrs.threadId, current
        ? { from: Math.min(current.from, from), to: Math.max(current.to, to) }
        : { from, to });
    }
    return false;
  });
  const known = new Set(threads.map((thread) => thread.threadId));
  const diagnostics: NotepadCommentDiagnostic[] = threads.map((thread) => {
    const range = ranges.get(thread.threadId);
    return range
      ? { threadId: thread.threadId, status: "anchored", ...range }
      : { threadId: thread.threadId, status: "detachedThread", from: null, to: null };
  });
  for (const [threadId, range] of ranges) {
    if (!known.has(threadId)) diagnostics.push({ threadId, status: "orphanedAnchor", ...range });
  }
  return diagnostics;
}

export function notepadTrackedChanges(document: ProseMirrorNode): NotepadTrackedChangeRecord[] {
  return Array.isArray(document.attrs.trackedChanges)
    ? document.attrs.trackedChanges as NotepadTrackedChangeRecord[]
    : [];
}

export function notepadTrackReplacementTransaction(
  state: EditorState,
  replacementText: string,
  record: NotepadTrackedChangeRecord
): Transaction | null {
  const { from, to } = state.selection;
  const originalText = state.doc.textBetween(from, to, "\n");
  if (originalText !== record.originalText || replacementText !== record.replacementText) return null;
  if (!originalText && !replacementText) return null;
  if (record.kind === "replacement" && (!originalText || !replacementText)) return null;
  if (record.kind === "insertion" && (originalText || !replacementText)) return null;
  if (record.kind === "deletion" && (!originalText || replacementText)) return null;
  const records = notepadTrackedChanges(state.doc);
  if (records.some((change) => change.changeId === record.changeId)) return null;
  const insertion = state.schema.marks.trackedInsertion;
  const deletion = state.schema.marks.trackedDeletion;
  if (!insertion || !deletion) return null;
  const transaction = state.tr;
  if (originalText) transaction.addMark(from, to, deletion.create({ changeId: record.changeId }));
  if (replacementText) {
    transaction.insertText(replacementText, to);
    transaction.addMark(to, to + replacementText.length, insertion.create({ changeId: record.changeId }));
  }
  return transaction
    .setDocAttribute("trackedChanges", [...records, record])
    .setMeta("notepadTrackedChange", record.changeId)
    .scrollIntoView();
}

export function notepadDecideTrackedChangeTransaction(
  state: EditorState,
  changeId: string,
  decision: "accepted" | "rejected",
  decidedAt: string
): Transaction | null {
  const records = notepadTrackedChanges(state.doc);
  const index = records.findIndex((record) => record.changeId === changeId && record.status === "pending");
  if (index < 0) return null;
  const ranges = trackedChangeRanges(state.doc, changeId).sort((left, right) => right.from - left.from);
  if (!ranges.length) return null;
  const transaction = state.tr;
  for (const range of ranges) {
    const remove = (decision === "accepted" && range.kind === "deletion")
      || (decision === "rejected" && range.kind === "insertion");
    if (remove) transaction.delete(range.from, range.to);
    else transaction.removeMark(range.from, range.to, state.schema.marks[range.kind === "insertion" ? "trackedInsertion" : "trackedDeletion"]);
  }
  const next = [...records];
  next[index] = { ...next[index]!, status: decision, decidedAt };
  return transaction
    .setDocAttribute("trackedChanges", next)
    .setMeta("notepadTrackedChangeDecision", { changeId, decision })
    .scrollIntoView();
}

export function notepadTrackedChangeDiagnostics(document: ProseMirrorNode): NotepadTrackedChangeDiagnostic[] {
  const records = notepadTrackedChanges(document);
  const ranges = trackedChangeRanges(document);
  const byId = new Map<string, { from: number; to: number }>();
  for (const range of ranges) {
    const current = byId.get(range.changeId);
    byId.set(range.changeId, current
      ? { from: Math.min(current.from, range.from), to: Math.max(current.to, range.to) }
      : { from: range.from, to: range.to });
  }
  const known = new Set(records.map((record) => record.changeId));
  const diagnostics: NotepadTrackedChangeDiagnostic[] = records.map((record) => {
    const range = byId.get(record.changeId);
    return range
      ? { changeId: record.changeId, status: "tracked", ...range }
      : { changeId: record.changeId, status: "detachedRecord", from: null, to: null };
  });
  for (const [changeId, range] of byId) {
    if (!known.has(changeId)) diagnostics.push({ changeId, status: "orphanedMark", ...range });
  }
  return diagnostics;
}

interface TrackedChangeRange {
  changeId: string;
  kind: "insertion" | "deletion";
  from: number;
  to: number;
}

function trackedChangeRanges(document: ProseMirrorNode, onlyChangeId?: string): TrackedChangeRange[] {
  const ranges: TrackedChangeRange[] = [];
  document.descendants((node, position) => {
    if (!node.isText) return true;
    for (const mark of node.marks) {
      const kind = mark.type.name === "trackedInsertion" ? "insertion" as const
        : mark.type.name === "trackedDeletion" ? "deletion" as const
          : null;
      const changeId = typeof mark.attrs.changeId === "string" ? mark.attrs.changeId : "";
      if (!kind || !changeId || (onlyChangeId && changeId !== onlyChangeId)) continue;
      const previous = ranges.at(-1);
      if (previous && previous.changeId === changeId && previous.kind === kind && previous.to === position) {
        previous.to = position + node.nodeSize;
      } else ranges.push({ changeId, kind, from: position, to: position + node.nodeSize });
    }
    return false;
  });
  return ranges;
}

export function findNotepadTextMatches(
  document: ProseMirrorNode,
  rawQuery: string,
  options: NotepadTextSearchOptions = {}
): NotepadTextMatch[] {
  const query = rawQuery.slice(0, 500);
  if (!query) return [];
  const needle = options.caseSensitive ? query : query.toLowerCase();
  const limit = Math.max(1, Math.min(2_000, Math.floor(options.limit ?? 500)));
  const matches: NotepadTextMatch[] = [];
  for (const run of notepadTextRuns(document)) {
    const haystack = options.caseSensitive ? run.text : run.text.toLowerCase();
    let index = 0;
    while (index <= haystack.length - needle.length && matches.length < limit) {
      const found = haystack.indexOf(needle, index);
      if (found < 0) break;
      const end = found + needle.length;
      if (!options.wholeWord || isWholeWordBoundary(run.text, found, end)) {
        const previewStart = Math.max(0, found - 24);
        const previewEnd = Math.min(run.text.length, end + 36);
        matches.push({
          from: run.from + found,
          to: run.from + end,
          text: run.text.slice(found, end),
          preview: `${previewStart > 0 ? "…" : ""}${run.text.slice(previewStart, previewEnd)}${previewEnd < run.text.length ? "…" : ""}`
        });
      }
      index = found + Math.max(1, needle.length);
    }
    if (matches.length >= limit) break;
  }
  return matches;
}

export function notepadDocumentOutline(document: ProseMirrorNode): NotepadOutlineItem[] {
  const outline: NotepadOutlineItem[] = [];
  document.descendants((node, position) => {
    if (node.type.name !== "heading") return true;
    const title = node.textContent.trim();
    const level = Number(node.attrs.level);
    if (!title || !Number.isInteger(level) || level < 1 || level > 3) return false;
    outline.push({
      position: position + 1,
      level: level as 1 | 2 | 3,
      nodeId: typeof node.attrs.nodeId === "string" && node.attrs.nodeId ? node.attrs.nodeId : null,
      title
    });
    return false;
  });
  return outline;
}

export function notepadHeadingNumberingConfig(document: ProseMirrorNode): NotepadHeadingNumberingConfig {
  const value = document.attrs.headingNumbering as Partial<NotepadHeadingNumberingConfig> | undefined;
  return value && typeof value.enabled === "boolean"
    && (value.style === "decimal" || value.style === "cjk")
    && (value.maxLevel === 1 || value.maxLevel === 2 || value.maxLevel === 3)
    ? value as NotepadHeadingNumberingConfig
    : { enabled: false, style: "decimal", maxLevel: 3 };
}

export function notepadHeadingNumberingTransaction(
  state: EditorState,
  config: NotepadHeadingNumberingConfig
): Transaction | null {
  const transaction = state.tr.setMeta("notepadHeadingNumbering", true);
  let changed = JSON.stringify(notepadHeadingNumberingConfig(state.doc)) !== JSON.stringify(config);
  if (changed) transaction.setDocAttribute("headingNumbering", config);
  const counters = [0, 0, 0];
  state.doc.descendants((node, position) => {
    if (node.type.name !== "heading") return true;
    const level = Math.max(1, Math.min(3, Number(node.attrs.level) || 1));
    let outlineNumber: string | null = null;
    if (config.enabled && level <= config.maxLevel) {
      for (let ancestor = 0; ancestor < level - 1; ancestor += 1) {
        if (counters[ancestor] === 0) counters[ancestor] = 1;
      }
      counters[level - 1] += 1;
      for (let child = level; child < counters.length; child += 1) counters[child] = 0;
      outlineNumber = formatHeadingNumber(counters.slice(0, level), config.style);
    }
    if (node.attrs.outlineNumber !== outlineNumber) {
      transaction.setNodeMarkup(position, undefined, { ...node.attrs, outlineNumber });
      changed = true;
    }
    return false;
  });
  return changed ? transaction.setMeta("addToHistory", false) : null;
}

function formatHeadingNumber(counters: number[], style: NotepadHeadingNumberingConfig["style"]): string {
  if (style === "cjk") return counters.map(cjkHeadingNumber).join("、");
  return counters.join(".");
}

function cjkHeadingNumber(value: number): string {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (value < 10) return digits[value] ?? String(value);
  if (value < 20) return `十${value === 10 ? "" : digits[value - 10]}`;
  if (value < 100) return `${digits[Math.floor(value / 10)]}十${value % 10 ? digits[value % 10] : ""}`;
  return String(value);
}

export function notepadReplaceTextTransaction(
  state: EditorState,
  matches: readonly NotepadTextMatch[],
  replacement: string
): Transaction | null {
  if (!matches.length || replacement.length > 10_000 || replacement.includes("\u0000")) return null;
  const transaction = state.tr;
  let changed = false;
  const ordered = [...matches]
    .filter((match) => match.from >= 0 && match.to > match.from && match.to <= state.doc.content.size)
    .sort((left, right) => right.from - left.from);
  for (const match of ordered) {
    if (state.doc.textBetween(match.from, match.to, "") !== match.text) continue;
    if (replacement === match.text) continue;
    transaction.insertText(replacement, match.from, match.to);
    changed = true;
  }
  return changed
    ? transaction.setMeta("notepadFindReplace", true).scrollIntoView()
    : null;
}

export function notepadReferenceTargets(
  document: ProseMirrorNode,
  pageNumberForPosition?: (position: number) => number | null
): NotepadReferenceTarget[] {
  const targets: NotepadReferenceTarget[] = [];
  document.descendants((node, position) => {
    const nodeId = typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "";
    if (!nodeId) return true;
    if (node.type.name === "heading") {
      const title = node.textContent.trim();
      const outlineNumber = typeof node.attrs.outlineNumber === "string" ? node.attrs.outlineNumber.trim() : "";
      if (title) targets.push({
        nodeId,
        kind: "heading",
        title: outlineNumber ? `${outlineNumber} ${title}` : title,
        position: position + 1,
        pageNumber: pageNumberForPosition?.(position + 1) ?? null
      });
      return false;
    }
    if (node.type.name === "caption") {
      const captionKind = captionKindFromValue(node.attrs.captionKind);
      const number = Number(node.attrs.number);
      const captionText = node.textContent.trim();
      targets.push({
        nodeId,
        kind: "caption",
        title: `${notepadCaptionLabel(captionKind, number)}${captionText ? `：${captionText}` : ""}`,
        position: position + 1,
        pageNumber: pageNumberForPosition?.(position + 1) ?? null
      });
      return false;
    }
    if (node.type.name === "bookmark" && typeof node.attrs.name === "string") {
      targets.push({
        nodeId,
        kind: "bookmark",
        title: node.attrs.name,
        position,
        pageNumber: pageNumberForPosition?.(position) ?? null
      });
      return false;
    }
    return true;
  });
  return targets;
}

export function notepadCrossReferenceTransaction(
  state: EditorState,
  targets: readonly NotepadReferenceTarget[]
): { transaction: Transaction | null; diagnostics: NotepadCrossReferenceDiagnostic[] } {
  const byId = new Map(targets.map((target) => [target.nodeId, target]));
  const diagnostics: NotepadCrossReferenceDiagnostic[] = [];
  const transaction = state.tr.setMeta("notepadCrossReference", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name !== "crossReference") return true;
    const nodeId = typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "";
    const targetNodeId = typeof node.attrs.targetNodeId === "string" ? node.attrs.targetNodeId : "";
    const target = byId.get(targetNodeId);
    const status: NotepadCrossReferenceTargetStatus = target ? "resolved" : "missing";
    diagnostics.push({ nodeId, targetNodeId, status, position });
    const displayMode = node.attrs.displayMode as NotepadCrossReferenceDisplayMode;
    const resolvedText = target ? referenceDisplayText(target, displayMode) : "";
    if (node.attrs.targetStatus === status && node.attrs.resolvedText === resolvedText) return false;
    transaction.setNodeMarkup(position, undefined, {
      ...node.attrs,
      targetStatus: status,
      resolvedText
    });
    changed = true;
    return false;
  });
  return { transaction: changed ? transaction : null, diagnostics };
}

function referenceDisplayText(
  target: NotepadReferenceTarget,
  mode: NotepadCrossReferenceDisplayMode
): string {
  const page = target.pageNumber === null ? "?" : String(target.pageNumber);
  if (mode === "pageNumber") return `第 ${page} 页 / Page ${page}`;
  if (mode === "titleAndPage") return `${target.title}（第 ${page} 页 / Page ${page}）`;
  return target.title;
}

export function notepadNoteEntries(document: ProseMirrorNode): NotepadNoteEntry[] {
  const entries: NotepadNoteEntry[] = [];
  document.descendants((node, position) => {
    if (node.type.name !== "noteReference") return true;
    entries.push({
      nodeId: typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "",
      noteId: typeof node.attrs.noteId === "string" ? node.attrs.noteId : "",
      noteKind: node.attrs.noteKind === "endnote" ? "endnote" : "footnote",
      number: Number(node.attrs.number),
      noteText: typeof node.attrs.noteText === "string" ? node.attrs.noteText : "",
      position
    });
    return false;
  });
  return entries;
}

export function notepadRenumberNotesTransaction(state: EditorState): Transaction | null {
  const counters: Record<NotepadNoteKind, number> = { footnote: 0, endnote: 0 };
  const transaction = state.tr.setMeta("notepadNoteNumbering", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name !== "noteReference") return true;
    const noteKind: NotepadNoteKind = node.attrs.noteKind === "endnote" ? "endnote" : "footnote";
    counters[noteKind] += 1;
    if (node.attrs.number === counters[noteKind]) return false;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, number: counters[noteKind] });
    changed = true;
    return false;
  });
  return changed ? transaction.setMeta("addToHistory", false) : null;
}

export function notepadCaptionEntries(document: ProseMirrorNode): NotepadCaptionEntry[] {
  const entries: NotepadCaptionEntry[] = [];
  document.descendants((node, position) => {
    if (node.type.name !== "caption") return true;
    entries.push({
      nodeId: typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "",
      captionKind: captionKindFromValue(node.attrs.captionKind),
      number: Number(node.attrs.number),
      title: node.textContent.trim(),
      position: position + 1
    });
    return false;
  });
  return entries;
}

export function notepadRenumberCaptionsTransaction(state: EditorState): Transaction | null {
  const counters: Record<NotepadCaptionKind, number> = { figure: 0, table: 0, equation: 0 };
  const transaction = state.tr.setMeta("notepadCaptionNumbering", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name !== "caption") return true;
    const captionKind = captionKindFromValue(node.attrs.captionKind);
    counters[captionKind] += 1;
    if (node.attrs.number === counters[captionKind]) return false;
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, number: counters[captionKind] });
    changed = true;
    return false;
  });
  return changed ? transaction.setMeta("addToHistory", false) : null;
}

function captionKindFromValue(value: unknown): NotepadCaptionKind {
  return value === "table" || value === "equation" ? value : "figure";
}

export function notepadCitationSources(document: ProseMirrorNode): NotepadCitationSource[] {
  return Array.isArray(document.attrs.citationSources)
    ? document.attrs.citationSources as NotepadCitationSource[]
    : [];
}

export function notepadSetCitationSourcesTransaction(
  state: EditorState,
  sources: readonly NotepadCitationSource[]
): Transaction | null {
  if (JSON.stringify(state.doc.attrs.citationSources ?? []) === JSON.stringify(sources)) return null;
  return state.tr
    .setDocAttribute("citationSources", [...sources])
    .setMeta("notepadCitationSources", true);
}

export function notepadCitationTransaction(
  state: EditorState
): { transaction: Transaction | null; diagnostics: NotepadCitationDiagnostic[] } {
  const sources = notepadCitationSources(state.doc);
  const byId = new Map(sources.map((source, index) => [source.sourceId, { source, index }]));
  const diagnostics: NotepadCitationDiagnostic[] = [];
  const transaction = state.tr.setMeta("notepadCitationRefresh", true);
  let changed = false;
  state.doc.descendants((node, position) => {
    if (node.type.name === "citation") {
      const sourceId = typeof node.attrs.sourceId === "string" ? node.attrs.sourceId : "";
      const resolved = byId.get(sourceId);
      const status = resolved ? "resolved" as const : "missing" as const;
      diagnostics.push({
        nodeId: typeof node.attrs.nodeId === "string" ? node.attrs.nodeId : "",
        sourceId,
        status,
        position
      });
      const text = resolved
        ? formatInlineCitation(resolved.source, resolved.index + 1, node.attrs.citationStyle === "numeric" ? "numeric" : "authorYear", node.attrs.locator)
        : "";
      if (node.attrs.sourceStatus !== status || node.attrs.resolvedText !== text) {
        transaction.setNodeMarkup(position, undefined, { ...node.attrs, sourceStatus: status, resolvedText: text });
        changed = true;
      }
      return false;
    }
    if (node.type.name === "bibliography") {
      const style: NotepadCitationStyle = node.attrs.citationStyle === "numeric" ? "numeric" : "authorYear";
      const entries = sources.map((source, index) => ({
        sourceId: source.sourceId,
        formattedText: formatBibliographySource(source, index + 1, style)
      }));
      if (JSON.stringify(node.attrs.entries) !== JSON.stringify(entries)) {
        transaction.setNodeMarkup(position, undefined, { ...node.attrs, entries });
        changed = true;
      }
      return false;
    }
    return true;
  });
  return { transaction: changed ? transaction.scrollIntoView() : null, diagnostics };
}

export function formatInlineCitation(
  source: NotepadCitationSource,
  number: number,
  style: NotepadCitationStyle,
  locator: unknown = null
): string {
  const suffix = typeof locator === "string" && locator.trim() ? `, ${locator.trim()}` : "";
  if (style === "numeric") return `[${String(number)}${suffix}]`;
  const author = source.authors[0] ?? "Unknown";
  const authorLabel = source.authors.length > 2 ? `${author} et al.` : source.authors.join(" & ");
  return `(${authorLabel}, ${source.year ?? "n.d."}${suffix})`;
}

export function formatBibliographySource(
  source: NotepadCitationSource,
  number: number,
  style: NotepadCitationStyle
): string {
  const authors = source.authors.join(", ");
  const publisher = source.publisher ? ` ${source.publisher}.` : "";
  const url = source.url ? ` ${source.url}` : "";
  if (style === "numeric") return `${String(number)}. ${authors}. ${source.title}. ${source.year ?? "n.d."}.${publisher}${url}`.trim();
  return `${authors} (${source.year ?? "n.d."}). ${source.title}.${publisher}${url}`.trim();
}

function notepadTextRuns(document: ProseMirrorNode): TextRun[] {
  const runs: TextRun[] = [];
  document.descendants((node, position) => {
    if (!node.isTextblock) return true;
    let current: TextRun | null = null;
    node.descendants((child, childPosition) => {
      if (!child.isText || !child.text) {
        current = null;
        return false;
      }
      const from = position + 1 + childPosition;
      if (current && current.from + current.text.length === from) current.text += child.text;
      else {
        current = { from, text: child.text };
        runs.push(current);
      }
      return false;
    });
    return false;
  });
  return runs;
}

function isWholeWordBoundary(text: string, start: number, end: number): boolean {
  return !isWordCharacter(text[start - 1]) && !isWordCharacter(text[end]);
}

function isWordCharacter(value: string | undefined): boolean {
  return Boolean(value && /[\p{L}\p{N}_]/u.test(value));
}
